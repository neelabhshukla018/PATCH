import type { ProjectSource } from "@/lib/projects/types";

export const DEFAULT_COMMAND_TIMEOUT_MS = 30_000; // 30s (generic commands)
export const MIN_COMMAND_TIMEOUT_MS = 1_000; // 1s
export const MAX_COMMAND_TIMEOUT_MS = 120_000; // 2m (generic commands)
export const DEFAULT_TYPECHECK_TIMEOUT_MS = 90_000; // 90s (tsc --noEmit)
export const MAX_TYPECHECK_TIMEOUT_MS = 180_000; // 3m
export const DEFAULT_TEST_TIMEOUT_MS = 90_000; // 90s (test suites)
export const MAX_TEST_TIMEOUT_MS = 300_000; // 5m
export const DEFAULT_LINT_TIMEOUT_MS = 60_000; // 60s (eslint)
export const MAX_LINT_TIMEOUT_MS = 180_000; // 3m
export const DEFAULT_BUILD_TIMEOUT_MS = 180_000; // 3m (production builds)
export const MAX_BUILD_TIMEOUT_MS = 420_000; // 7m
export const DEFAULT_INSTALL_TIMEOUT_MS = 600_000; // 10m (dependency installation)
export const MAX_INSTALL_TIMEOUT_MS = 1_800_000; // 30m safe operational ceiling
export const MAX_OUTPUT_BYTES = 128 * 1024; // 128 KB per stream (stdout/stderr)

export type CommandTimeoutCategory =
  | "install"
  | "typecheck"
  | "test"
  | "lint"
  | "build"
  | "generic";

export function classifyCommandTimeoutCategory(
  command: string,
  args: readonly string[] = []
): CommandTimeoutCategory {
  if (isDependencyInstallCommand(command, args)) return "install";

  const cmd = command.trim().toLowerCase();
  const a0 = (args[0] ?? "").trim().toLowerCase();
  const a1 = (args[1] ?? "").trim().toLowerCase();

  if (cmd === "tsc" || (cmd === "npx" && a0 === "tsc")) {
    return "typecheck";
  }
  if ((cmd === "npm" || cmd === "pnpm" || cmd === "yarn") && (a0 === "run" || a0 === "run-script")) {
    if (a1 === "typecheck" || a1 === "type-check" || a1 === "tsc") return "typecheck";
    if (a1 === "lint" || a1 === "lint:check") return "lint";
    if (a1 === "test" || a1.startsWith("test:")) return "test";
    if (a1 === "build" || a1.startsWith("build:")) return "build";
  }
  if ((cmd === "npm" || cmd === "pnpm" || cmd === "yarn") && (a0 === "test" || a0 === "t")) {
    return "test";
  }
  if (
    cmd === "pytest" ||
    ((cmd === "python" || cmd === "python3") && a0 === "-m" && (a1 === "pytest" || a1 === "unittest")) ||
    (cmd === "npx" && (a0 === "vitest" || a0 === "jest"))
  ) {
    return "test";
  }
  if (cmd === "eslint" || (cmd === "npx" && a0 === "eslint")) {
    return "lint";
  }
  return "generic";
}

function clampTimeout(rawEnv: string | undefined, fallback: number, ceiling: number): number {
  const parsed = parsePositiveIntEnv(rawEnv);
  return Math.min(Math.max(parsed ?? fallback, MIN_COMMAND_TIMEOUT_MS), ceiling);
}

/**
 * Returns command-specific default and maximum timeouts, safely clamped to
 * operational upper bounds (no unlimited commands).
 */
export function getCommandTimeoutLimits(
  command: string,
  args: readonly string[] = [],
  env: Record<string, string | undefined> = process.env
): { category: CommandTimeoutCategory; defaultMs: number; maxMs: number } {
  const category = classifyCommandTimeoutCategory(command, args);
  switch (category) {
    case "install": {
      const limits = getInstallTimeoutLimits(env);
      return { category, ...limits };
    }
    case "typecheck": {
      const maxMs = MAX_TYPECHECK_TIMEOUT_MS;
      return {
        category,
        defaultMs: clampTimeout(env.PATCH_TYPECHECK_TIMEOUT_MS, DEFAULT_TYPECHECK_TIMEOUT_MS, maxMs),
        maxMs,
      };
    }
    case "test": {
      const maxMs = MAX_TEST_TIMEOUT_MS;
      return {
        category,
        defaultMs: clampTimeout(env.PATCH_TEST_TIMEOUT_MS, DEFAULT_TEST_TIMEOUT_MS, maxMs),
        maxMs,
      };
    }
    case "lint": {
      const maxMs = MAX_LINT_TIMEOUT_MS;
      return {
        category,
        defaultMs: clampTimeout(env.PATCH_LINT_TIMEOUT_MS, DEFAULT_LINT_TIMEOUT_MS, maxMs),
        maxMs,
      };
    }
    case "build": {
      const maxMs = MAX_BUILD_TIMEOUT_MS;
      return {
        category,
        defaultMs: clampTimeout(env.PATCH_BUILD_TIMEOUT_MS, DEFAULT_BUILD_TIMEOUT_MS, maxMs),
        maxMs,
      };
    }
    default:
      return {
        category: "generic",
        defaultMs: DEFAULT_COMMAND_TIMEOUT_MS,
        maxMs: MAX_COMMAND_TIMEOUT_MS,
      };
  }
}

