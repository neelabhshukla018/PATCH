import {
  AgentEngineError,
  type AgentExecutionStatus,
  type AgentExecutionTaskStatus,
} from "@/lib/agent/engine/execution-types";

export const EXECUTION_STATE_TRANSITIONS: Record<
  AgentExecutionStatus,
  readonly AgentExecutionStatus[]
> = {
  pending: ["planning", "awaiting_approval", "approved", "cancelled", "failed"],
  planning: ["awaiting_approval", "failed", "cancelled"],
  awaiting_approval: ["approved", "cancelled", "failed"],
  approved: ["running", "paused", "cancelled", "failed"],
  running: [
    "paused",
    "recovering",
    "awaiting_approval",
    "completed",
    "partially_completed",
    "failed",
    "cancelled",
  ],
  paused: ["running", "cancelled", "failed"],
  recovering: [
    "running",
    "paused",
    "awaiting_approval",
    "completed",
    "partially_completed",
    "failed",
    "cancelled",
  ],
  completed: [],
  partially_completed: ["running", "cancelled"],
  failed: ["running", "cancelled"],
  cancelled: [],
};

export const TASK_STATE_TRANSITIONS: Record<
  AgentExecutionTaskStatus,
  readonly AgentExecutionTaskStatus[]
> = {
  pending: ["ready", "blocked", "skipped", "awaiting_approval"],
  ready: ["running", "blocked", "skipped", "awaiting_approval", "failed"],
  blocked: ["ready", "skipped", "failed"],
  awaiting_approval: ["ready", "running", "skipped", "failed", "blocked"],
  running: ["completed", "failed", "awaiting_approval", "ready", "skipped"],
  completed: [],
  failed: ["ready", "running", "skipped"],
  skipped: [],
};

export const TERMINAL_EXECUTION_STATES: ReadonlySet<AgentExecutionStatus> =
  new Set(["completed", "partially_completed", "failed", "cancelled"]);

export function canTransitionExecutionState(
  from: AgentExecutionStatus,
  to: AgentExecutionStatus
): boolean {
  if (from === to) return true;
  return EXECUTION_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertExecutionStateTransition(
  from: AgentExecutionStatus,
  to: AgentExecutionStatus
): void {
  if (!canTransitionExecutionState(from, to)) {
    throw new AgentEngineError(
      "INVALID_STATE_TRANSITION",
      `Invalid execution state transition from "${from}" to "${to}".`,
      409,
      { from, to }
    );
  }
}

export function canTransitionTaskState(
  from: AgentExecutionTaskStatus,
  to: AgentExecutionTaskStatus
): boolean {
  if (from === to) return true;
  return TASK_STATE_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTaskStateTransition(
  from: AgentExecutionTaskStatus,
  to: AgentExecutionTaskStatus
): void {
  if (!canTransitionTaskState(from, to)) {
    throw new AgentEngineError(
      "INVALID_TASK_STATE_TRANSITION",
      `Invalid task state transition from "${from}" to "${to}".`,
      409,
      { from, to }
    );
  }
}

export function isTerminalExecutionStatus(
  status: AgentExecutionStatus
): boolean {
  return TERMINAL_EXECUTION_STATES.has(status);
}

/**
 * Computes the honest final execution status from its task states.
 * Never treats cancelled as completed.
 */
export function deriveExecutionOutcome(
  statuses: AgentExecutionTaskStatus[],
  wasCancelled: boolean
): AgentExecutionStatus {
  if (wasCancelled) return "cancelled";
  if (statuses.length === 0) return "failed";

  const hasCompleted = statuses.some((s) => s === "completed");
  const hasFailed = statuses.some((s) => s === "failed");
  const hasBlocked = statuses.some((s) => s === "blocked");
  const allResolved = statuses.every(
    (s) => s === "completed" || s === "skipped"
  );

  if (allResolved && hasCompleted) return "completed";
  if (allResolved && !hasCompleted) return "partially_completed";
  if (hasCompleted && (hasFailed || hasBlocked)) return "partially_completed";
  return "failed";
}
