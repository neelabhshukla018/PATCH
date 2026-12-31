import type {
  AgentExecutionStatus,
  AgentExecutionTaskStatus,
  AgentVerificationStatus,
  ExecutionEventDTO,
} from "@/lib/agent/engine/execution-types";
import type { TaskPlanStatus } from "@/lib/agent/planning/task-types";

export interface StatusPresentation {
  label: string;
  description: string;
  className: string;
  iconKind:
    | "waiting"
    | "working"
    | "approval"
    | "success"
    | "partial"
    | "error"
    | "paused"
    | "cancelled";
}

export const EXECUTION_STATUS_META: Record<
  AgentExecutionStatus,
  StatusPresentation
> = {
  pending: {
    label: "Waiting to start",
    description: "Ready in queue and waiting to begin.",
    className: "bg-[#f3f2ed] text-[#4a4942] border border-[#e5e2d9]",
    iconKind: "waiting",
  },
  planning: {
    label: "Understanding your request",
    description: "Analyzing your project and preparing tasks.",
    className: "bg-[#eef3ff] text-[#22418a] border border-[#d6e2ff]",
    iconKind: "working",
  },
  awaiting_approval: {
    label: "Waiting for your approval",
    description: "Review the proposed action before PATCH continues.",
    className: "bg-[#fcf2dc] text-[#7a5200] border border-[#ebd7a7]",
    iconKind: "approval",
  },
  approved: {
    label: "Approved",
    description: "Approved and ready to run.",
    className: "bg-[#edf5e4] text-[#355c13] border border-[#cfe3b8]",
    iconKind: "success",
  },
  running: {
    label: "Making changes",
    description: "PATCH is actively working through your tasks.",
    className: "bg-[#eef3ff] text-[#22418a] border border-[#d6e2ff]",
    iconKind: "working",
  },
  paused: {
    label: "Paused",
    description: "Execution is paused. Resume when you are ready.",
    className: "bg-[#fcf2dc] text-[#7a5200] border border-[#ebd7a7]",
    iconKind: "paused",
  },
  recovering: {
    label: "Fixing an issue",
    description: "PATCH detected an issue and is attempting recovery.",
    className: "bg-[#fcf2dc] text-[#7a5200] border border-[#ebd7a7]",
    iconKind: "working",
  },
  completed: {
    label: "Successfully completed",
    description: "All tasks finished. Review the report and verification results below.",
    className: "bg-[#edf5e4] text-[#355c13] border border-[#cfe3b8]",
    iconKind: "success",
  },
  partially_completed: {
    label: "Partially completed",
    description: "Some tasks succeeded, while others need your attention.",
    className: "bg-[#fcf2dc] text-[#7a5200] border border-[#ebd7a7]",
    iconKind: "partial",
  },
  failed: {
    label: "Something went wrong",
    description: "Execution stopped due to an error. You can review details and retry.",
    className: "bg-[#fbeceb] text-[#84251f] border border-[#f2d0ce]",
    iconKind: "error",
  },
  cancelled: {
    label: "Cancelled",
    description: "This execution was cancelled.",
    className: "bg-[#f3f2ed] text-[#5c5b55] border border-[#e5e2d9]",
    iconKind: "cancelled",
  },
};

export const TASK_STATUS_META: Record<
  AgentExecutionTaskStatus,
  { label: string; className: string; iconKind: StatusPresentation["iconKind"] }
> = {
  pending: {
    label: "Waiting",
    className: "bg-[#f3f2ed] text-[#4a4942]",
    iconKind: "waiting",
  },
  ready: {
    label: "Waiting",
    className: "bg-[#eef3ff] text-[#22418a]",
    iconKind: "waiting",
  },
  running: {
    label: "In progress",
    className: "bg-[#eef3ff] text-[#22418a]",
    iconKind: "working",
  },
  completed: {
    label: "Completed",
    className: "bg-[#edf5e4] text-[#355c13]",
    iconKind: "success",
  },
  failed: {
    label: "Failed",
    className: "bg-[#fbeceb] text-[#84251f]",
    iconKind: "error",
  },
  skipped: {
    label: "Skipped",
    className: "bg-[#f3f2ed] text-[#6d6b63] line-through",
    iconKind: "cancelled",
  },
  blocked: {
    label: "Waiting for another task",
    className: "bg-[#fcf2dc] text-[#7a5200]",
    iconKind: "waiting",
  },
  awaiting_approval: {
    label: "Waiting for your approval",
    className: "bg-[#fcf2dc] text-[#7a5200]",
    iconKind: "approval",
  },
};

