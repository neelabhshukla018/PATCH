import "server-only";
import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";
import { prisma } from "@/lib/prisma";
import { fromDbProjectSource, type ProjectSource } from "@/lib/projects/types";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import {
  buildSanitizedEnvironment,
  scrubSecretsFromOutput,
} from "@/lib/agent/execution/command-policy";
import {
  detectHostRuntimes,
  resolveShellFreeInvocation,
} from "@/lib/agent/execution/environment-detector";
import { evaluateProjectReadiness } from "@/lib/agent/execution/dependency-manager";
import { materializeIsolatedWorkspace } from "@/lib/agent/execution/workspace-materializer";
import { normalizeProcessExitCode } from "@/lib/agent/execution/process-manager";
import type {
  PreparedWorkspace,
  ProjectExecutionReadiness,
  RuntimeProbeResult,
} from "@/lib/agent/execution/execution-types";
import {
  DEFAULT_STARTUP_TIMEOUT_MS,
  FAST_STARTUP_TIMEOUT_MS,
  GRACEFUL_STOP_TIMEOUT_MS,
  MAX_CONCURRENT_PREVIEWS_GLOBAL,
  MAX_CONCURRENT_PREVIEWS_PER_USER,
  PREVIEW_HOST,
  PreviewError,
  fromDbPreviewStatus,
  toDbPreviewStatus,
  type PreviewCapabilities,
  type PreviewFrameworkDetection,
  type PreviewLogsResponse,
  type PreviewRunner,
  type PreviewServerDTO,
  type PreviewServerStatus,
  type PreviewStatusResponse,
  type StartPreviewOptions,
} from "@/lib/agent/preview/preview-types";
import { BoundedPreviewLogBuffer } from "@/lib/agent/preview/log-buffer";
import { PreviewPortManager } from "@/lib/agent/preview/port-manager";
import {
  detectPreviewFramework,
  resolvePreviewCommandArgs,
} from "@/lib/agent/preview/framework-detector";
import {
  probePreviewHttp,
  waitForServerReadiness,
  type HttpProbeResult,
} from "@/lib/agent/preview/readiness-checker";
import {
  terminateProcessTree,
  type ProcessLifecycleDeps,
} from "@/lib/agent/preview/process-lifecycle";

export interface PreviewProjectRecord {
  id: string;
  userId: string;
  source: ProjectSource;
  name: string;
  framework: string | null;
  primaryLanguage: string | null;
  packageManager: string | null;
  treeFileCount: number;
  loadFiles: () => Promise<Array<{ path: string; content: string; size?: number }>>;
}

export interface PersistedPreviewRecord {
  id: string;
  projectId: string;
  userId: string;
  runtime: string;
  framework: string;
  pid: number | null;
  port: number | null;
  host: string;
  previewUrl: string | null;
  command: string;
  arguments: string[];
  status: PreviewServerStatus;
  exitCode: number | null;
  lastError: string | null;
  startedAt: Date | null;
  lastActivityAt: Date | null;
  stoppedAt: Date | null;
  updatedAt: Date;
}

export interface PreviewPersistenceAdapter {
  findByProjectId(projectId: string): Promise<PersistedPreviewRecord | null>;
  upsert(data: {
    projectId: string;
    userId: string;
    runtime: string;
    framework: string;
    pid: number | null;
    port: number | null;
    host: string;
    previewUrl: string | null;
    command: string;
    arguments: string[];
    status: PreviewServerStatus;
    exitCode: number | null;
    lastError: string | null;
    startedAt: Date | null;
    lastActivityAt: Date | null;
    stoppedAt: Date | null;
  }): Promise<PersistedPreviewRecord>;
}

export interface PreviewManagerDependencies {
  loadProject?: (userId: string, projectId: string) => Promise<PreviewProjectRecord>;
  persistence?: PreviewPersistenceAdapter;
  materializeWorkspace?: (
    files: Array<{ path: string; content: string; size?: number }>,
    options?: { linkCachedDependencies?: boolean; pythonVersion?: string | null }
  ) => Promise<PreparedWorkspace>;
  detectRuntimes?: () => Promise<RuntimeProbeResult[]>;
  evaluateReadiness?: typeof evaluateProjectReadiness;
  spawnProcess?: (
    command: string,
    args: string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      shell: false;
      windowsHide: boolean;
      stdio: ["ignore", "pipe", "pipe"];
    }
  ) => ChildProcess;
  resolveInvocation?: typeof resolveShellFreeInvocation;
  isPortAvailable?: (port: number, host: string) => Promise<boolean>;
  probeHttp?: (port: number, host: string) => Promise<HttpProbeResult>;
  gracefulStopTimeoutMs?: number;
  healthCheckIntervalMs?: number;
  isDisabled?: () => boolean;
  processLifecycle?: Omit<ProcessLifecycleDeps, "log">;
}

