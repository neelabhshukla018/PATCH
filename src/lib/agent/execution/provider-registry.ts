import "server-only";
import type { ProjectSource } from "@/lib/projects/types";
import {
  COMMAND_PRESETS,
  ExecutionError,
  MAX_COMMAND_TIMEOUT_MS,
  MAX_OUTPUT_BYTES,
  getInstallTimeoutLimits,
  type ExecutionCapabilities,
  type ExecutionEnvironmentInfo,
  type PreparedWorkspace,
} from "@/lib/agent/execution/execution-types";
import type {
  ExecutionProjectContext,
  ExecutionProvider,
} from "@/lib/agent/execution/execution-provider";
import { PERMITTED_EXECUTABLES } from "@/lib/agent/execution/command-policy";
import {
  detectHostRuntimes,
  extractPackageJsonScripts,
  getDetectedPythonVersion,
} from "@/lib/agent/execution/environment-detector";
import { evaluateProjectReadiness } from "@/lib/agent/execution/dependency-manager";
import { materializeIsolatedWorkspace } from "@/lib/agent/execution/workspace-materializer";

function isHostExecutionDisabled(): boolean {
  const flag = process.env.PATCH_DISABLE_COMMAND_EXECUTION?.trim().toLowerCase();
  return flag === "true" || flag === "1" || flag === "yes";
}

/**
 * Boundary provider for Browser File System Access API (LOCAL) projects.
 * The server CANNOT directly access a user's browser-selected folder.
 * Reports execution as unavailable until a genuine authenticated local bridge exists.
 */
export class LocalBridgeExecutionProvider implements ExecutionProvider {
  readonly id = "local-bridge" as const;
  readonly source = "local" as const;

  async getCapabilities(): Promise<ExecutionCapabilities> {
    return {
      source: "local",
      providerId: this.id,
      supported: false,
      requiresBridge: true,
      isolated: false,
      isolationLevel: "none",
      supportsStreaming: false,
      supportsCancellation: false,
      supportsPackageInstall: false,
      readOnlyOnly: false,
      requiresApprovalForMutating: true,
      availableRuntimes: [],
      permittedCommands: [],
      blockedReason:
        "Command execution is not available for this Local Project because no local execution bridge is configured.",
      isolationNotice:
        "Browser File System Access API permissions do not grant the PATCH server access to your local operating system or terminal.",
      notes: [
        "Your local project files remain inside your browser and are never silently uploaded to the server.",
        "This provider boundary is reserved for a future authenticated local companion runtime.",
      ],
      limitations: [
        "Cannot execute shell or runtime commands against browser-held directory handles.",
        "File editing, diffing, scanning, and metadata-only history remain available through Stage 5.",
      ],
      presets: [],
      maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
      maxOutputBytes: MAX_OUTPUT_BYTES,
    };
  }

  async detectEnvironment(
    project: ExecutionProjectContext
  ): Promise<ExecutionEnvironmentInfo> {
    return {
      projectId: project.id,
      source: "local",
      providerId: this.id,
      supported: false,
      isolated: false,
      isolationLevel: "none",
      packageManager: project.packageManager,
      framework: project.framework,
      primaryLanguage: project.primaryLanguage,
      availableScripts: [],
      runtimes: [],
      detectedAt: new Date().toISOString(),
      notes: [
        "No local execution bridge is connected for this browser-selected folder.",
      ],
    };
  }

  async prepareWorkspace(): Promise<PreparedWorkspace> {
    throw new ExecutionError(
      "BRIDGE_REQUIRED",
      "Command execution is not available for this Local Project because no local execution bridge is configured.",
      501
    );
  }
}

/**
 * Isolated temp-workspace execution provider for database-backed CREATED projects.
 * Materializes only the project's stored files into an ephemeral `os.tmpdir()` directory,
 * executes shell-free commands with scrubbed environment variables, and cleans up on exit.
 */
export class CreatedIsolatedExecutionProvider implements ExecutionProvider {
  readonly id = "created-isolated" as const;
  readonly source = "created" as const;

