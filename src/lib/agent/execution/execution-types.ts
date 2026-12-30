import type { ProjectSource } from "@/lib/projects/types";

export const DEFAULT_COMMAND_TIMEOUT_MS = 30_000; // 30s
export const MIN_COMMAND_TIMEOUT_MS = 1_000; // 1s
export const MAX_COMMAND_TIMEOUT_MS = 120_000; // 2m
export const MAX_OUTPUT_BYTES = 128 * 1024; // 128 KB per stream (stdout/stderr)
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
  maxOutputBytes: number;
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

export type ExecutionStreamEvent =
  | {
      type: "meta";
      execution: CommandExecutionDetailDTO;
    }
  | {
      type: "status";
      executionId: string;
      status: CommandExecutionStatus;
      message?: string;
    }
  | {
      type: "stdout";
      executionId: string;
      chunk: string;
      truncated?: boolean;
    }
  | {
      type: "stderr";
      executionId: string;
      chunk: string;
      truncated?: boolean;
    }
  | {
      type: "done";
      execution: CommandExecutionDetailDTO;
    }
  | {
      type: "error";
      executionId?: string;
      code: string;
      message: string;
      status?: number;
    };

export interface PreparedWorkspace {
  rootDir: string;
  fileCount: number;
  totalBytes: number;
  skippedSensitiveCount: number;
  skippedLargeCount: number;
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