interface ActivePreviewInstance {
  id: string | null;
  projectId: string;
  userId: string;
  runtime: string;
  framework: string;
  pid: number | null;
  port: number;
  host: string;
  previewUrl: string;
  command: string;
  arguments: string[];
  status: PreviewServerStatus;
  exitCode: number | null;
  lastError: string | null;
  startedAt: Date;
  lastActivityAt: Date;
  stoppedAt: Date | null;
  child: ChildProcess;
  workspace: PreparedWorkspace;
  logs: BoundedPreviewLogBuffer;
  readinessPatterns: string[];
  logReadinessDetected: boolean;
  stopRequested: boolean;
  exited: boolean;
  readinessAbort: AbortController;
  exitPromise: Promise<void>;
  resolveExit: () => void;
}

function isPreviewDisabledDefault(): boolean {
  const flag = process.env.PATCH_DISABLE_PREVIEW_SERVERS?.trim().toLowerCase();
  const cmdFlag = process.env.PATCH_DISABLE_COMMAND_EXECUTION?.trim().toLowerCase();
  return (
    flag === "true" ||
    flag === "1" ||
    flag === "yes" ||
    cmdFlag === "true" ||
    cmdFlag === "1" ||
    cmdFlag === "yes"
  );
}

function mapPrismaRecord(row: {
  id: string;
  projectId: string;
  userId: string;
  runtime: string;
  framework: string;
  pid: number | null;
  port: number | null;
  host: string;
  previewUrl: string | null;
  command: string;
  arguments: unknown;
  status: string;
  exitCode: number | null;
  lastError: string | null;
  startedAt: Date | null;
  lastActivityAt: Date | null;
  stoppedAt: Date | null;
  updatedAt: Date;
}): PersistedPreviewRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    runtime: row.runtime,
    framework: row.framework,
    pid: row.pid,
    port: row.port,
    host: row.host,
    previewUrl: row.previewUrl,
    command: row.command,
    arguments: Array.isArray(row.arguments)
      ? row.arguments.filter((a): a is string => typeof a === "string")
      : [],
    status: fromDbPreviewStatus(row.status),
    exitCode: row.exitCode,
    lastError: row.lastError,
    startedAt: row.startedAt,
    lastActivityAt: row.lastActivityAt,
    stoppedAt: row.stoppedAt,
    updatedAt: row.updatedAt,
  };
}

const defaultPersistence: PreviewPersistenceAdapter = {
  async findByProjectId(projectId) {
    const row = await prisma.previewServer.findUnique({ where: { projectId } });
    return row ? mapPrismaRecord(row) : null;
  },
  async upsert(data) {
    const dbStatus = toDbPreviewStatus(data.status);
    const row = await prisma.previewServer.upsert({
      where: { projectId: data.projectId },
      create: {
        projectId: data.projectId,
        userId: data.userId,
        runtime: data.runtime,
        framework: data.framework,
        pid: data.pid,
        port: data.port,
        host: data.host,
        previewUrl: data.previewUrl,
        command: data.command,
        arguments: data.arguments,
        status: dbStatus,
        exitCode: data.exitCode,
        lastError: data.lastError,
        startedAt: data.startedAt,
        lastActivityAt: data.lastActivityAt,
        stoppedAt: data.stoppedAt,
      },
      update: {
        userId: data.userId,
        runtime: data.runtime,
        framework: data.framework,
        pid: data.pid,
        port: data.port,
        host: data.host,
        previewUrl: data.previewUrl,
        command: data.command,
        arguments: data.arguments,
        status: dbStatus,
        exitCode: data.exitCode,
        lastError: data.lastError,
        startedAt: data.startedAt,
        lastActivityAt: data.lastActivityAt,
        stoppedAt: data.stoppedAt,
      },
    });
    return mapPrismaRecord(row);
  },
};

async function defaultLoadProject(
  userId: string,
  projectId: string
): Promise<PreviewProjectRecord> {
  const project = await validateProjectOwnership(userId, projectId);
  const source = fromDbProjectSource(project.source);
  const treeNodes = Array.isArray(project.fileTree)
    ? (project.fileTree as Array<{ type?: string }>)
    : [];
  const treeFileCount = treeNodes.filter((n) => n?.type === "file").length;

  return {
    id: project.id,
    userId: project.userId,
    source,
    name: project.name,
    framework: project.framework,
    primaryLanguage: project.primaryLanguage,
    packageManager: project.packageManager,
    treeFileCount,
    loadFiles:
      source === "created"
        ? async () => {
            return prisma.projectFile.findMany({
              where: { projectId: project.id },
              select: { path: true, content: true, size: true },
              orderBy: { path: "asc" },
            });
          }
        : async () => [],
  };
}

