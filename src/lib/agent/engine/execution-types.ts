import { z } from "zod";
import type { ProjectSource } from "@/lib/projects/types";
import type { RiskLevel } from "@/lib/agent/types";

export const DEFAULT_MAX_CONCURRENCY = 1;
export const MAX_ALLOWED_CONCURRENCY = 4;
export const DEFAULT_MAX_AUTO_RECOVERY_ATTEMPTS = 2;
export const DEFAULT_MAX_TOTAL_ATTEMPTS_PER_TASK = 3;
export const DEFAULT_MAX_TOOL_CALLS_PER_TASK = 20;
export const DEFAULT_MAX_EXECUTION_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_TOOL_TIMEOUT_MS = 45_000; // 45s per tool call
export const MAX_PERSISTED_OUTPUT_CHARS = 32_000;

export type AgentExecutionStatus =
  | "pending"
  | "planning"
  | "awaiting_approval"
  | "approved"
  | "running"
  | "paused"
  | "recovering"
  | "completed"
  | "partially_completed"
  | "failed"
  | "cancelled";

export type AgentExecutionTaskStatus =
  | "pending"
  | "ready"
  | "running"
  | "completed"
  | "failed"
  | "skipped"
  | "blocked"
  | "awaiting_approval";

export type AgentToolCallStatus =
  | "pending"
  | "awaiting_approval"
  | "running"
  | "completed"
  | "failed"
  | "rejected"
  | "timed_out";

export type AgentVerificationStatus =
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "not_available"
  | "skipped";

export type OperationRiskCategory =
  | "read_only"
  | "reversible_modification"
  | "destructive_operation"
  | "terminal_command"
  | "dependency_install"
  | "dangerous_operation";

export type ApprovalKind =
  | "plan"
  | "file_modification"
  | "destructive_operation"
  | "terminal_command"
  | "dependency_install"
  | "recovery_retry";

export type ApprovalDecision = "pending" | "approved" | "rejected";

export type ExecutionEventType =
  | "execution.created"
  | "execution.planning"
  | "execution.awaiting_approval"
  | "execution.approved"
  | "execution.started"
  | "execution.paused"
  | "execution.resumed"
  | "execution.cancelled"
  | "execution.completed"
  | "execution.partially_completed"
  | "execution.failed"
  | "task.started"
  | "task.progress"
  | "task.completed"
  | "task.failed"
  | "task.skipped"
  | "task.blocked"
  | "tool.started"
  | "tool.completed"
  | "tool.failed"
  | "verification.started"
  | "verification.completed"
  | "recovery.started"
  | "recovery.completed"
  | "recovery.escalated"
  | "approval.required"
  | "approval.resolved";

export class AgentEngineError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "AgentEngineError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ExecutionTaskDTO {
  id: string;
  executionId: string;
  planTaskId: string | null;
  taskKey: string;
  title: string;
  description: string;
  objective: string;
  dependencies: string[];
  requiredTools: string[];
  relevantFilePaths: string[];
  riskLevel: RiskLevel;
  executionOrder: number;
  status: AgentExecutionTaskStatus;
  attemptCount: number;
  recoveryAttempts: number;
  output: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  verificationStatus: AgentVerificationStatus;
  changesApplied: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ToolCallDTO {
  id: string;
  executionId: string;
  taskId: string | null;
  toolName: string;
  riskCategory: OperationRiskCategory;
  status: AgentToolCallStatus;
  input: Record<string, unknown>;
  output: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  attempt: number;
  requiresApproval: boolean;
  approvedAt: string | null;
  approvedByUserId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface VerificationDTO {
  id: string;
  executionId: string;
  taskId: string | null;
  commandExecutionId: string | null;
  checkType: string;
  command: string;
  status: AgentVerificationStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number | null;
  summary: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ExecutionApprovalDTO {
  id: string;
  executionId: string;
  taskId: string | null;
  toolCallId: string | null;
  kind: ApprovalKind;
  riskCategory: OperationRiskCategory;
  title: string;
  reason: string;
  risks: string[];
  affectedFiles: string[];
  command: string | null;
  decision: ApprovalDecision;
  decidedByUserId: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ExecutionEventDTO {
  id: string;
  executionId: string;
  seq: number;
  type: ExecutionEventType;
  taskId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionFinalReport {
  completedAt: string;
  status: AgentExecutionStatus;
  verifiedFacts: {
    tasksCompleted: number;
    tasksSkipped: number;
    tasksFailed: number;
    tasksBlocked: number;
    filesCreated: string[];
    filesModified: string[];
    filesDeleted: string[];
    commandsExecuted: Array<{
      command: string;
      exitCode: number | null;
      status: string;
      durationMs: number | null;
    }>;
    changesApplied?: boolean;
    verifications: Array<{
      checkType: string;
      command: string;
      status: AgentVerificationStatus;
      exitCode: number | null;
      durationMs: number | null;
      stdout?: string;
      stderr?: string;
    }>;
    remainingIssues: string[];
  };
  aiExplanation: string | null;
}

export interface AgentExecutionSummaryDTO {
  id: string;
  userId: string;
  projectId: string;
  conversationId: string | null;
  planId: string | null;
  planVersion: number | null;
  idempotencyKey: string | null;
  isRerun: boolean;
  rerunOfExecutionId: string | null;
  request: string;
  title: string;
  objective: string;
  status: AgentExecutionStatus;
  source: ProjectSource;
  maxConcurrency: number;
  currentTaskId: string | null;
  lastEventSeq: number;
  taskCounts: {
    total: number;
    pending: number;
    ready: number;
    running: number;
    completed: number;
    failed: number;
    skipped: number;
    blocked: number;
    awaitingApproval: number;
  };
  pendingApprovalCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  approvedAt: string | null;
  startedAt: string | null;
  pausedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentExecutionDetailDTO extends AgentExecutionSummaryDTO {
  maxAutoRecoveryAttempts: number;
  maxTotalAttemptsPerTask: number;
  maxToolCallsPerTask: number;
  maxDurationMs: number;
  summary: ExecutionFinalReport | null;
  tasks: ExecutionTaskDTO[];
  toolCalls: ToolCallDTO[];
  verifications: VerificationDTO[];
  approvals: ExecutionApprovalDTO[];
  events: ExecutionEventDTO[];
}

export interface ProposedToolCall {
  toolName: string;
  args: Record<string, unknown>;
  reason?: string;
}

export const createExecutionSchema = z.object({
  request: z.string().trim().min(1).max(8000).optional(),
  planId: z.string().uuid().optional(),
  conversationId: z.string().uuid().optional(),
  idempotencyKey: z.string().trim().min(1).max(160).optional(),
  rerun: z.boolean().optional(),
  rerunOfExecutionId: z.string().uuid().optional(),
  maxConcurrency: z.number().int().min(1).max(MAX_ALLOWED_CONCURRENCY).optional(),
  autoStartAfterApproval: z.boolean().optional(),
});

export const approveExecutionSchema = z.object({
  approvalId: z.string().uuid().optional(),
  confirmApproval: z.literal(true, {
    message: "Explicit approval confirmation is required.",
  }),
  note: z.string().trim().max(500).optional(),
  autoStart: z.boolean().optional(),
});

export const rejectExecutionSchema = z.object({
  approvalId: z.string().uuid().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const executionUuidSchema = z.string().uuid();
