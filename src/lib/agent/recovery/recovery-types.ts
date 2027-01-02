// Stage 10.6 — Safe Recovery & Rollback types, error codes, DTOs, and UI metadata

export type RecoveryRunStatus =
  | "pending"
  | "planning"
  | "awaiting_approval"
  | "approved"
  | "running"
  | "partially_recovered"
  | "recovered"
  | "conflict"
  | "failed"
  | "cancelled";

export type RecoveryItemStatus =
  | "pending"
  | "planned"
  | "ready"
  | "running"
  | "recovered"
  | "skipped"
  | "conflict"
  | "failed"
  | "uncertain";

export type RecoveryOperationType =
  | "create"
  | "update"
  | "delete"
  | "rename"
  | "create_directory"
  | "rename_directory";

export type RecoveryRiskLevel = "low" | "medium" | "high" | "blocked";

export type RecoveryApprovalLevel =
  | "none"
  | "confirm"
  | "explicit_approval"
  | "blocked";

export type RecoveryTargetType =
  | "change_set"
  | "execution"
  | "verification_run"
  | "file_operation";

export type RecoveryReason =
  | "failed_change_set"
  | "partial_change_set"
  | "failed_verification"
  | "failed_execution"
  | "interrupted_execution"
  | "user_requested"
  | "conflict_recovery"
  | "process_interruption";

export type RecoveryConflictCode =
  | "RECOVERY_CONTENT_CHANGED"
  | "RECOVERY_TARGET_EXISTS"
  | "RECOVERY_ORIGIN_OCCUPIED"
  | "RECOVERY_FILE_DELETED"
  | "RECOVERY_SNAPSHOT_MISSING"
  | "RECOVERY_SNAPSHOT_CORRUPTED"
  | "RECOVERY_FINGERPRINT_MISMATCH"
  | "RECOVERY_PARENT_MISSING"
  | "RECOVERY_PATH_BLOCKED"
  | "RECOVERY_DEPENDENCY_BLOCKED"
  | "RECOVERY_DIRECTORY_NOT_EMPTY"
  | "RECOVERY_CONCURRENT_OPERATION"
  | "RECOVERY_UNSUPPORTED_ADAPTER"
  | "RECOVERY_UNCERTAIN_STATE";

export type RecoveryConflictSeverity = "blocking" | "warning";

export type RecoveryResolutionAction =
  | "skip"
  | "keep_current"
  | "retry_after_ack";

export type RecoveryVerificationOutcomeStatus =
  | "recovery_verified_passed"
  | "recovery_verified_failed"
  | "recovery_partial"
  | "verification_unavailable"
  | "recovery_blocked_by_conflicts"
  | "not_run";

export type ProjectSourceMode = "CREATED" | "LOCAL" | "GITHUB";

export class RecoveryError extends Error {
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
    this.name = "RecoveryError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface RecoveryConflictDTO {
  id: string;
  code: RecoveryConflictCode;
  severity: RecoveryConflictSeverity;
  itemKey: string;
  path: string;
  relatedPath?: string | null;
  relatedItemKey?: string | null;
  expectedFingerprint?: string | null;
  currentFingerprint?: string | null;
  message: string;
  safeNextAction: string;
  evidence?: Record<string, unknown>;
}

export interface RecoveryStepDTO {
  order: number;
  itemKey: string;
  operation: RecoveryOperationType;
  path: string;
  newPath: string | null;
  action: string;
  riskLevel: RecoveryRiskLevel;
  dependsOn: string[];
  hasConflict: boolean;
  snapshotAvailable: boolean;
}

export interface RecoveryExpectedVerificationDTO {
  kind: "rescan_files" | "recalculate_impact" | "verification_run" | "baseline_compare";
  description: string;
  required: boolean;
}

export interface RecoveryLiveFileState {
  exists: boolean;
  kind?: "file" | "dir";
  fingerprint: string | null;
  size?: number | null;
  parentExists?: boolean;
  isEmptyDir?: boolean;
  isSymlink?: boolean;
  symlinkEscapesRoot?: boolean;
}

export interface RecoveryItemPlanInput {
  itemKey: string;
  sourceItemId?: string | null;
  fileOperationId?: string | null;
  operation: RecoveryOperationType;
  path: string;
  newPath?: string | null;
  dependsOn?: string[];
  originalExists: boolean;
  originalFingerprint: string | null;
  expectedCurrentFingerprint: string | null;
  snapshotAvailable: boolean;
  snapshotTruncated?: boolean;
  snapshotContent?: string | null;
  snapshotCorrupted?: boolean;
  executionOrder?: number;
}

export interface RecoveryItemDTO {
  id: string;
  recoveryRunId: string;
  itemKey: string;
  sourceItemId: string | null;
  fileOperationId: string | null;
  operation: RecoveryOperationType;
  status: RecoveryItemStatus;
  path: string;
  newPath: string | null;
  recoveryOrder: number;
  dependsOn: string[];
  originalExists: boolean;
  originalFingerprint: string | null;
  expectedCurrentFp: string | null;
  currentFingerprint: string | null;
  expectedRestoreFp: string | null;
  actualRestoredFp: string | null;
  snapshotAvailable: boolean;
  snapshotTruncated: boolean;
  riskLevel: RecoveryRiskLevel;
  conflicts: RecoveryConflictDTO[];
  resolutionAction: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  resultAction: string | null;
  revertOperationId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
  startedAt: string | null;
  completedAt: string | null;
}