function buildCapabilities(
  source: ProjectSource,
  disabled: boolean
): PreviewCapabilities {
  if (source === "github") {
    return {
      source,
      supported: false,
      requiresBridge: false,
      readOnly: true,
      isolated: true,
      isolationLevel: "none",
      isolationNotice:
        "GitHub projects remain read-only. No development server can be started from a remote GitHub repository in this environment.",
      blockedReason:
        "Live preview is unavailable for GitHub projects because they are read-only in this environment.",
      limitations: [
        "No ephemeral snapshot container runner is configured for GitHub repositories.",
      ],
    };
  }
  if (source === "local") {
    return {
      source,
      supported: false,
      requiresBridge: true,
      readOnly: false,
      isolated: false,
      isolationLevel: "none",
      isolationNotice:
        "Browser File System Access API permissions do not grant the PATCH server access to your local machine or ports.",
      blockedReason:
        "Live preview is unavailable for Local Projects because no local execution bridge is configured.",
      limitations: [
        "A local companion daemon is required to run dev servers against local folders.",
      ],
    };
  }
  return {
    source,
    supported: !disabled,
    requiresBridge: false,
    readOnly: false,
    isolated: true,
    isolationLevel: "process-temp-workspace",
    isolationNotice:
      "Preview servers run in an ephemeral temporary workspace materialized from persisted database files, bound to loopback (127.0.0.1) with scrubbed environment variables. This is process-level temp isolation, not a container or VM sandbox.",
    blockedReason: disabled
      ? "Preview servers are disabled on this server."
      : null,
    limitations: [
      "Process-level isolation is suitable for local/single-tenant development, not untrusted multi-tenant cloud deployments.",
      "Servers bind exclusively to 127.0.0.1 and are not proxied to the public internet.",
      "Persisted server PIDs are verified in-memory only and marked exited after an application restart.",
      "Edits made while a preview server is running require a restart to rematerialize into the temp workspace.",
    ],
  };
}

function buildPreviewEnv(
  workspaceRoot: string,
  port: number,
  options?: { pythonVenvDir?: string | null; usesPortEnv?: boolean }
): NodeJS.ProcessEnv {
  const env = buildSanitizedEnvironment(workspaceRoot, {
    pythonVenvDir: options?.pythonVenvDir,
  });
  // Allow dev servers to run in development mode with live reload while
  // keeping all host secrets scrubbed.
  const previewEnv: NodeJS.ProcessEnv = {
    ...env,
    NODE_ENV: "development",
    CI: "false",
    HOST: PREVIEW_HOST,
    HOSTNAME: PREVIEW_HOST,
    BROWSER: "none",
    ...(options?.usesPortEnv !== false ? { PORT: String(port) } : {}),
  };
  return previewEnv;
}

function toDtoFromActive(active: ActivePreviewInstance): PreviewServerDTO {
  return {
    id: active.id,
    projectId: active.projectId,
    userId: active.userId,
    runtime: active.runtime,
    framework: active.framework,
    pid: active.pid,
    port: active.port,
    host: active.host,
    previewUrl: active.previewUrl,
    command: active.command,
    arguments: [...active.arguments],
    status: active.status,
    exitCode: active.exitCode,
    lastError: active.lastError,
    startedAt: active.startedAt.toISOString(),
    lastActivityAt: active.lastActivityAt.toISOString(),
    stoppedAt: active.stoppedAt ? active.stoppedAt.toISOString() : null,
    updatedAt: active.lastActivityAt.toISOString(),
  };
}

function toDtoFromPersisted(
  row: PersistedPreviewRecord,
  staleRecovered = false
): PreviewServerDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    runtime: row.runtime,
    framework: row.framework,
    pid: row.pid,
    port: row.port,
    host: row.host,
    previewUrl: row.previewUrl,
    command: row.command,
    arguments: [...row.arguments],
    status: row.status,
    exitCode: row.exitCode,
    lastError: row.lastError,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    lastActivityAt: row.lastActivityAt ? row.lastActivityAt.toISOString() : null,
    stoppedAt: row.stoppedAt ? row.stoppedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
    ...(staleRecovered ? { staleRecovered: true } : {}),
  };
}

function isLiveStatus(status: PreviewServerStatus): boolean {
  return status === "starting" || status === "running" || status === "stopping";
}

export class PreviewServerManager implements PreviewRunner {
  private readonly instances = new Map<string, ActivePreviewInstance>();
  private readonly lastLogs = new Map<string, BoundedPreviewLogBuffer>();
  private readonly projectLocks = new Set<string>();
  private readonly portManager = new PreviewPortManager();
  private readonly deps: PreviewManagerDependencies;

  constructor(deps: PreviewManagerDependencies = {}) {
    this.deps = deps;
  }

  private getLoadProject() {
    return this.deps.loadProject ?? defaultLoadProject;
  }

  private getPersistence() {
    return this.deps.persistence ?? defaultPersistence;
  }

  private getMaterializeWorkspace() {
    return this.deps.materializeWorkspace ?? materializeIsolatedWorkspace;
  }

  private getDetectRuntimes() {
    return this.deps.detectRuntimes ?? detectHostRuntimes;
  }

  private getEvaluateReadiness() {
    return this.deps.evaluateReadiness ?? evaluateProjectReadiness;
  }

  private getSpawnProcess() {
    return (
      this.deps.spawnProcess ??
      ((cmd, args, opts) => nodeSpawn(cmd, args, opts))
    );
  }