  async getCapabilities(): Promise<ExecutionCapabilities> {
    const disabled = isHostExecutionDisabled();
    const installLimits = getInstallTimeoutLimits();
    const runtimes = disabled ? [] : await detectHostRuntimes();
    const availableRuntimes = runtimes
      .filter((r) => r.available)
      .map((r) => (r.version ? `${r.name} (${r.version})` : r.name));

    return {
      source: "created",
      providerId: this.id,
      supported: !disabled && availableRuntimes.length > 0,
      requiresBridge: false,
      isolated: true,
      isolationLevel: "process-temp-workspace",
      supportsStreaming: !disabled,
      supportsCancellation: !disabled,
      supportsPackageInstall: !disabled,
      readOnlyOnly: false,
      requiresApprovalForMutating: true,
      availableRuntimes,
      permittedCommands: disabled ? [] : [...PERMITTED_EXECUTABLES],
      blockedReason: disabled
        ? "Command execution is disabled on this server by PATCH_DISABLE_COMMAND_EXECUTION."
        : availableRuntimes.length === 0
          ? "No supported runtimes were detected on the execution host."
          : null,
      isolationNotice:
        "Commands run in an ephemeral temporary workspace materialized from this project's persisted database files, with scrubbed environment variables and automatic cleanup. Note: this is process-level temp isolation, not a container VM.",
      notes: [
        "Read-only diagnostic commands run immediately under policy checks.",
        "Mutating, build, and dependency install commands require explicit server-side approval.",
        "Approved bare `npm install` / `npm ci` runs with `--ignore-scripts` and caches `node_modules` by manifest hash outside the database.",
        "Approved Python installs (`python -m pip install -e \".[dev]\"` / `-r requirements.txt`) run inside an isolated cached virtual environment outside the database.",
        "Sensitive files (.env, private keys, credentials) are excluded from materialization.",
      ],
      limitations: [
        "Adding arbitrary packages (`npm install <pkg>`, `pip install <pkg>`, `pnpm add`, etc.) is blocked; only declared manifest dependencies can be installed.",
        "Python package installation via pip and PEP 517 build backends can execute third-party build code during installation.",
        "node_modules, virtual environments, and generated build outputs inside the temp workspace are never automatically written back to database files.",
        "Process-level temp isolation is not suitable for untrusted multi-tenant workloads without a container or VM sandbox.",
        `Output is capped at 128 KB per stream. Standard commands time out after 30s (max 2m); dependency installation defaults to ${Math.round(installLimits.defaultMs / 60_000)}m (max ${Math.round(installLimits.maxMs / 60_000)}m).`,
      ],
      presets: disabled ? [] : COMMAND_PRESETS,
      maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
      defaultInstallTimeoutMs: installLimits.defaultMs,
      maxInstallTimeoutMs: installLimits.maxMs,
      maxOutputBytes: MAX_OUTPUT_BYTES,
    };
  }

  async detectEnvironment(
    project: ExecutionProjectContext
  ): Promise<ExecutionEnvironmentInfo> {
    const disabled = isHostExecutionDisabled();
    const runtimes = disabled ? [] : await detectHostRuntimes();
    let availableScripts: string[] = [];
    let readiness: ExecutionEnvironmentInfo["readiness"];

    if (project.loadMaterializableFiles) {
      const files = await project.loadMaterializableFiles();
      const pkg = files.find((f) => f.path.toLowerCase() === "package.json");
      availableScripts = extractPackageJsonScripts(pkg?.content);
      const pythonRuntime =
        runtimes.find((r) => r.name === "python" && r.available) ??
        runtimes.find((r) => r.name === "python3" && r.available);
      readiness = await evaluateProjectReadiness({
        files,
        treeFileCount: project.treeFileCount ?? 0,
        packageManagerHint: project.packageManager,
        frameworkHint: project.framework,
        pythonVersion: pythonRuntime?.version ?? null,
      });
    }

    return {
      projectId: project.id,
      source: "created",
      providerId: this.id,
      supported: !disabled && runtimes.some((r) => r.available),
      isolated: true,
      isolationLevel: "process-temp-workspace",
      packageManager: readiness?.packageManager ?? project.packageManager,
      framework: project.framework,
      primaryLanguage: project.primaryLanguage,
      availableScripts,
      runtimes,
      detectedAt: new Date().toISOString(),
      readiness,
      notes: [
        "Isolated temporary workspace uses persisted database project files (ProjectFile) and is cleaned up after every command.",
        "Dependencies are cached per manifest hash outside the database and never stored in Neon.",
      ],
    };
  }