export interface RecoveryPlanDTO {
  recoveryId: string;
  projectId: string;
  source: ProjectSourceMode;
  targetType: RecoveryTargetType;
  targetId: string | null;
  changeSetId: string | null;
  executionId: string | null;
  verificationRunId: string | null;
  reason: RecoveryReason;
  isGlobalAtomic: boolean;
  adapterSupported: boolean;
  adapterNote: string;
  riskLevel: RecoveryRiskLevel;
  approvalLevel: RecoveryApprovalLevel;
  risks: string[];
  conflicts: RecoveryConflictDTO[];
  steps: RecoveryStepDTO[];
  expectedVerification: RecoveryExpectedVerificationDTO[];
  dependencyOrder: string[];
  totalFiles: number;
  recoverableFiles: number;
  conflictedFiles: number;
  blockedFiles: number;
  generatedAt: string;
}

export interface RecoveryVerificationSummaryDTO {
  outcome: RecoveryVerificationOutcomeStatus;
  postVerificationRunId: string | null;
  baselineVerificationRunId: string | null;
  status: string;
  passedChecks: number;
  failedChecks: number;
  totalChecks: number;
  baselineMatched: boolean | null;
  summary: string;
  limitations: string[];
  verifiedAt: string;
}

export interface RecoveryReportDTO {
  recoveryId: string;
  status: RecoveryRunStatus;
  outcome: RecoveryVerificationOutcomeStatus;
  generatedAt: string;
  summary: string;
  isGlobalAtomic: boolean;
  recoveredFiles: Array<{
    itemKey: string;
    operation: RecoveryOperationType;
    path: string;
    newPath: string | null;
    action: string;
    restoredFingerprint: string | null;
  }>;
  unrecoveredFiles: Array<{
    itemKey: string;
    operation: RecoveryOperationType;
    path: string;
    newPath: string | null;
    status: RecoveryItemStatus;
    reason: string;
  }>;
  conflicts: RecoveryConflictDTO[];
  failures: Array<{
    itemKey: string;
    path: string;
    errorCode: string | null;
    errorMessage: string | null;
  }>;
  verification: RecoveryVerificationSummaryDTO | null;
  remainingRisks: string[];
  recommendations: string[];
}

export interface RecoveryCountsDTO {
  total: number;
  recoverable: number;
  conflicted: number;
  recovered: number;
  skipped: number;
  failed: number;
  uncertain: number;
  pending: number;
}

export interface RecoveryEventDTO {
  id: string;
  seq: number;
  type: string;
  itemKey: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface RecoveryRunSummaryDTO {
  id: string;
  projectId: string;
  source: ProjectSourceMode;
  targetType: RecoveryTargetType;
  targetId: string | null;
  changeSetId: string | null;
  executionId: string | null;
  verificationRunId: string | null;
  postVerificationRunId: string | null;
  reason: RecoveryReason;
  title: string;
  summaryText: string;
  status: RecoveryRunStatus;
  riskLevel: RecoveryRiskLevel;
  approvalLevel: RecoveryApprovalLevel;
  isGlobalAtomic: boolean;
  counts: RecoveryCountsDTO;
  conflictCount: number;
  approvedAt: string | null;
  startedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecoveryRunDetailDTO extends RecoveryRunSummaryDTO {
  plan: RecoveryPlanDTO;
  conflicts: RecoveryConflictDTO[];
  risks: string[];
  expectedVerification: RecoveryExpectedVerificationDTO[];
  verificationOutcome: RecoveryVerificationSummaryDTO | null;
  report: RecoveryReportDTO | null;
  decisionId: string | null;
  approvalNote: string | null;
  cancellationReason: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  items: RecoveryItemDTO[];
  events: RecoveryEventDTO[];
}

export const RECOVERY_STATUS_META: Record<
  RecoveryRunStatus,
  { label: string; tone: "neutral" | "info" | "warn" | "success" | "danger" }
> = {
  pending: { label: "Pending", tone: "neutral" },
  planning: { label: "Planning", tone: "info" },
  awaiting_approval: { label: "Awaiting Approval", tone: "warn" },
  approved: { label: "Approved", tone: "info" },
  running: { label: "Running", tone: "info" },
  partially_recovered: { label: "Partially Recovered", tone: "warn" },
  recovered: { label: "Recovered", tone: "success" },
  conflict: { label: "Conflict Detected", tone: "warn" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const RECOVERY_RISK_META: Record<
  RecoveryRiskLevel,
  { label: string; tone: "success" | "info" | "warn" | "danger" }
> = {
  low: { label: "Low Risk", tone: "success" },
  medium: { label: "Medium Risk", tone: "info" },
  high: { label: "High Risk", tone: "warn" },
  blocked: { label: "Blocked", tone: "danger" },
};

export const RECOVERY_CONFLICT_LABELS: Record<RecoveryConflictCode, string> = {
  RECOVERY_CONTENT_CHANGED: "File Modified After Operation",
  RECOVERY_TARGET_EXISTS: "Target Path Already Exists",
  RECOVERY_ORIGIN_OCCUPIED: "Original Path Occupied",
  RECOVERY_FILE_DELETED: "File Deleted After Operation",
  RECOVERY_SNAPSHOT_MISSING: "Snapshot Missing",
  RECOVERY_SNAPSHOT_CORRUPTED: "Snapshot Corrupted",
  RECOVERY_FINGERPRINT_MISMATCH: "Fingerprint Mismatch",
  RECOVERY_PARENT_MISSING: "Parent Directory Missing",
  RECOVERY_PATH_BLOCKED: "Path Blocked by Security Policy",
  RECOVERY_DEPENDENCY_BLOCKED: "Dependency Recovery Blocked",
  RECOVERY_DIRECTORY_NOT_EMPTY: "Directory Not Empty",
  RECOVERY_CONCURRENT_OPERATION: "Concurrent Recovery Operation",
  RECOVERY_UNSUPPORTED_ADAPTER: "Unsupported Project Mode",
  RECOVERY_UNCERTAIN_STATE: "Uncertain File State",
};