  private getResolveInvocation() {
    return this.deps.resolveInvocation ?? resolveShellFreeInvocation;
  }

  private isDisabled(): boolean {
    return (this.deps.isDisabled ?? isPreviewDisabledDefault)();
  }

  private getActiveCountForUser(userId: string): number {
    let count = 0;
    for (const inst of this.instances.values()) {
      if (inst.userId === userId && !inst.exited) count += 1;
    }
    return count;
  }

  private async persistInstance(
    inst: ActivePreviewInstance
  ): Promise<PersistedPreviewRecord | null> {
    try {
      const saved = await this.getPersistence().upsert({
        projectId: inst.projectId,
        userId: inst.userId,
        runtime: inst.runtime,
        framework: inst.framework,
        pid: inst.pid,
        port: inst.port,
        host: inst.host,
        previewUrl: inst.previewUrl,
        command: inst.command,
        arguments: inst.arguments,
        status: inst.status,
        exitCode: inst.exitCode,
        lastError: inst.lastError,
        startedAt: inst.startedAt,
        lastActivityAt: inst.lastActivityAt,
        stoppedAt: inst.stoppedAt,
      });
      inst.id = saved.id;
      return saved;
    } catch {
      return null;
    }
  }

  /**
   * Detects stale DB records whose PID is no longer tracked by this process
   * and marks them EXITED so the UI can cleanly offer a restart.
   */
  private async reconcilePersistedServer(
    projectId: string
  ): Promise<PreviewServerDTO | null> {
    const active = this.instances.get(projectId);
    if (active) {
      return toDtoFromActive(active);
    }

    const row = await this.getPersistence().findByProjectId(projectId).catch(() => null);
    if (!row) return null;

    if (isLiveStatus(row.status)) {
      const now = new Date();
      const updated = await this.getPersistence()
        .upsert({
          projectId: row.projectId,
          userId: row.userId,
          runtime: row.runtime,
          framework: row.framework,
          pid: null,
          port: row.port,
          host: row.host,
          previewUrl: null,
          command: row.command,
          arguments: row.arguments,
          status: "exited",
          exitCode: row.exitCode,
          lastError:
            "Previous preview server process is no longer reachable (PATCH may have restarted).",
          startedAt: row.startedAt,
          lastActivityAt: now,
          stoppedAt: now,
        })
        .catch(() => ({
          ...row,
          pid: null,
          previewUrl: null,
          status: "exited" as PreviewServerStatus,
          lastError:
            "Previous preview server process is no longer reachable (PATCH may have restarted).",
          stoppedAt: now,
        }));
      return toDtoFromPersisted(updated, true);
    }

    return toDtoFromPersisted(row, false);
  }

  async getStatus(
    userId: string,
    projectId: string
  ): Promise<PreviewStatusResponse> {
    const project = await this.getLoadProject()(userId, projectId);
    const disabled = this.isDisabled();
    const capabilities = buildCapabilities(project.source, disabled);
    const server = await this.reconcilePersistedServer(project.id);

    if (!capabilities.supported) {
      return {
        projectId: project.id,
        source: project.source,
        capabilities,
        detectedFramework: {
          supported: false,
          runtime: "none",
          framework: "unknown",
          displayName: "Unavailable",
          command: null,
          args: [],
          scriptName: null,
          defaultPort: 3000,
          portRangeEnd: 3099,
          readinessPatterns: [],
          usesPortEnv: false,
          reason: capabilities.blockedReason,
        },
        readiness: null,
        server,
        canStart: false,
        startBlockedReason: capabilities.blockedReason,
      };
    }

    const files = await project.loadFiles();
    const runtimes = await this.getDetectRuntimes()();
    const pythonRuntime =
      runtimes.find((r) => r.name === "python" && r.available) ??
      runtimes.find((r) => r.name === "python3" && r.available);

    const detectedFramework = detectPreviewFramework(files, {
      framework: project.framework,
      primaryLanguage: project.primaryLanguage,
    });

    const readiness = await this.getEvaluateReadiness()({
      files,
      treeFileCount: project.treeFileCount,
      packageManagerHint: project.packageManager,
      frameworkHint: project.framework,
      pythonVersion: pythonRuntime?.version ?? null,
    });

    let canStart = true;
    let startBlockedReason: string | null = null;

    if (server && (server.status === "starting" || server.status === "running")) {
      canStart = false;
      startBlockedReason = "Preview server is already running.";
    } else if (!detectedFramework.supported) {
      canStart = false;
      startBlockedReason = detectedFramework.reason;
    } else if (
      readiness.status === "not_initialized" ||
      readiness.status === "missing_package_json" ||
      readiness.status === "invalid_package_json" ||
      readiness.status === "invalid_python_manifest"
    ) {
      canStart = false;
      startBlockedReason = readiness.message;
    } else if (readiness.status === "dependencies_not_installed") {
      canStart = false;
      startBlockedReason =
        "Dependencies are not installed yet. Install them from the Terminal tab before starting the preview server.";
    } else if (
      detectedFramework.runtime === "node" &&
      !runtimes.some((r) => r.name === "node" && r.available)
    ) {
      canStart = false;
      startBlockedReason = "Node.js runtime is not available on the host.";
    } else if (
      detectedFramework.runtime === "python" &&
      !pythonRuntime?.available
    ) {
      canStart = false;
      startBlockedReason = "Python runtime is not available on the host.";
    }

    return {
      projectId: project.id,
      source: project.source,
      capabilities,
      detectedFramework,
      readiness,
      server,
      canStart,
      startBlockedReason,
    };
  }

