import type {
  AgentApprovalDecision,
  AgentApprovalKind,
  AgentExecution,
  AgentExecutionApproval,
  AgentExecutionEvent,
  AgentExecutionStatus as DbExecStatus,
  AgentExecutionTask,
  AgentExecutionTaskStatus as DbTaskStatus,
  AgentTaskRiskLevel,
  AgentToolCall,
  AgentToolCallStatus as DbToolStatus,
  AgentVerification,
  AgentVerificationStatus as DbVerifyStatus,
} from "@/generated/prisma/client";
import { fromDbProjectSource } from "@/lib/projects/types";
import type { RiskLevel } from "@/lib/agent/types";
import type {
  AgentExecutionDetailDTO,
  AgentExecutionStatus,
  AgentExecutionSummaryDTO,
  AgentExecutionTaskStatus,
  AgentToolCallStatus,
  AgentVerificationStatus,
  ApprovalDecision,
  ApprovalKind,
  ExecutionApprovalDTO,
  ExecutionEventDTO,
  ExecutionEventType,
  ExecutionFinalReport,
  ExecutionTaskDTO,
  OperationRiskCategory,
  ToolCallDTO,
  VerificationDTO,
} from "@/lib/agent/engine/execution-types";

export function fromDbExecStatus(status: DbExecStatus): AgentExecutionStatus {
  return status.toLowerCase() as AgentExecutionStatus;
}

export function toDbExecStatus(status: AgentExecutionStatus): DbExecStatus {
  return status.toUpperCase() as DbExecStatus;
}

export function fromDbExecTaskStatus(status: DbTaskStatus): AgentExecutionTaskStatus {
  return status.toLowerCase() as AgentExecutionTaskStatus;
}

export function toDbExecTaskStatus(status: AgentExecutionTaskStatus): DbTaskStatus {
  return status.toUpperCase() as DbTaskStatus;
}

export function fromDbToolCallStatus(status: DbToolStatus): AgentToolCallStatus {
  return status.toLowerCase() as AgentToolCallStatus;
}

export function toDbToolCallStatus(status: AgentToolCallStatus): DbToolStatus {
  return status.toUpperCase() as DbToolStatus;
}

export function fromDbVerificationStatus(
  status: DbVerifyStatus
): AgentVerificationStatus {
  return status.toLowerCase() as AgentVerificationStatus;
}

export function toDbVerificationStatus(
  status: AgentVerificationStatus
): DbVerifyStatus {
  return status.toUpperCase() as DbVerifyStatus;
}

export function fromDbApprovalKind(kind: AgentApprovalKind): ApprovalKind {
  return kind.toLowerCase() as ApprovalKind;
}

export function toDbApprovalKind(kind: ApprovalKind): AgentApprovalKind {
  return kind.toUpperCase() as AgentApprovalKind;
}

export function fromDbApprovalDecision(
  decision: AgentApprovalDecision
): ApprovalDecision {
  return decision.toLowerCase() as ApprovalDecision;
}

export function toDbApprovalDecision(
  decision: ApprovalDecision
): AgentApprovalDecision {
  return decision.toUpperCase() as AgentApprovalDecision;
}

export function toDbRiskLevel(risk: RiskLevel): AgentTaskRiskLevel {
  return risk.toUpperCase() as AgentTaskRiskLevel;
}