export function isNodeDependencyInstallCommand(
  command: string,
  args: readonly string[] = []
): boolean {
  const normalizedCommand = command.trim().toLowerCase();
  const firstArg = (args[0] ?? "").trim().toLowerCase();
  return (
    normalizedCommand === "npm" &&
    (firstArg === "install" || firstArg === "i" || firstArg === "ci")
  );
}

export function isPythonDependencyInstallCommand(
  command: string,
  args: readonly string[] = []
): boolean {
  const normalizedCommand = command.trim().toLowerCase();
  if (normalizedCommand !== "python" && normalizedCommand !== "python3") {
    return false;
  }
  const firstArg = (args[0] ?? "").trim().toLowerCase();
  const secondArg = (args[1] ?? "").trim().toLowerCase();
  const thirdArg = (args[2] ?? "").trim().toLowerCase();
  return firstArg === "-m" && secondArg === "pip" && thirdArg === "install";
}

export function isDependencyInstallCommand(
  command: string,
  args: readonly string[] = []
): boolean {
  return (
    isNodeDependencyInstallCommand(command, args) ||
    isPythonDependencyInstallCommand(command, args)
  );
}

function parsePositiveIntEnv(raw: string | undefined): number | null {
  if (!raw) return null;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

/**
 * Returns the effective dependency installation timeout limits from environment
 * configuration, safely clamped within operational bounds.
 */
export function getInstallTimeoutLimits(
  env: Record<string, string | undefined> = process.env
): { defaultMs: number; maxMs: number } {
  const envMax = parsePositiveIntEnv(env.PATCH_MAX_INSTALL_TIMEOUT_MS);
  const maxMs = Math.min(
    Math.max(envMax ?? MAX_INSTALL_TIMEOUT_MS, MIN_COMMAND_TIMEOUT_MS),
    MAX_INSTALL_TIMEOUT_MS
  );
  const envDefault = parsePositiveIntEnv(env.PATCH_INSTALL_TIMEOUT_MS);
  const defaultMs = Math.min(
    Math.max(envDefault ?? DEFAULT_INSTALL_TIMEOUT_MS, MIN_COMMAND_TIMEOUT_MS),
    maxMs
  );
  return { defaultMs, maxMs };
}
export const MAX_HISTORY_LIMIT = 100;
export const DEFAULT_HISTORY_LIMIT = 30;
export const MAX_CONCURRENT_EXECUTIONS_PER_USER = 2;
export const MAX_MATERIALIZED_FILES = 500;
export const MAX_MATERIALIZED_TOTAL_BYTES = 15 * 1024 * 1024; // 15 MB

export type CommandExecutionStatus =
  | "queued"
  | "validating"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "timed_out"
  | "blocked";

export type CommandRiskLevel = "read_only" | "mutating" | "dangerous";

export type ExecutionProviderId =
  | "local-bridge"
  | "created-isolated"
  | "github-snapshot";

export type ExecutionIsolationLevel =
  | "none"
  | "process-temp-workspace"
  | "container-sandbox";

export type ExecutionErrorCode =
  | "EXECUTION_NOT_SUPPORTED"
  | "BRIDGE_REQUIRED"
  | "EXECUTION_DISABLED"
  | "COMMAND_BLOCKED"
  | "COMMAND_INVALID"
  | "INVALID_WORKING_DIRECTORY"
  | "APPROVAL_REQUIRED"
  | "APPROVAL_INVALID"
  | "EXECUTION_NOT_FOUND"
  | "EXECUTION_NOT_CANCELLABLE"
  | "EXECUTION_ALREADY_FINISHED"
  | "CONCURRENCY_LIMIT_EXCEEDED"
  | "WORKSPACE_PREPARATION_FAILED"
  | "PROJECT_NOT_INITIALIZED"
  | "MISSING_PACKAGE_JSON"
  | "INVALID_PACKAGE_JSON"
  | "INVALID_PYTHON_MANIFEST"
  | "MISSING_SCRIPT"
  | "DEPENDENCIES_NOT_INSTALLED"
  | "DEPENDENCY_INSTALL_FAILED"
  | "UNSUPPORTED_PACKAGE_MANAGER"
  | "TIMEOUT"
  | "CANCELLED"
  | "INTERNAL_ERROR";

export class ExecutionError extends Error {
  readonly code: ExecutionErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ExecutionErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ExecutionError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ExecutionCommandSpec {
  command: string;
  args: string[];
  workingDirectory?: string;
  timeoutMs?: number;
}

export interface CommandPreset {
  id: string;
  label: string;
  description: string;
  command: string;
  args: string[];
  riskLevel: Exclude<CommandRiskLevel, "dangerous">;
  requiresApproval: boolean;
}

export interface CommandPolicyDecision {
  allowed: boolean;
  riskLevel: CommandRiskLevel;
  requiresApproval: boolean;
  normalizedCommand: string;
  normalizedArgs: string[];
  displayCommand: string;
  normalizedWorkingDirectory: string;
  timeoutMs: number;
  reason?: string;
  code?: ExecutionErrorCode;
}

export interface RuntimeProbeResult {
  name: string;
  available: boolean;
  version: string | null;
}

export interface ExecutionCapabilities {
  source: ProjectSource;
  providerId: ExecutionProviderId;
  supported: boolean;
  requiresBridge: boolean;
  isolated: boolean;
  isolationLevel: ExecutionIsolationLevel;
  supportsStreaming: boolean;
  supportsCancellation: boolean;
  supportsPackageInstall: boolean;
  readOnlyOnly: boolean;
  requiresApprovalForMutating: boolean;
  availableRuntimes: string[];
  permittedCommands: string[];
  blockedReason: string | null;
  isolationNotice: string;
  notes: string[];
  limitations: string[];
  presets: CommandPreset[];
  maxTimeoutMs: number;
  defaultInstallTimeoutMs?: number;
  maxInstallTimeoutMs?: number;
  maxOutputBytes: number;
}

export type ProjectReadinessStatus =
  | "ready"
  | "not_initialized"
  | "missing_package_json"
  | "invalid_package_json"
  | "invalid_python_manifest"
  | "dependencies_not_installed"
  | "no_manifest_needed";

export type ProjectDetectedRuntime = "node" | "python" | "mixed" | "none";

export interface ProjectExecutionReadiness {
  status: ProjectReadinessStatus;
  runtime?: ProjectDetectedRuntime;
  initialized: boolean;
  persistedFileCount: number;
  treeFileCount: number;
  hasPackageJson: boolean;
  packageJsonValid: boolean | null;
  packageManager: "npm" | "pnpm" | "yarn" | "pip" | null;
  packageManagerSupported: boolean;
  hasLockfile: boolean;
  lockfileName: string | null;
  dependenciesDeclared: number;
  dependenciesInstalled: boolean;
  dependencyCacheKey: string | null;
  unsupportedPackageManagerReason: string | null;
  hasPythonManifest?: boolean;
  pythonManifestType?: "pyproject.toml" | "requirements.txt" | "both" | null;
  pythonManifestValid?: boolean | null;
  pythonManifestError?: string | null;
  pythonVersion?: string | null;
  pythonDependenciesDeclared?: number;
  pythonOptionalDevDependencies?: string[];
  pythonDependenciesInstalled?: boolean;
  pythonDependencyCacheKey?: string | null;
  pythonInstallArgs?: string[] | null;
  pythonInstallCommand?: string | null;
  writesPersisted: boolean;
  message: string;
}

export interface ExecutionEnvironmentInfo {
  projectId: string;
  source: ProjectSource;
  providerId: ExecutionProviderId;
  supported: boolean;
  isolated: boolean;
  isolationLevel: ExecutionIsolationLevel;
  packageManager: string | null;
  framework: string | null;
  primaryLanguage: string | null;
  availableScripts: string[];
  runtimes: RuntimeProbeResult[];
  detectedAt: string;
  notes: string[];
  readiness?: ProjectExecutionReadiness;
}

export interface CommandExecutionSummaryDTO {
  id: string;
  projectId: string;
  userId: string;
  conversationId: string | null;
  planId: string | null;
  taskId: string | null;
  provider: string;
  source: ProjectSource;
  command: string;
  arguments: string[];
  displayCommand: string;
  workingDirectory: string;
  riskLevel: CommandRiskLevel;
  status: CommandExecutionStatus;
  requiresApproval: boolean;
  approvedAt: string | null;
  cancelledAt: string | null;
  exitCode: number | null;
  signal: string | null;
  stdoutPreview: string;
  stderrPreview: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number | null;
  timeoutMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface CommandExecutionDetailDTO extends CommandExecutionSummaryDTO {
  stdout: string;
  stderr: string;
  approvedByUserId: string | null;
  cancelledByUserId: string | null;
  metadata: Record<string, unknown> | null;
}

export type ExecutionProgressStage =
  | "manifest_validated"
  | "workspace_prepared"
  | "installing"
  | "resolving"
  | "downloading"
  | "verifying"
  | "caching"
  | "completed"
  | "failed"
  | "cancelled"
  | "timed_out"
  | "interrupted";

export interface ExecutionProgressItem {
  stage: ExecutionProgressStage;
  label: string;
  state: "pending" | "active" | "completed" | "failed" | "skipped";
  detail?: string;
  timestamp: string;
}

export type ExecutionStreamEvent =
  | {
      type: "meta";
      execution: CommandExecutionDetailDTO;
      seq?: number;
    }
  | {
      type: "status";
      executionId: string;
      status: CommandExecutionStatus;
      message?: string;
      seq?: number;
    }
  | {
      type: "progress";
      executionId: string;
      stage: ExecutionProgressStage;
      label: string;
      detail?: string;
      timestamp: string;
      seq?: number;
    }
  | {
      type: "stdout";
      executionId: string;
      chunk: string;
      truncated?: boolean;
      seq?: number;
    }
  | {
      type: "stderr";
      executionId: string;
      chunk: string;
      truncated?: boolean;
      seq?: number;
    }
  | {
      type: "done";
      execution: CommandExecutionDetailDTO;
      seq?: number;
    }
  | {
      type: "error";
      executionId?: string;
      code: string;
      message: string;
      status?: number;
      seq?: number;
    };

export interface PreparedWorkspace {
  rootDir: string;
  fileCount: number;
  totalBytes: number;
  skippedSensitiveCount: number;
  skippedLargeCount: number;
  rootFileNames?: string[];
  hasPackageJson?: boolean;
  packageJsonValid?: boolean | null;
  packageJsonError?: string | null;
  packageJsonScripts?: string[];
  dependenciesDeclared?: number;
  packageManager?: "npm" | "pnpm" | "yarn" | "pip" | null;
  hasLockfile?: boolean;
  lockfileName?: string | null;
  hasNodeModules?: boolean;
  dependencyCacheKey?: string | null;
  hasPythonManifest?: boolean;
  pythonManifestType?: "pyproject.toml" | "requirements.txt" | "both" | null;
  pythonManifestValid?: boolean | null;
  pythonManifestError?: string | null;
  pythonDependenciesDeclared?: number;
  pythonOptionalDevDependencies?: string[];
  pythonInstallArgs?: string[] | null;
  pythonVersion?: string | null;
  pythonHasVenv?: boolean;
  pythonVenvDir?: string | null;
  pythonExecutablePath?: string | null;
  pythonDependencyCacheKey?: string | null;
  cleanup: () => Promise<void>;
}

export const COMMAND_PRESETS: CommandPreset[] = [
  {
    id: "node-version",
    label: "Node Version",
    description: "Inspect installed Node.js runtime version.",
    command: "node",
    args: ["--version"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
  {
    id: "npm-version",
    label: "npm Version",
    description: "Inspect installed npm version.",
    command: "npm",
    args: ["--version"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
  {
    id: "git-status",
    label: "Git Status",
    description: "Check working tree status (read-only).",
    command: "git",
    args: ["status"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
  {
    id: "git-diff",
    label: "Git Diff",
    description: "Inspect unstaged changes (read-only).",
    command: "git",
    args: ["diff"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
  {
    id: "prisma-validate",
    label: "Prisma Validate",
    description: "Validate Prisma schema syntax.",
    command: "npx",
    args: ["prisma", "validate"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
  {
    id: "npm-install",
    label: "Install Dependencies",
    description:
      "Install declared package.json dependencies into an isolated cache with --ignore-scripts (requires approval).",
    command: "npm",
    args: ["install"],
    riskLevel: "mutating",
    requiresApproval: true,
  },
  {
    id: "npm-typecheck",
    label: "Typecheck",
    description: "Run project typecheck script (requires approval).",
    command: "npm",
    args: ["run", "typecheck"],
    riskLevel: "mutating",
    requiresApproval: true,
  },
  {
    id: "npm-lint",
    label: "Lint",
    description: "Run project lint script (requires approval).",
    command: "npm",
    args: ["run", "lint"],
    riskLevel: "mutating",
    requiresApproval: true,
  },
  {
    id: "npm-test",
    label: "Run Tests",
    description: "Run project test suite (requires approval).",
    command: "npm",
    args: ["test"],
    riskLevel: "mutating",
    requiresApproval: true,
  },
  {
    id: "npm-build",
    label: "Build",
    description: "Run production build script (requires approval).",
    command: "npm",
    args: ["run", "build"],
    riskLevel: "mutating",
    requiresApproval: true,
  },
  {
    id: "python-pytest",
    label: "Pytest",
    description: "Run Python pytest suite (read-only test invocation).",
    command: "python",
    args: ["-m", "pytest"],
    riskLevel: "read_only",
    requiresApproval: false,
  },
];