  async start(
    userId: string,
    projectId: string,
    options?: StartPreviewOptions
  ): Promise<PreviewServerDTO> {
    const project = await this.getLoadProject()(userId, projectId);
    const disabled = this.isDisabled();
    const capabilities = buildCapabilities(project.source, disabled);

    if (project.source === "github") {
      throw new PreviewError(
        "READ_ONLY_PROJECT",
        capabilities.blockedReason ?? "GitHub projects are read-only.",
        403
      );
    }
    if (project.source === "local") {
      throw new PreviewError(
        "BRIDGE_REQUIRED",
        capabilities.blockedReason ?? "Local execution bridge required.",
        501
      );
    }
    if (disabled) {
      throw new PreviewError(
        "PREVIEW_DISABLED",
        capabilities.blockedReason ?? "Preview servers are disabled.",
        503
      );
    }

    // Prevent duplicate concurrent starts for the same project
    if (this.projectLocks.has(project.id)) {
      throw new PreviewError(
        "SERVER_ALREADY_RUNNING",
        "A preview server lifecycle operation is already in progress for this project.",
        409
      );
    }

    const existing = this.instances.get(project.id);
    if (existing && !existing.exited && isLiveStatus(existing.status)) {
      throw new PreviewError(
        "SERVER_ALREADY_RUNNING",
        `Preview server is already ${existing.status} for this project on port ${existing.port}.`,
        409
      );
    }

    if (this.instances.size >= MAX_CONCURRENT_PREVIEWS_GLOBAL) {
      throw new PreviewError(
        "CONCURRENCY_LIMIT_EXCEEDED",
        "Maximum number of concurrent preview servers on this host has been reached. Stop another preview server first.",
        429
      );
    }

    if (this.getActiveCountForUser(userId) >= MAX_CONCURRENT_PREVIEWS_PER_USER) {
      throw new PreviewError(
        "CONCURRENCY_LIMIT_EXCEEDED",
        `You already have ${MAX_CONCURRENT_PREVIEWS_PER_USER} active preview servers running. Stop one before starting another.`,
        429
      );
    }

    this.projectLocks.add(project.id);
    let allocatedPort: number | null = null;
    let workspace: PreparedWorkspace | null = null;

    try {
      const files = await project.loadFiles();
      const runtimes = await this.getDetectRuntimes()();
      const pythonRuntime =
        runtimes.find((r) => r.name === "python" && r.available) ??
        runtimes.find((r) => r.name === "python3" && r.available);

      const detected: PreviewFrameworkDetection = detectPreviewFramework(files, {
        framework: project.framework,
        primaryLanguage: project.primaryLanguage,
      });
      if (!detected.supported || !detected.command) {
        throw new PreviewError(
          "UNSUPPORTED_FRAMEWORK",
          detected.reason ?? "This project does not have a supported preview server.",
          400
        );
      }

      const readiness: ProjectExecutionReadiness = await this.getEvaluateReadiness()({
        files,
        treeFileCount: project.treeFileCount,
        packageManagerHint: project.packageManager,
        frameworkHint: project.framework,
        pythonVersion: pythonRuntime?.version ?? null,
      });

      if (readiness.status === "not_initialized") {
        throw new PreviewError("PROJECT_NOT_INITIALIZED", readiness.message, 400);
      }
      if (
        readiness.status === "missing_package_json" ||
        readiness.status === "invalid_package_json" ||
        readiness.status === "invalid_python_manifest"
      ) {
        throw new PreviewError("UNSUPPORTED_FRAMEWORK", readiness.message, 400);
      }
      if (readiness.status === "dependencies_not_installed") {
        throw new PreviewError(
          "DEPENDENCIES_NOT_INSTALLED",
          "Dependencies are not installed yet. Install them in the Terminal tab before starting the preview server.",
          400
        );
      }

      if (
        detected.runtime === "node" &&
        !runtimes.some((r) => r.name === "node" && r.available)
      ) {
        throw new PreviewError(
          "RUNTIME_UNAVAILABLE",
          "Node.js runtime is not available on this host.",
          503
        );
      }
      if (detected.runtime === "python" && !pythonRuntime?.available) {
        throw new PreviewError(
          "RUNTIME_UNAVAILABLE",
          "Python runtime is not available on this host.",
          503
        );
      }

      const hostPortRaw = process.env.PORT?.trim();
      const hostPort =
        hostPortRaw && /^\d+$/.test(hostPortRaw)
          ? Number.parseInt(hostPortRaw, 10)
          : 3000;
      const preferredPort =
        options?.preferredPort ??
        (!this.deps.isPortAvailable && detected.defaultPort === hostPort
          ? Math.min(detected.portRangeEnd, detected.defaultPort + 1)
          : detected.defaultPort);
      allocatedPort = await this.portManager.allocatePort(
        project.id,
        preferredPort,
        detected.portRangeEnd,
        {
          host: PREVIEW_HOST,
          ...(this.deps.isPortAvailable ? { isPortAvailable: this.deps.isPortAvailable } : {}),
        }
      );

      workspace = await this.getMaterializeWorkspace()(files, {
        linkCachedDependencies: true,
        pythonVersion: pythonRuntime?.version ?? null,
      });

      const resolvedArgs = resolvePreviewCommandArgs(detected.args, allocatedPort);
      const target = this.getResolveInvocation()(detected.command, resolvedArgs, {
        pythonVenvDir: workspace.pythonVenvDir,
      });

      if (!target.exists || target.resolutionErrorCode) {
        throw new PreviewError(
          "RUNTIME_UNAVAILABLE",
          target.resolutionErrorMessage ??
            `Executable "${detected.command}" is not available on this host.`,
          503
        );
      }

      const env = buildPreviewEnv(workspace.rootDir, allocatedPort, {
        pythonVenvDir: workspace.pythonVenvDir,
        usesPortEnv: detected.usesPortEnv,
      });

      const logs = new BoundedPreviewLogBuffer();
      this.lastLogs.set(project.id, logs);
      logs.appendSystem(
        `Starting ${detected.displayName} preview server on http://${PREVIEW_HOST}:${allocatedPort} ...`
      );
      logs.appendSystem(
        `Parent process started (hostPid=${process.pid}, framework=${detected.framework}, port=${allocatedPort}).`
      );

      const child = this.getSpawnProcess()(target.executable, target.args, {
        cwd: workspace.rootDir,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });

      logs.appendSystem(
        `Child process spawned (pid=${child.pid ?? "unknown"}, command=${detected.command}).`
      );

      let resolveExit!: () => void;
      const exitPromise = new Promise<void>((resolve) => {
        resolveExit = resolve;
      });

      const now = new Date();
      const previewUrl = `http://${PREVIEW_HOST}:${allocatedPort}`;
      const instance: ActivePreviewInstance = {
        id: null,
        projectId: project.id,
        userId: project.userId,
        runtime: detected.runtime,
        framework: detected.framework,
        pid: child.pid ?? null,
        port: allocatedPort,
        host: PREVIEW_HOST,
        previewUrl,
        command: detected.command,
        arguments: resolvedArgs,
        status: "starting",
        exitCode: null,
        lastError: null,
        startedAt: now,
        lastActivityAt: now,
        stoppedAt: null,
        child,
        workspace,
        logs,
        readinessPatterns: detected.readinessPatterns.map((p) => p.toLowerCase()),
        logReadinessDetected: false,
        stopRequested: false,
        exited: false,
        readinessAbort: new AbortController(),
        exitPromise,
        resolveExit,
      };

      this.instances.set(project.id, instance);
      await this.persistInstance(instance);

      const handleChunk = (stream: "stdout" | "stderr", chunk: Buffer | string) => {
        const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
        instance.logs.appendChunk(stream, text);
        instance.lastActivityAt = new Date();
        if (!instance.logReadinessDetected) {
          const lower = text.toLowerCase();
          if (instance.readinessPatterns.some((pat) => lower.includes(pat))) {
            instance.logReadinessDetected = true;
          }
        }
      };

      child.stdout?.on("data", (chunk: Buffer | string) =>
        handleChunk("stdout", chunk)
      );
      child.stderr?.on("data", (chunk: Buffer | string) =>
        handleChunk("stderr", chunk)
      );

      child.on("error", (err) => {
        const safeMsg = scrubSecretsFromOutput(
          err instanceof Error ? err.message : "Process failed to start."
        );
        instance.lastError = `Failed to start preview server: ${safeMsg}`;
        instance.status = "failed";
        instance.exited = true;
        instance.stoppedAt = new Date();
        instance.lastActivityAt = instance.stoppedAt;
        instance.readinessAbort.abort();
        instance.logs.appendSystem(instance.lastError);
        instance.logs.flush();
        this.portManager.releasePort(instance.port, instance.projectId);
        this.instances.delete(instance.projectId);
        void this.persistInstance(instance);
        void instance.workspace
          .cleanup()
          .then(() => {
            instance.logs.appendSystem("Workspace cleanup completed.");
          })
          .catch(() => {
            // ignore cleanup errors
          });
        instance.resolveExit();
      });

      child.on("close", (rawExitCode, signal) => {
        if (instance.exited) return;
        instance.exited = true;
        instance.readinessAbort.abort();
        const normalized = normalizeProcessExitCode(rawExitCode);
        instance.exitCode = normalized.exitCode;
        const nowExit = new Date();
        instance.stoppedAt = nowExit;
        instance.lastActivityAt = nowExit;
        instance.logs.flush();

        const codeLabel =
          normalized.exitCode !== null
            ? `code ${normalized.exitCode}`
            : signal
              ? `signal ${signal}`
              : "unknown status";
        instance.logs.appendSystem(
          `Child process exit detected (pid=${instance.pid ?? "unknown"}, ${codeLabel}).`
        );

        if (instance.stopRequested) {
          instance.status = "stopped";
          instance.lastError = null;
          instance.logs.appendSystem("Preview server stopped.");
        } else if (instance.status === "failed" && instance.lastError) {
          // Preserve an existing failure reason (e.g. startup timeout) when
          // terminating the failed process tree cleanly.
          instance.logs.appendSystem(
            `Failed preview server exited (${codeLabel}).`
          );
        } else if (instance.status === "starting") {
          instance.status = "failed";
          instance.lastError = `Preview server exited during startup (${codeLabel}).`;
          instance.logs.appendSystem(instance.lastError);
        } else {
          instance.status = "exited";
          instance.lastError =
            normalized.exitCode === 0
              ? null
              : `Preview server exited unexpectedly (${codeLabel}).`;
          instance.logs.appendSystem(
            instance.lastError ?? "Preview server exited cleanly."
          );
        }

        // During a controlled stop, terminateInstance owns port release and workspace
        // cleanup so they happen ONLY after descendant termination is verified.
        if (!instance.stopRequested) {
          this.portManager.releasePort(instance.port, instance.projectId);
          this.instances.delete(instance.projectId);
          void this.persistInstance(instance);
          void instance.workspace
            .cleanup()
            .then(() => {
              instance.logs.appendSystem("Workspace cleanup completed.");
            })
            .catch(() => {
              // ignore cleanup errors
            });
        }
        instance.resolveExit();
      });

      const startupTimeoutMs =
        options?.startupTimeoutMs ??
        (detected.framework === "nextjs" || detected.framework === "vite"
          ? DEFAULT_STARTUP_TIMEOUT_MS
          : FAST_STARTUP_TIMEOUT_MS);

      const readinessPromise = this.monitorReadiness(instance, startupTimeoutMs);

      if (options?.awaitReady) {
        await readinessPromise;
        if (instance.status === "failed") {
          throw new PreviewError(
            instance.lastError?.includes("timed out")
              ? "STARTUP_TIMEOUT"
              : "SERVER_START_FAILED",
            instance.lastError ?? "Preview server failed to start.",
            500,
            { port: instance.port, exitCode: instance.exitCode }
          );
        }
      } else {
        void readinessPromise;
      }

      return toDtoFromActive(instance);
    } catch (error) {
      if (allocatedPort !== null && !this.instances.has(project.id)) {
        this.portManager.releasePort(allocatedPort, project.id);
      }
      if (workspace && !this.instances.has(project.id)) {
        await workspace.cleanup();
      }
      if (error instanceof PreviewError) throw error;
      throw new PreviewError(
        "SERVER_START_FAILED",
        error instanceof Error
          ? scrubSecretsFromOutput(error.message)
          : "Unable to start preview server.",
        500
      );
    } finally {
      this.projectLocks.delete(project.id);
    }
  }

