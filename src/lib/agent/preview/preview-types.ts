import type { ProjectSource } from "@/lib/projects/types";
import type { ProjectExecutionReadiness } from "@/lib/agent/execution/execution-types";

export const PREVIEW_HOST = "127.0.0.1";
export const MAX_PREVIEW_LOG_LINES = 500;
export const MAX_PREVIEW_LOG_BYTES = 256 * 1024; // 256 KB
export const MAX_CONCURRENT_PREVIEWS_PER_USER = 2;
export const MAX_CONCURRENT_PREVIEWS_GLOBAL = 8;

export const DEFAULT_STARTUP_TIMEOUT_MS = 60_000; // 60s (Next.js / Vite cold start)
export const FAST_STARTUP_TIMEOUT_MS = 25_000; // 25s (Node / Python)
export const GRACEFUL_STOP_TIMEOUT_MS = 4_000; // 4s before forced kill escalation
export const HEALTH_CHECK_INTERVAL_MS = 350;
export const HEALTH_CHECK_REQUEST_TIMEOUT_MS = 1_500;

export type PreviewServerStatus =
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "failed"
  | "exited";

export type PreviewFramework = "nextjs" | "vite" | "node" | "python" | "unknown";
export type PreviewRuntime = "node" | "python" | "none";

export type PreviewErrorCode =
  | "UNAUTHORIZED"
  | "PROJECT_NOT_FOUND"
  | "PREVIEW_NOT_SUPPORTED"
  | "BRIDGE_REQUIRED"
  | "READ_ONLY_PROJECT"
  | "PREVIEW_DISABLED"
  | "UNSUPPORTED_FRAMEWORK"
  | "DEPENDENCIES_NOT_INSTALLED"
  | "RUNTIME_UNAVAILABLE"
  | "PROJECT_NOT_INITIALIZED"
  | "PORT_ALLOCATION_FAILED"
  | "CONCURRENCY_LIMIT_EXCEEDED"
  | "SERVER_ALREADY_RUNNING"
  | "SERVER_START_FAILED"
  | "SERVER_STOP_FAILED"
  | "STARTUP_TIMEOUT"
  | "WORKSPACE_PREPARATION_FAILED"
  | "INTERNAL_ERROR";

export class PreviewError extends Error {
  readonly code: PreviewErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: PreviewErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "PreviewError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export type PreviewDetectionConfidence = "high" | "uncertain" | "none";

export interface PreviewFrameworkDetection {
  supported: boolean;
  runtime: PreviewRuntime;
  framework: PreviewFramework;
  displayName: string;
  command: string | null;
  args: string[];
  scriptName: string | null;
  defaultPort: number;
  portRangeEnd: number;
  readinessPatterns: string[];
  usesPortEnv: boolean;
  reason: string | null;
  /** Optional Stage 7.1 detection confidence & evidence metadata. */
  confidence?: PreviewDetectionConfidence;
  evidence?: string[];
  shortReason?: string | null;
}

export interface PreviewLogEntry {
  seq: number;
  stream: "stdout" | "stderr" | "system";
  line: string;
  timestamp: string;
}

export interface PreviewServerDTO {
  id: string | null;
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
  startedAt: string | null;
  lastActivityAt: string | null;
  stoppedAt: string | null;
  updatedAt: string | null;
  staleRecovered?: boolean;
}

export interface PreviewCapabilities {
  source: ProjectSource;
  supported: boolean;
  requiresBridge: boolean;
  readOnly: boolean;
  isolated: boolean;
  isolationLevel: "none" | "process-temp-workspace" | "container-sandbox";
  isolationNotice: string;
  blockedReason: string | null;
  limitations: string[];
}

export interface PreviewStatusResponse {
  projectId: string;
  source: ProjectSource;
  capabilities: PreviewCapabilities;
  detectedFramework: PreviewFrameworkDetection;
  readiness: ProjectExecutionReadiness | null;
  server: PreviewServerDTO | null;
  canStart: boolean;
  startBlockedReason: string | null;
}

export interface PreviewLogsResponse {
  projectId: string;
  status: PreviewServerStatus;
  logs: PreviewLogEntry[];
  lastSeq: number;
  truncated: boolean;
  totalBytes: number;
}

export interface StartPreviewOptions {
  awaitReady?: boolean;
  startupTimeoutMs?: number;
  preferredPort?: number;
}

/**
 * Abstraction boundary so a future container/VM-based runner can replace the
 * local host process implementation without changing API routes or UI.
 */
export interface PreviewRunner {
  getStatus(userId: string, projectId: string): Promise<PreviewStatusResponse>;
  start(
    userId: string,
    projectId: string,
    options?: StartPreviewOptions
  ): Promise<PreviewServerDTO>;
  stop(userId: string, projectId: string): Promise<PreviewServerDTO>;
  restart(
    userId: string,
    projectId: string,
    options?: StartPreviewOptions
  ): Promise<PreviewServerDTO>;
  getLogs(
    userId: string,
    projectId: string,
    options?: { afterSeq?: number; limit?: number }
  ): Promise<PreviewLogsResponse>;
  shutdownAll(): Promise<void>;
}

export function toDbPreviewStatus(
  status: PreviewServerStatus
): "STARTING" | "RUNNING" | "STOPPING" | "STOPPED" | "FAILED" | "EXITED" {
  switch (status) {
    case "starting":
      return "STARTING";
    case "running":
      return "RUNNING";
    case "stopping":
      return "STOPPING";
    case "failed":
      return "FAILED";
    case "exited":
      return "EXITED";
    case "stopped":
    default:
      return "STOPPED";
  }
}

export function fromDbPreviewStatus(
  status: string | null | undefined
): PreviewServerStatus {
  switch (status) {
    case "STARTING":
      return "starting";
    case "RUNNING":
      return "running";
    case "STOPPING":
      return "stopping";
    case "FAILED":
      return "failed";
    case "EXITED":
      return "exited";
    case "STOPPED":
    default:
      return "stopped";
  }
}