export function fromDbRiskLevel(risk: AgentTaskRiskLevel): RiskLevel {
  return risk.toLowerCase() as RiskLevel;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function toExecutionTaskDTO(row: AgentExecutionTask): ExecutionTaskDTO {
  return {
    id: row.id,
    executionId: row.executionId,
    planTaskId: row.planTaskId,
    taskKey: row.taskKey,
    title: row.title,
    description: row.description,
    objective: row.objective,
    dependencies: asStringArray(row.dependencies),
    requiredTools: asStringArray(row.requiredTools),
    relevantFilePaths: asStringArray(row.relevantFilePaths),
    riskLevel: fromDbRiskLevel(row.riskLevel),
    executionOrder: row.executionOrder,
    status: fromDbExecTaskStatus(row.status),
    attemptCount: row.attemptCount,
    recoveryAttempts: row.recoveryAttempts,
    output: (row.output ?? null) as Record<string, unknown> | null,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    verificationStatus: fromDbVerificationStatus(row.verificationStatus),
    changesApplied: row.changesApplied,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toToolCallDTO(row: AgentToolCall): ToolCallDTO {
  return {
    id: row.id,
    executionId: row.executionId,
    taskId: row.taskId,
    toolName: row.toolName,
    riskCategory: row.riskCategory as OperationRiskCategory,
    status: fromDbToolCallStatus(row.status),
    input: (row.input ?? {}) as Record<string, unknown>,
    output: (row.output ?? null) as Record<string, unknown> | null,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    durationMs: row.durationMs,
    attempt: row.attempt,
    requiresApproval: row.requiresApproval,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    approvedByUserId: row.approvedByUserId,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toVerificationDTO(row: AgentVerification): VerificationDTO {
  return {
    id: row.id,
    executionId: row.executionId,
    taskId: row.taskId,
    commandExecutionId: row.commandExecutionId,
    checkType: row.checkType,
    command: row.command,
    status: fromDbVerificationStatus(row.status),
    exitCode: row.exitCode,
    stdout: row.stdout,
    stderr: row.stderr,
    durationMs: row.durationMs,
    summary: row.summary,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toApprovalDTO(
  row: AgentExecutionApproval
): ExecutionApprovalDTO {
  return {
    id: row.id,
    executionId: row.executionId,
    taskId: row.taskId,
    toolCallId: row.toolCallId,
    kind: fromDbApprovalKind(row.kind),
    riskCategory: row.riskCategory as OperationRiskCategory,
    title: row.title,
    reason: row.reason,
    risks: asStringArray(row.risks),
    affectedFiles: asStringArray(row.affectedFiles),
    command: row.command,
    decision: fromDbApprovalDecision(row.decision),
    decidedByUserId: row.decidedByUserId,
    decisionNote: row.decisionNote,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toEventDTO(row: AgentExecutionEvent): ExecutionEventDTO {
  return {
    id: row.id,
    executionId: row.executionId,
    seq: row.seq,
    type: row.type as ExecutionEventType,
    taskId: row.taskId,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };
}

export function computeTaskCounts(tasks: AgentExecutionTask[]) {
  const counts = {
    total: tasks.length,
    pending: 0,
    ready: 0,
    running: 0,
    completed: 0,
    failed: 0,
    skipped: 0,
    blocked: 0,
    awaitingApproval: 0,
  };
  for (const t of tasks) {
    switch (t.status) {
      case "PENDING":
        counts.pending += 1;
        break;
      case "READY":
        counts.ready += 1;
        break;
      case "RUNNING":
        counts.running += 1;
        break;
      case "COMPLETED":
        counts.completed += 1;
        break;
      case "FAILED":
        counts.failed += 1;
        break;
      case "SKIPPED":
        counts.skipped += 1;
        break;
      case "BLOCKED":
        counts.blocked += 1;
        break;
      case "AWAITING_APPROVAL":
        counts.awaitingApproval += 1;
        break;
    }
  }
  return counts;
}

export function toExecutionSummaryDTO(
  row: AgentExecution & {
    tasks: AgentExecutionTask[];
    approvals?: Array<{ decision: AgentApprovalDecision }>;
  }
): AgentExecutionSummaryDTO {
  const pendingApprovalCount = row.approvals
    ? row.approvals.filter((a) => a.decision === "PENDING").length
    : 0;

  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    conversationId: row.conversationId,
    planId: row.planId,
    planVersion: row.planVersion,
    idempotencyKey: row.idempotencyKey,
    isRerun: row.isRerun,
    rerunOfExecutionId: row.rerunOfExecutionId,
    request: row.request,
    title: row.title,
    objective: row.objective,
    status: fromDbExecStatus(row.status),
    source: fromDbProjectSource(row.source),
    maxConcurrency: row.maxConcurrency,
    currentTaskId: row.currentTaskId,
    lastEventSeq: row.lastEventSeq,
    taskCounts: computeTaskCounts(row.tasks),
    pendingApprovalCount,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    pausedAt: row.pausedAt ? row.pausedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toExecutionDetailDTO(
  row: AgentExecution & {
    tasks: AgentExecutionTask[];
    toolCalls: AgentToolCall[];
    verifications: AgentVerification[];
    approvals: AgentExecutionApproval[];
    events: AgentExecutionEvent[];
  }
): AgentExecutionDetailDTO {
  return {
    ...toExecutionSummaryDTO(row),
    maxAutoRecoveryAttempts: row.maxAutoRecoveryAttempts,
    maxTotalAttemptsPerTask: row.maxTotalAttemptsPerTask,
    maxToolCallsPerTask: row.maxToolCallsPerTask,
    maxDurationMs: row.maxDurationMs,
    summary: (row.summary ?? null) as ExecutionFinalReport | null,
    tasks: row.tasks.map(toExecutionTaskDTO),
    toolCalls: row.toolCalls.map(toToolCallDTO),
    verifications: row.verifications.map(toVerificationDTO),
    approvals: row.approvals.map(toApprovalDTO),
    events: row.events.map(toEventDTO),
  };
}