export const PLAN_STATUS_HUMAN_META: Record<
  TaskPlanStatus,
  { label: string; description: string; className: string }
> = {
  draft: {
    label: "Draft",
    description: "Still being prepared before review.",
    className: "bg-[#f3f2ed] text-[#4a4942]",
  },
  awaiting_review: {
    label: "Waiting for your approval",
    description: "Review the proposed changes, then click Approve & Run to start.",
    className: "bg-[#fcf2dc] text-[#7a5200]",
  },
  approved: {
    label: "Approved",
    description: "Ready to execute using PATCH's execution engine.",
    className: "bg-[#edf5e4] text-[#355c13]",
  },
  rejected: {
    label: "Rejected",
    description: "This plan was declined and will not run.",
    className: "bg-[#fbeceb] text-[#84251f]",
  },
  cancelled: {
    label: "Cancelled",
    description: "This plan was cancelled.",
    className: "bg-[#f3f2ed] text-[#6d6b63]",
  },
  superseded: {
    label: "Replaced",
    description: "A newer version of this plan is available.",
    className: "bg-[#f3f2ed] text-[#6d6b63]",
  },
};

export const VERIFICATION_STATUS_META: Record<
  AgentVerificationStatus,
  { label: string; className: string }
> = {
  pending: { label: "Waiting", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  running: { label: "Checking…", className: "bg-[#eef3ff] text-[#22418a]" },
  passed: { label: "Passed", className: "bg-[#edf5e4] text-[#355c13]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#84251f]" },
  not_available: {
    label: "Not available",
    className: "bg-[#f3f2ed] text-[#5c5b55]",
  },
  skipped: { label: "Skipped", className: "bg-[#f3f2ed] text-[#6d6b63]" },
};

export const RISK_EXPLANATIONS: Record<
  "critical" | "high" | "medium" | "low",
  { label: string; explanation: string; className: string }
> = {
  critical: {
    label: "Critical risk",
    explanation: "Major change affecting core behavior, security, or data. Review carefully.",
    className: "bg-[#fbeceb] text-[#84251f]",
  },
  high: {
    label: "High risk",
    explanation: "Modifies important project logic or multiple interconnected files.",
    className: "bg-[#fbeceb] text-[#84251f]",
  },
  medium: {
    label: "Medium risk",
    explanation: "Standard code change that will be verified after editing.",
    className: "bg-[#fcf2dc] text-[#7a5200]",
  },
  low: {
    label: "Low risk",
    explanation: "Small, focused update with minimal impact on existing behavior.",
    className: "bg-[#edf5e4] text-[#355c13]",
  },
};

export function getExecutionStatusMeta(
  status: AgentExecutionStatus
): StatusPresentation {
  return EXECUTION_STATUS_META[status] ?? EXECUTION_STATUS_META.pending;
}

export function getTaskStatusMeta(status: AgentExecutionTaskStatus) {
  return TASK_STATUS_META[status] ?? TASK_STATUS_META.pending;
}

/**
 * User-friendly labels for internal tool and event identifiers.
 * Never expose raw internal identifiers in normal activity messages.
 */
export const HUMAN_TOOL_LABELS: Record<string, string> = {
  read_file: "Reading file",
  edit_file: "Editing file",
  write_file: "Creating file",
  create_file: "Creating file",
  delete_file: "Deleting file",
  rename_file: "Renaming file",
  create_directory: "Creating folder",
  search_files: "Searching files",
  read_directory: "Inspecting folder",
  list_files: "Listing files",
  inspect_architecture: "Analyzing architecture",
  read_package_manifest: "Reading project manifest",
  generate_diff: "Preparing diff",
  inspect_history: "Reviewing change history",
  revert_change: "Reverting change",
  run_command: "Running command",
  run_verification: "Verifying project",
  verify_project: "Verifying project",
  "approval.required": "Approval required",
  "approval.resolved": "Approval updated",
};

export function getHumanToolLabel(identifier: string | null | undefined): string {
  if (!identifier) return "Running step";
  const mapped = HUMAN_TOOL_LABELS[identifier];
  if (mapped) return mapped;
  return identifier
    .replace(/[._]/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

/**
 * Formats an execution selector dropdown label so users can clearly
 * distinguish previous runs of the same plan.
 */
export function formatExecutionHistoryLabel(execution: {
  id: string;
  status: AgentExecutionStatus;
  createdAt: string;
  title?: string;
  isRerun?: boolean;
}): string {
  const statusLabel = getExecutionStatusMeta(execution.status).label;
  const shortId = execution.id.slice(0, 8);
  let dateLabel = "";
  try {
    const dt = new Date(execution.createdAt);
    if (!Number.isNaN(dt.getTime())) {
      dateLabel = new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(dt);
    }
  } catch {
    dateLabel = "";
  }
  const titlePart = execution.title?.trim()
    ? ` · ${execution.title.trim()}${execution.isRerun ? " (Run Again)" : ""}`
    : execution.isRerun
      ? " (Run Again)"
      : "";
  return [statusLabel, dateLabel, `#${shortId}`].filter(Boolean).join(" · ") + titlePart;
}

/**
 * Aggregates task counts into clear user-facing progress counters whose sum
 * always equals the total task count.
 */
export function computeProgressDisplayCounts(taskCounts: {
  total: number;
  pending: number;
  ready: number;
  running: number;
  completed: number;
  failed: number;
  skipped: number;
  blocked: number;
  awaitingApproval: number;
}) {
  const completed = taskCounts.completed;
  const running = taskCounts.running;
  const awaitingApproval = taskCounts.awaitingApproval;
  const waiting =
    taskCounts.pending +
    taskCounts.ready +
    taskCounts.blocked;
  const failed = taskCounts.failed;
  const skipped = taskCounts.skipped;
  const accounted = completed + running + awaitingApproval + waiting + failed + skipped;
  const total = Math.max(taskCounts.total, accounted);

  return {
    total,
    completed,
    running,
    awaitingApproval,
    waiting,
    failed,
    skipped,
    done: completed + skipped,
    progressPct: total > 0 ? Math.round(((completed + skipped) / total) * 100) : 0,
  };
}

/**
 * Formats an actual persisted execution event into human-readable activity text.
 * Never fabricates progress beyond what the event payload contains and never
 * exposes raw internal tool identifiers.
 */
export function formatActivityMessage(evt: ExecutionEventDTO): string {
  const p = evt.payload ?? {};
  const affectedFiles = Array.isArray(p.affectedFiles)
    ? p.affectedFiles.filter((f): f is string => typeof f === "string")
    : [];
  const primaryFile = affectedFiles[0] ?? null;

  switch (evt.type) {
    case "execution.created":
      return `Prepared execution with ${String(p.taskCount ?? 0)} task${Number(p.taskCount) === 1 ? "" : "s"}`;
    case "execution.planning":
      return "Understanding your request";
    case "execution.awaiting_approval":
      return "Waiting for your approval before continuing";
    case "execution.approved":
      return "Plan approved and ready to run";
    case "execution.started":
      return "Starting execution";
    case "execution.paused":
      return "Execution paused";
    case "execution.resumed":
      return "Resuming execution";
    case "execution.cancelled":
      return "Execution cancelled";
    case "execution.completed":
      return "Successfully completed all tasks";
    case "execution.partially_completed":
      return "Finished with some tasks needing attention";
    case "execution.failed":
      return `Something went wrong${p.error ? `: ${String(p.error)}` : ""}`;
    case "task.started":
      return `Working on ${String(p.title ?? p.taskKey ?? "task")}`;
    case "task.progress": {
      const toolName = typeof p.toolName === "string" ? p.toolName : "";
      return toolName ? getHumanToolLabel(toolName) : "Making progress";
    }
    case "task.completed":
      return `Finished ${String(p.title ?? p.taskKey ?? "task")}`;
    case "task.failed":
      return `Failed ${String(p.title ?? p.taskKey ?? "task")}${p.errorMessage ? `: ${String(p.errorMessage)}` : ""}`;
    case "task.skipped":
      return `Skipped ${String(p.title ?? p.taskKey ?? "task")}`;
    case "tool.started": {
      const toolName = typeof p.toolName === "string" ? p.toolName : "";
      if (toolName === "read_file" && primaryFile) return `Reading ${primaryFile}`;
      if (toolName === "edit_file" && primaryFile) return `Editing ${primaryFile}`;
      if ((toolName === "create_file" || toolName === "write_file") && primaryFile)
        return `Creating ${primaryFile}`;
      if (toolName === "delete_file" && primaryFile) return `Deleting ${primaryFile}`;
      if (toolName === "rename_file" && affectedFiles.length >= 2)
        return `Renaming ${affectedFiles[0]} to ${affectedFiles[1]}`;
      if (toolName === "run_command") return "Running command";
      if (toolName === "run_verification" || toolName === "verify_project")
        return "Verifying project";
      return primaryFile ? `Inspecting ${primaryFile}` : getHumanToolLabel(toolName);
    }
    case "tool.completed": {
      const toolName = typeof p.toolName === "string" ? p.toolName : "";
      if (toolName === "edit_file") return "Saved file updates";
      if (toolName === "create_file" || toolName === "write_file") return "Created file";
      if (toolName === "read_file") return "Finished reading file";
      if (toolName === "run_command") return "Command completed";
      if (toolName === "run_verification" || toolName === "verify_project")
        return "Verification finished";
      return `Finished ${getHumanToolLabel(toolName).toLowerCase()}`;
    }
    case "tool.failed":
      return `Step failed${p.error ? `: ${String(p.error)}` : ""}`;
    case "verification.started":
      return `Verifying project (${String(p.command ?? "check")})`;
    case "verification.completed": {
      const status = String(p.status ?? "");
      if (status === "passed") return `Verification passed (${String(p.command ?? "check")})`;
      if (status === "failed") return `Verification failed (${String(p.command ?? "check")})`;
      if (status === "not_available") return "No automated checks configured for this project";
      return `Verification ${status.replace(/_/g, " ")}`;
    }
    case "recovery.started":
      return `Fixing an issue (attempt ${String(p.recoveryAttempt ?? 1)})`;
    case "recovery.completed":
      return "Recovered and continuing";
    case "approval.required": {
      const rawTool = typeof p.toolName === "string" ? p.toolName : "";
      const cmd = typeof p.command === "string" && p.command.trim() ? p.command.trim() : null;
      const label = cmd
        ? `Running command (${cmd})`
        : rawTool
          ? getHumanToolLabel(rawTool)
          : "Requested action";
      return `Approval required: ${label}`;
    }
    case "approval.resolved":
      return p.decision === "approved"
        ? "Approval granted"
        : p.decision === "skipped"
          ? "Approval skipped"
          : "Approval declined";
    default:
      return evt.type.replace(/[._]/g, " ");
  }
}

export type WorkflowEmptyStateKind =
  | "no_plan"
  | "awaiting_approval"
  | "approved_ready"
  | "has_execution";

export interface WorkflowEmptyStateInput {
  plans: Array<{ id: string; status: TaskPlanStatus; title?: string }>;
  executions: Array<{ id: string; planId?: string | null; status: AgentExecutionStatus }>;
}

/**
 * Determines the context-aware empty state for the Run dashboard based on
 * persisted plans and executions in the database.
 */
export function resolveWorkflowEmptyState(
  input: WorkflowEmptyStateInput
): {
  kind: WorkflowEmptyStateKind;
  planId: string | null;
  executionId: string | null;
  title: string;
  description: string;
  actionLabel: string | null;
} {
  if (input.executions.length > 0) {
    return {
      kind: "has_execution",
      planId: input.executions[0]?.planId ?? null,
      executionId: input.executions[0]?.id ?? null,
      title: "",
      description: "",
      actionLabel: null,
    };
  }

  const approvedPlan = input.plans.find((p) => p.status === "approved");
  if (approvedPlan) {
    return {
      kind: "approved_ready",
      planId: approvedPlan.id,
      executionId: null,
      title: "Your plan is approved and ready to execute.",
      description: approvedPlan.title
        ? `Ready to start "${approvedPlan.title}".`
        : "Click Start Execution to begin making the approved changes.",
      actionLabel: "Start Execution",
    };
  }

  const awaitingPlan = input.plans.find((p) => p.status === "awaiting_review");
  if (awaitingPlan) {
    return {
      kind: "awaiting_approval",
      planId: awaitingPlan.id,
      executionId: null,
      title: "Your plan is ready.",
      description: "Review the proposed changes before execution.",
      actionLabel: "Review Plan",
    };
  }

  return {
    kind: "no_plan",
    planId: null,
    executionId: null,
    title: "Start by describing what you want PATCH to build or change.",
    description: "Ask PATCH Agent in Chat to analyze your project and draft a plan.",
    actionLabel: "Describe a Task",
  };
}