  private async monitorReadiness(
    instance: ActivePreviewInstance,
    timeoutMs: number
  ): Promise<void> {
    const result = await waitForServerReadiness({
      port: instance.port,
      host: instance.host,
      timeoutMs,
      intervalMs: this.deps.healthCheckIntervalMs,
      isProcessAlive: () => !instance.exited && !instance.stopRequested,
      hasLogReadinessHint: () => instance.logReadinessDetected,
      abortSignal: instance.readinessAbort.signal,
      probe:
        this.deps.probeHttp ??
        ((port, host) => probePreviewHttp(port, { host })),
    });

    if (instance.exited || instance.stopRequested) return;

    if (result.ready) {
      instance.status = "running";
      instance.lastActivityAt = new Date();
      instance.lastError = null;
      instance.logs.appendSystem(
        `Readiness detected on ${instance.previewUrl} (${result.elapsedMs}ms, status=${result.statusCode ?? "ok"}).`
      );
      await this.persistInstance(instance);
      return;
    }

    if (result.reason === "timeout") {
      instance.status = "failed";
      instance.lastError = `Preview server startup timed out after ${Math.round(timeoutMs / 1000)}s without responding on ${instance.previewUrl}.`;
      instance.logs.appendSystem(instance.lastError);
      await this.persistInstance(instance);
      await this.terminateInstance(instance, "failed");
    }
  }

