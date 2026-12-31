import type { AgentExecutionDetailDTO } from "@/lib/agent/engine/execution-types";

export type CheckpointKind =
  | "analysis_completed"
  | "plan_approved"
  | "task_started"
  | "files_inspected"
  | "changes_applied"
  | "verification_completed"
  | "recovery_initiated"
  | "execution_interrupted";

export interface RecoveryBrief {
  executionId: string;
  status: string;
  stoppedReason: string;
  completedTasks: string[];
  remainingTasks: string[];
  failedTasks: string[];
  modifiedFiles: string[];
  rollbackAvailable: boolean;
  lastCheckpoint: {
    kind: string;
    seq: number;
    createdAt: string;
  } | null;
  recommendedNextAction: string;
}

/**
 * Builds a transparent recovery brief from persisted execution state so users
 * always understand why an execution stopped, what finished, and what is safe next.
 */
export function buildRecoveryBrief(
  execution: AgentExecutionDetailDTO,
  options?: { rollbackAvailable?: boolean }
): RecoveryBrief {
  const completedTasks = execution.tasks
    .filter((t) => t.status === "completed")
    .map((t) => `${t.taskKey}: ${t.title}`);
  const failedTasks = execution.tasks
    .filter((t) => t.status === "failed")
    .map((t) => `${t.taskKey}: ${t.title}`);
  const remainingTasks = execution.tasks
    .filter(
      (t) =>
        t.status === "pending" ||
        t.status === "ready" ||
        t.status === "blocked" ||
        t.status === "awaiting_approval" ||
        t.status === "running"
    )
    .map((t) => `${t.taskKey}: ${t.title}`);

  const modifiedFiles = new Set<string>();
  for (const tc of execution.toolCalls) {
    if (
      tc.status === "completed" &&
      (tc.toolName === "create_file" ||
        tc.toolName === "edit_file" ||
        tc.toolName === "delete_file" ||
        tc.toolName === "rename_file")
    ) {
      const p = typeof tc.input.path === "string" ? tc.input.path : null;
      if (p) modifiedFiles.add(p);
    }
  }

  const lastEvent =
    execution.events.length > 0
      ? execution.events[execution.events.length - 1]
      : null;

  let stoppedReason = execution.errorMessage || "Execution is not currently active.";
  let recommendedNextAction = "Review the execution history.";

  if (execution.status === "awaiting_approval") {
    stoppedReason = `Waiting for approval (${execution.pendingApprovalCount} pending request(s)).`;
    recommendedNextAction = "Approve or reject the pending action to continue.";
  } else if (execution.status === "paused") {
    stoppedReason = "Execution was paused by the user.";
    recommendedNextAction = "Resume from the next incomplete task or cancel.";
  } else if (execution.status === "failed") {
    stoppedReason =
      execution.errorMessage ||
      (failedTasks.length > 0
        ? `Task failed: ${failedTasks[0]}`
        : "Execution encountered a failure.");
    recommendedNextAction =
      "Inspect the root-cause diagnosis, retry the failed task, or roll back modified files.";
  } else if (execution.status === "cancelled") {
    stoppedReason = "Execution was cancelled by the user.";
    recommendedNextAction = "Review modified files or start a new run if needed.";
  } else if (execution.status === "completed") {
    stoppedReason = "Execution finished all tasks.";
    recommendedNextAction = "Inspect the final report and verification results.";
  } else if (execution.status === "partially_completed") {
    stoppedReason = "Some tasks completed while others failed or were blocked.";
    recommendedNextAction = "Review remaining issues and retry failed tasks if safe.";
  }

  return {
    executionId: execution.id,
    status: execution.status,
    stoppedReason,
    completedTasks,
    remainingTasks,
    failedTasks,
    modifiedFiles: Array.from(modifiedFiles).sort(),
    rollbackAvailable: Boolean(options?.rollbackAvailable),
    lastCheckpoint: lastEvent
      ? {
          kind: lastEvent.type,
          seq: lastEvent.seq,
          createdAt: lastEvent.createdAt,
        }
      : null,
    recommendedNextAction,
  };
}
