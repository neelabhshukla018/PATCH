import type {
  ImplementationPlan,
  RiskLevel,
} from "@/lib/agent/types";
import type { ProjectSource } from "@/lib/projects/types";
import type { AdvancedEngineeringPlan } from "@/lib/agent/planning/engineering-plan-types";

export type TaskCategory =
  | "frontend"
  | "backend"
  | "database"
  | "api"
  | "authentication"
  | "testing"
  | "configuration"
  | "refactoring"
  | "documentation"
  | "infrastructure"
  | "investigation";

export type TaskPriority = "critical" | "high" | "medium" | "low";

export type TaskComplexity = "small" | "medium" | "large" | "unknown";

export type TaskStatus =
  | "pending"
  | "ready"
  | "blocked"
  | "approved"
  | "skipped"
  | "completed"
  | "failed";

export type TaskPlanStatus =
  | "draft"
  | "awaiting_review"
  | "approved"
  | "rejected"
  | "cancelled"
  | "superseded";

export type TaskFileStatus =
  | "verified_existing"
  | "potentially_affected"
  | "newly_proposed"
  | "unavailable";

export interface TaskFileReference {
  path: string;
  status: TaskFileStatus;
  reason: string;
}

export interface TaskSourceContext {
  source: ProjectSource;
  sourceStatus: "available" | "partial" | "needs_reconnect" | "disconnected";
  readOnlyNotice: string;
  capabilityNotes: string[];
  requiresReconnect?: boolean;
  engineeringPlan?: AdvancedEngineeringPlan | null;
}

export interface PlannedTaskInput {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  priority: TaskPriority;
  complexity: TaskComplexity;
  status: TaskStatus;
  dependencies: string[];
  fileReferences: TaskFileReference[];
  expectedOutcome: string;
  acceptanceCriteria: string[];
  verification: string;
  riskLevel: RiskLevel;
  executionOrder: number;
  metadata?: Record<string, unknown> | null;
}

export interface AgentTaskDTO {
  id: string;
  planId: string;
  taskKey: string;
  title: string;
  description: string;
  category: TaskCategory;
  priority: TaskPriority;
  complexity: TaskComplexity;
  status: TaskStatus;
  dependencies: string[];
  fileReferences: TaskFileReference[];
  expectedOutcome: string;
  acceptanceCriteria: string[];
  verification: string;
  riskLevel: RiskLevel;
  executionOrder: number;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskPlanRevisionDTO {
  id: string;
  planId: string;
  version: number;
  actorType: "system" | "user";
  actorUserId: string | null;
  action: string;
  summary: string;
  changes: Record<string, unknown> | null;
  createdAt: string;
}

export interface TaskPlanPriorityCounts {
  critical: number;
  high: number;
  medium: number;
  low: number;
}

export interface TaskDependencyGraphResult {
  valid: boolean;
  executionOrder: string[];
  /** Groups of task IDs that can run independently at each topological level. */
  levels: string[][];
  /** Tasks with zero unmet dependencies (excluding skipped/completed). */
  readyTaskIds: string[];
  /** Tasks waiting on one or more unmet non-skipped dependencies. */
  blockedTaskIds: string[];
  /** Tasks with zero dependencies at all. */
  independentTaskIds: string[];
  /** Map of taskId -> list of taskIds that depend on it. */
  dependents: Record<string, string[]>;
  /** Map of taskId -> list of missing dependency IDs. */
  missingDependencies: Record<string, string[]>;
  /** Cycle paths detected if the graph is invalid. */
  cycles: string[][];
  /** Human-readable validation errors. */
  errors: string[];
  /** Longest complexity-weighted dependency chain (Stage 10.2). */
  criticalPath?: string[];
  /** Sum of complexity weights along the critical path (Stage 10.2). */
  criticalPathWeight?: number;
  /** Human-readable explanation per task ID (Stage 10.2). */
  dependencyExplanations?: Record<string, string>;
}

export interface TaskValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  normalizedTasks: PlannedTaskInput[];
  dependencyGraph: TaskDependencyGraphResult;
}

export interface AgentTaskPlanSummaryDTO {
  id: string;
  userId: string;
  projectId: string;
  conversationId: string | null;
  sourceMessageId: string | null;
  parentPlanId: string | null;
  title: string;
  objective: string;
  expectedOutcome: string;
  status: TaskPlanStatus;
  version: number;
  overallComplexity: TaskComplexity;
  taskCount: number;
  priorityCounts: TaskPlanPriorityCounts;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentTaskPlanDetailDTO extends AgentTaskPlanSummaryDTO {
  sourceImplementationPlan: ImplementationPlan | null;
  risks: string[];
  missingInformation: string[];
  validationWarnings: string[];
  sourceContext: TaskSourceContext | null;
  approvedByUserId: string | null;
  tasks: AgentTaskDTO[];
  revisions: TaskPlanRevisionDTO[];
  dependencyGraph: TaskDependencyGraphResult;
  engineeringPlan?: AdvancedEngineeringPlan | null;
}

export const STAGE4_READ_ONLY_NOTICE =
  "Planning & approval only — PATCH Stage 4 has not modified, created, or deleted any files and will not execute approved tasks.";

export class TaskPlanError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = "TASK_PLAN_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "TaskPlanError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
