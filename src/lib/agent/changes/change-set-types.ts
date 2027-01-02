import type { ProjectSource } from "@/lib/projects/types";
import type { DiffStatsDTO } from "@/lib/agent/tools/types/file-operation-types";

export const MAX_CHANGE_SET_ITEMS = 100;
export const MAX_CHANGE_SET_TITLE_LENGTH = 180;
export const MAX_CHANGE_SET_DESCRIPTION_LENGTH = 2000;

export type ChangeSetStatus =
  | "draft"
  | "ready"
  | "awaiting_approval"
  | "approved"
  | "applying"
  | "applied"
  | "partially_applied"
  | "conflict"
  | "failed"
  | "rejected"
  | "cancelled"
  | "rolled_back";

export type ChangeSetOperation = "create" | "modify" | "delete" | "rename";

export type ChangeSetItemStatus =
  | "pending"
  | "validated"
  | "ready"
  | "applied"
  | "skipped"
  | "conflict"
  | "failed"
  | "rolled_back";

export type ChangeSetConflictType =
  | "concurrent_modification"
  | "stale_version"
  | "destination_collision"
  | "duplicate_operation"
  | "missing_source"
  | "already_exists"
  | "dependency_conflict"
  | "path_conflict"
  | "security_blocked";

export type ChangeSetConflictSeverity = "blocking" | "warning";

export interface ChangeSetConflict {
  id: string;
  type: ChangeSetConflictType;
  severity: ChangeSetConflictSeverity;
  itemKey: string;
  path: string;
  relatedPath?: string;
  relatedItemKey?: string;
  message: string;
  expectedHash?: string | null;
  actualHash?: string | null;
  resolutionHint?: string;
}

export interface ChangeSetImpactSummary {
  riskLevel: "low" | "medium" | "high" | "critical";
  riskExplanation: string;
  targetFiles: string[];
  directImporters: string[];
  transitiveDependentCount: number;
  affectedApiRoutes: string[];
  affectedDatabaseSchemas: string[];
  affectedTests: string[];
  potentialBreakingChanges: string[];
  verificationStrategy: string[];
  scanFreshness?: string;
  analyzedAt: string;
}

export interface ChangeSetItemDTO {
  id: string;
  changeSetId: string;
  itemKey: string;
  operation: ChangeSetOperation;
  status: ChangeSetItemStatus;
  path: string;
  newPath: string | null;
  summary: string;
  taskKey: string | null;
  dependsOn: string[];
  executionOrder: number;
  originalExists: boolean;
  originalHash: string | null;
  originalSize: number | null;
  proposedHash: string | null;
  proposedSize: number | null;
  appliedHash: string | null;
  /** Content is only returned when needed/allowed (never persisted for LOCAL). */
  originalContent: string | null;
  proposedContent: string | null;
  snapshotTruncated: boolean;
  diffStats: DiffStatsDTO | null;
  conflictDetails: ChangeSetConflict[] | null;
  fileOperationId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  appliedAt: string | null;
  rolledBackAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChangeSetRevisionDTO {
  id: string;
  changeSetId: string;
  version: number;
  actorType: "system" | "user";
  actorUserId: string | null;
  action: string;
  summary: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ChangeSetItemCounts {
  total: number;
  create: number;
  modify: number;
  delete: number;
  rename: number;
  pending: number;
  ready: number;
  applied: number;
  skipped: number;
  conflict: number;
  failed: number;
  rolledBack: number;
}

export interface ChangeSetSummaryDTO {
  id: string;
  userId: string;
  projectId: string;
  planId: string | null;
  planTitle?: string | null;
  planVersion?: number | null;
  conversationId: string | null;
  executionId: string | null;
  source: ProjectSource;
  title: string;
  description: string;
  status: ChangeSetStatus;
  version: number;
  idempotencyKey: string | null;
  baseSnapshotHash: string | null;
  impactSummary: ChangeSetImpactSummary | null;
  conflictCount: number;
  blockingConflictCount: number;
  itemCounts: ChangeSetItemCounts;
  approvedAt: string | null;
  approvedByUserId: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  appliedAt: string | null;
  rolledBackAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChangeSetDetailDTO extends ChangeSetSummaryDTO {
  conflicts: ChangeSetConflict[];
  items: ChangeSetItemDTO[];
  revisions: ChangeSetRevisionDTO[];
}

export type ChangeSetErrorCode =
  | "CHANGE_SET_NOT_FOUND"
  | "INVALID_TRANSITION"
  | "APPROVAL_REQUIRED"
  | "CONFLICT_DETECTED"
  | "WRITE_NOT_SUPPORTED"
  | "INVALID_PLAN_CONTEXT"
  | "INVALID_PAYLOAD"
  | "VERSION_CONFLICT"
  | "PERMISSION_DENIED"
  | "SENSITIVE_FILE_BLOCKED"
  | "ROLLBACK_UNAVAILABLE"
  | "INTERNAL_ERROR";

export class ChangeSetError extends Error {
  readonly code: ChangeSetErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ChangeSetErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ChangeSetError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface ChangeSetItemInput {
  itemKey?: string;
  operation: ChangeSetOperation;
  path: string;
  newPath?: string | null;
  summary?: string;
  taskKey?: string | null;
  dependsOn?: string[];
  originalExists?: boolean;
  originalHash?: string | null;
  originalSize?: number | null;
  originalContent?: string | null;
  proposedContent?: string | null;
  expectedHash?: string | null;
}

export interface LiveFileState {
  exists: boolean;
  hash: string | null;
  size?: number | null;
  content?: string | null;
}

export const CHANGE_SET_STATUS_META: Record<
  ChangeSetStatus,
  { label: string; className: string }
> = {
  draft: { label: "Draft", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  ready: { label: "Ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  awaiting_approval: {
    label: "Awaiting approval",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  approved: { label: "Approved", className: "bg-[#edf5e4] text-[#3f6b18]" },
  applying: { label: "Applying", className: "bg-[#eef3ff] text-[#294c9e]" },
  applied: { label: "Applied", className: "bg-[#edf5e4] text-[#3f6b18]" },
  partially_applied: {
    label: "Partially applied",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  conflict: { label: "Conflict", className: "bg-[#fbeceb] text-[#8f2d27]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  rejected: { label: "Rejected", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  cancelled: {
    label: "Cancelled",
    className: "bg-[#f3f2ed] text-[#8b8980] line-through",
  },
  rolled_back: {
    label: "Rolled back",
    className: "bg-[#eef3ff] text-[#294c9e]",
  },
};