  async prepareWorkspace(
    project: ExecutionProjectContext,
    options?: { pythonVersion?: string | null; linkCachedDependencies?: boolean }
  ): Promise<PreparedWorkspace> {
    if (isHostExecutionDisabled()) {
      throw new ExecutionError(
        "EXECUTION_DISABLED",
        "Command execution is disabled on this server.",
        503
      );
    }
    if (!project.loadMaterializableFiles) {
      throw new ExecutionError(
        "WORKSPACE_PREPARATION_FAILED",
        "Unable to load project files for isolated execution.",
        500
      );
    }
    const files = await project.loadMaterializableFiles();
    const pythonVersion =
      options?.pythonVersion !== undefined
        ? options.pythonVersion
        : await getDetectedPythonVersion().catch(() => null);
    return materializeIsolatedWorkspace(files, {
      ...options,
      pythonVersion,
    });
  }
}

/**
 * Read-only provider for GITHUB projects.
 * Preserves branch context and strictly forbids pushes, commits, or repository writes.
 * Reports execution as unavailable until an ephemeral snapshot container runner is provisioned.
 */
export class GitHubReadOnlyExecutionProvider implements ExecutionProvider {
  readonly id = "github-snapshot" as const;
  readonly source = "github" as const;

  async getCapabilities(
    project: ExecutionProjectContext
  ): Promise<ExecutionCapabilities> {
    const branch = project.selectedBranch || project.defaultBranch || "default";
    return {
      source: "github",
      providerId: this.id,
      supported: false,
      requiresBridge: false,
      isolated: true,
      isolationLevel: "none",
      supportsStreaming: false,
      supportsCancellation: false,
      supportsPackageInstall: false,
      readOnlyOnly: true,
      requiresApprovalForMutating: true,
      availableRuntimes: [],
      permittedCommands: [],
      blockedReason:
        "Sandboxed snapshot execution for GitHub repositories is not configured in this environment. GitHub Projects remain read-only.",
      isolationNotice: `Branch context: "${branch}". Even when snapshot execution is enabled, results never commit or push back to GitHub automatically.`,
      notes: [
        "GitHub write operations (commit, push, branch creation) are intentionally unsupported in Stage 6.",
        "Repository reading, scanning, intelligence, and diff previews remain available.",
      ],
      limitations: [
        "No ephemeral repository snapshot runner is attached to this deployment.",
        "Commands cannot modify the remote GitHub repository.",
      ],
      presets: [],
      maxTimeoutMs: MAX_COMMAND_TIMEOUT_MS,
      maxOutputBytes: MAX_OUTPUT_BYTES,
    };
  }

  async detectEnvironment(
    project: ExecutionProjectContext
  ): Promise<ExecutionEnvironmentInfo> {
    const branch = project.selectedBranch || project.defaultBranch || "default";
    return {
      projectId: project.id,
      source: "github",
      providerId: this.id,
      supported: false,
      isolated: true,
      isolationLevel: "none",
      packageManager: project.packageManager,
      framework: project.framework,
      primaryLanguage: project.primaryLanguage,
      availableScripts: [],
      runtimes: [],
      detectedAt: new Date().toISOString(),
      notes: [
        `Read-only GitHub repository on branch "${branch}". No snapshot executor is configured.`,
      ],
    };
  }

  async prepareWorkspace(): Promise<PreparedWorkspace> {
    throw new ExecutionError(
      "EXECUTION_NOT_SUPPORTED",
      "Sandboxed snapshot execution for GitHub repositories is not configured in this environment.",
      501
    );
  }
}

const PROVIDERS: Record<ProjectSource, ExecutionProvider> = {
  local: new LocalBridgeExecutionProvider(),
  created: new CreatedIsolatedExecutionProvider(),
  github: new GitHubReadOnlyExecutionProvider(),
};

export function getExecutionProviderForSource(
  source: ProjectSource
): ExecutionProvider {
  return PROVIDERS[source];
}