  private async terminateInstance(
    instance: ActivePreviewInstance,
    finalStatus: "stopped" | "failed"
  ): Promise<void> {
    if (instance.exited) return;

    instance.stopRequested = finalStatus === "stopped";
    instance.status = finalStatus === "stopped" ? "stopping" : "failed";
    instance.readinessAbort.abort();
    await this.persistInstance(instance);

    const gracefulMs =
      this.deps.processLifecycle?.gracefulTimeoutMs ??
      this.deps.gracefulStopTimeoutMs ??
      GRACEFUL_STOP_TIMEOUT_MS;

    const termResult = await terminateProcessTree(
      instance.child,
      () => instance.exited,
      instance.exitPromise,
      {
        ...this.deps.processLifecycle,
        gracefulTimeoutMs: gracefulMs,
        log: (msg) => instance.logs.appendSystem(msg),
      }
    );

    if (!termResult.verifiedDead) {
      // Do NOT mark as stopped or release the port when tracked processes remain alive.
      instance.status = "failed";
      instance.lastError =
        termResult.reason ??
        "Unable to confirm that all preview server processes terminated.";
      instance.lastActivityAt = new Date();
      await this.persistInstance(instance);
      throw new PreviewError(
        "SERVER_STOP_FAILED",
        instance.lastError,
        500,
        {
          rootPid: termResult.rootPid,
          remainingPids: termResult.remainingPids,
          method: termResult.method,
        }
      );
    }

    // Termination is confirmed — now safely finalize state, release port, and clean workspace.
    if (!instance.exited) {
      instance.exited = true;
    }
    instance.status = finalStatus;
    instance.stoppedAt = new Date();
    instance.lastActivityAt = instance.stoppedAt;
    if (finalStatus === "stopped") {
      instance.lastError = null;
    }
    this.portManager.releasePort(instance.port, instance.projectId);
    this.instances.delete(instance.projectId);
    await this.persistInstance(instance);
    await instance.workspace.cleanup();
    instance.logs.appendSystem("Workspace cleanup completed.");
    instance.resolveExit();
  }

  async stop(userId: string, projectId: string): Promise<PreviewServerDTO> {
    const project = await this.getLoadProject()(userId, projectId);
    const active = this.instances.get(project.id);

    if (!active) {
      const reconciled = await this.reconcilePersistedServer(project.id);
      if (reconciled) {
        return reconciled;
      }
      return {
        id: null,
        projectId: project.id,
        userId: project.userId,
        runtime: "none",
        framework: "unknown",
        pid: null,
        port: null,
        host: PREVIEW_HOST,
        previewUrl: null,
        command: "",
        arguments: [],
        status: "stopped",
        exitCode: null,
        lastError: null,
        startedAt: null,
        lastActivityAt: null,
        stoppedAt: null,
        updatedAt: null,
      };
    }

    await this.terminateInstance(active, "stopped");
    return toDtoFromActive(active);
  }

  async restart(
    userId: string,
    projectId: string,
    options?: StartPreviewOptions
  ): Promise<PreviewServerDTO> {
    await this.stop(userId, projectId);
    return this.start(userId, projectId, options);
  }

  async getLogs(
    userId: string,
    projectId: string,
    options?: { afterSeq?: number; limit?: number }
  ): Promise<PreviewLogsResponse> {
    const project = await this.getLoadProject()(userId, projectId);
    const active = this.instances.get(project.id);
    const buffer = active?.logs ?? this.lastLogs.get(project.id);
    const status = active
      ? active.status
      : ((await this.reconcilePersistedServer(project.id))?.status ?? "stopped");

    if (!buffer) {
      return {
        projectId: project.id,
        status,
        logs: [],
        lastSeq: 0,
        truncated: false,
        totalBytes: 0,
      };
    }

    const snap = buffer.getSince(options?.afterSeq ?? 0, options?.limit ?? 200);
    return {
      projectId: project.id,
      status,
      ...snap,
    };
  }

  async shutdownAll(): Promise<void> {
    const activeList = Array.from(this.instances.values());
    await Promise.allSettled(
      activeList.map((inst) => this.terminateInstance(inst, "stopped"))
    );
  }
}

const PREVIEW_MANAGER_VERSION = 3;

const globalForPreview = globalThis as unknown as {
  __patchPreviewServerManager?: PreviewServerManager;
  __patchPreviewServerManagerVersion?: number;
  __patchPreviewShutdownRegistered?: boolean;
};

export function getPreviewServerManager(): PreviewServerManager {
  if (
    !globalForPreview.__patchPreviewServerManager ||
    globalForPreview.__patchPreviewServerManagerVersion !== PREVIEW_MANAGER_VERSION
  ) {
    if (globalForPreview.__patchPreviewServerManager) {
      void globalForPreview.__patchPreviewServerManager.shutdownAll();
    }
    globalForPreview.__patchPreviewServerManager = new PreviewServerManager();
    globalForPreview.__patchPreviewServerManagerVersion = PREVIEW_MANAGER_VERSION;
  }
  if (!globalForPreview.__patchPreviewShutdownRegistered) {
    globalForPreview.__patchPreviewShutdownRegistered = true;
    const cleanup = () => {
      void globalForPreview.__patchPreviewServerManager?.shutdownAll();
    };
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
    process.once("beforeExit", cleanup);
  }
  return globalForPreview.__patchPreviewServerManager;
}
