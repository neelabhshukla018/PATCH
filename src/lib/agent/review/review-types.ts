export type EngineeringReadinessStatus =
  | "READY"
  | "READY_WITH_LIMITATIONS"
  | "NEEDS_ATTENTION"
  | "BLOCKED"
  | "INCOMPLETE";

export type EngineeringOperationType =
  | "change_set"
  | "execution"
  | "plan"
  | "recovery"
  | "project";

export type EngineeringEvidenceType =
  | "user_request"
  | "engineering_plan"
  | "user_decision"
  | "file_mutation"
  | "change_set_revision"
  | "code_review"
  | "approval_or_rejection"
  | "verification_check"
  | "verification_report"
  | "recovery_operation"
  | "recovery_event"
  | "recovery_verification"
  | "project_scan"
  | "security_finding";

export type EvidenceQuality = "authoritative" | "derived" | "partial" | "unavailable";

export interface EngineeringEvidenceItem {
  id: string;
  type: EngineeringEvidenceType;
  sourceRecordId: string;
  sourceSystem: string;
  timestamp: string | null;
  status: string;
  filePaths: string[];
  modules: string[];
  quality: EvidenceQuality;
  summary: string;
  sourceReference: {
    model: string;
    recordId: string;
    projectId: string;
    parentId?: string | null;
  };
  metadata?: Record<string, unknown>;
}

export interface EngineeringChangeEntry {
  path: string;
  newPath: string | null;
  operation: "create" | "modify" | "delete" | "rename" | "create_directory" | "rename_directory";
  origin: "change_set" | "file_operation" | "both" | "unknown";
  originId: string | null;
  operationId?: string | null;
  changeSetId: string | null;
  executionId: string | null;
  status: string;
  additions: number | null;
  deletions: number | null;
  statsReliable: boolean;
  sensitive: boolean;
  module: string;
  evidenceIds: string[];
  lifecycle?: "created" | "modified" | "created_then_modified" | "deleted" | "renamed" | "directory_changed";
  hashReconciliation?: "verified" | "mismatch" | "unavailable";
  provenanceDetail?: string;
}

export interface EngineeringChangeSummary {
  filesCreated: string[];
  filesModified: string[];
  filesDeleted: string[];
  filesRenamed: Array<{ from: string; to: string }>;
  directoriesChanged: string[];
  totalFilesChanged: number;
  totalOperations?: number;
  totalAdditions: number | null;
  totalDeletions: number | null;
  diffStatsComplete: boolean;
  affectedModules: string[];
  dependencyRelationships: Array<{ from: string; to: string; kind: string }>;
  architecturalImpact: string[];
  riskClassification: "low" | "medium" | "high" | "critical";
  sensitivePaths: string[];
  unresolvedImpactWarnings: string[];
  unknownOriginPaths: string[];
  createdThenModifiedPaths?: string[];
  hashMismatches?: Array<{
    path: string;
    expectedFingerprint: string | null;
    actualFingerprint: string | null;
    reason: string;
  }>;
  duplicateHistoryEntriesDeduped: number;
  entries: EngineeringChangeEntry[];
}

export interface ReviewCommentSummary {
  total: number;
  unresolved: number;
  resolved: number;
  outdated: number;
  blockingUnresolved: number;
}

export interface ReviewDecisionEntry {
  id: string;
  kind: "change_set_review" | "execution_approval" | "agent_decision" | "plan_approval";
  title: string;
  status: string;
  actorUserId: string | null;
  timestamp: string | null;
  note: string | null;
  isStale: boolean;
  evidenceId: string;
  scopeStatus?: "active" | "historical" | "superseded" | "unassociated";
  supersededById?: string | null;
  relatedPlanId?: string | null;
  relatedExecutionId?: string | null;
  relatedChangeSetId?: string | null;
}

export interface EngineeringReviewAudit {
  status: "approved" | "changes_requested" | "rejected" | "pending" | "missing";
  requiredApprovalPresent: boolean;
  reviewerDecisions: ReviewDecisionEntry[];
  historicalDecisions?: ReviewDecisionEntry[];
  supersededDecisions?: ReviewDecisionEntry[];
  unassociatedDecisions?: ReviewDecisionEntry[];
  activeRejectionSources?: string[];
  comments: ReviewCommentSummary;
  approvalTimestamps: string[];
  rejectionReasons: string[];
  skippedDecisions: ReviewDecisionEntry[];
  pendingApprovals: ReviewDecisionEntry[];
  missingRequiredDecisions: string[];
  notes: string[];
}

export type VerificationAuditOutcome =
  | "all_required_passed"
  | "optional_failed"
  | "required_failed"
  | "required_not_executed"
  | "unavailable"
  | "missing";

export interface VerificationCheckSummary {
  checkKey: string;
  runId: string;
  name: string;
  category: string;
  command: string;
  required: boolean;
  status: string;
  durationMs: number | null;
  exitCode: number | null;
  classification: string | null;
  reason: string | null;
  evidenceId: string;
}

export interface EngineeringVerificationAudit {
  outcome: VerificationAuditOutcome;
  runsCount: number;
  latestRunId: string | null;
  selectedChecks: number;
  executedChecks: number;
  passedChecks: number;
  failedChecks: number;
  skippedChecks: number;
  timedOutChecks: number;
  cancelledChecks: number;
  unavailableChecks: number;
  requiredChecksTotal: number;
  requiredChecksPassed: number;
  requiredChecksFailed: number;
  requiredChecksNotExecuted: number;
  newFailures: VerificationCheckSummary[];
  preExistingFailures: VerificationCheckSummary[];
  possiblyRelatedRegressions: VerificationCheckSummary[];
  unknownOriginFailures: VerificationCheckSummary[];
  totalDurationMs: number | null;
  baselineStatus: "available" | "incomplete" | "missing" | "unknown";
  baselineAttributionLimited: boolean;
  baselineNotes: string[];
  checks: VerificationCheckSummary[];
  notes: string[];
}

export interface RecoveryRunSummaryEntry {
  id: string;
  status: string;
  reason: string;
  targetType: string;
  targetId: string | null;
  riskLevel: string;
  approvalStatus: "approved" | "pending" | "not_required" | "blocked";
  itemsRestored: number;
  itemsNotRestored: number;
  conflictsCount: number;
  failedCount: number;
  interrupted: boolean;
  postVerificationRunId: string | null;
  postVerificationStatus: string | null;
  reconciliationOutcome: string | null;
  evidenceId: string;
}

export interface EngineeringRecoveryAudit {
  recoveryRequired: boolean;
  recoveryCount: number;
  partialRecovery: boolean;
  hasUnresolvedConflicts: boolean;
  hasFailedRecovery: boolean;
  hasInterruptedRecovery: boolean;
  postRecoveryVerificationStatus: "passed" | "failed" | "pending" | "missing" | "not_applicable";
  reasons: string[];
  originalOperations: string[];
  recoveryPlans: string[];
  filesRestored: string[];
  filesNotRestored: string[];
  conflicts: Array<{ path: string; code: string; message: string; recoveryRunId: string }>;
  failedOperations: Array<{ path: string; recoveryRunId: string; message: string }>;
  interruptedOperations: string[];
  reconciliationOutcomes: string[];
  recoveryApprovals: Array<{ recoveryRunId: string; approved: boolean; approvedAt: string | null }>;
  dataLossRisks: string[];
  runs: RecoveryRunSummaryEntry[];
  notes: string[];
}

export interface EngineeringSecurityFinding {
  id: string;
  severity: "low" | "medium" | "high" | "critical";
  code: string;
  message: string;
  paths: string[];
  status: "open" | "mitigated" | "missing_evidence";
  evidenceId: string | null;
}

export type IntegrityDimensionName =
  | "change_integrity"
  | "review_integrity"
  | "verification_integrity"
  | "recovery_integrity"
  | "security_integrity"
  | "evidence_completeness";

export interface IntegrityDimensionResult {
  dimension: IntegrityDimensionName;
  status: EngineeringReadinessStatus;
  reasonCodes: string[];
  summary: string;
  evidenceIds: string[];
}

export interface ReadinessReason {
  code: string;
  severity: "blocker" | "warning" | "limitation" | "info";
  dimension: IntegrityDimensionName;
  message: string;
  evidenceIds: string[];
}

export interface EngineeringReadinessAssessment {
  status: EngineeringReadinessStatus;
  supplementalScore: number; // Never overrides critical blockers
  dimensions: IntegrityDimensionResult[];
  reasons: ReadinessReason[];
  blockers: ReadinessReason[];
  warnings: ReadinessReason[];
  limitations: string[];
  evaluatedRulesVersion: string;
}

export interface EngineeringReportSummary {
  request: string;
  plannedObjective: string;
  operationType: EngineeringOperationType;
  scopeLabel: string;
  whatWasRequested: string;
  whatWasPlanned: string;
  userDecisionsSummary: string;
  filesChangedCount: number;
  whyFilesChanged: string;
  reviewOutcome: string;
  verificationOutcome: string;
  regressionsDetected: boolean;
  recoveryRequired: boolean;
  incompleteItems: string[];
  evidenceCompletenessRatio: number;
  inconsistentTimestamps: number;
}

export interface EngineeringReportDTO {
  id: string;
  projectId: string;
  userId: string;
  changeSetId: string | null;
  executionId: string | null;
  planId: string | null;
  verificationRunId: string | null;
  recoveryRunId: string | null;
  operationType: EngineeringOperationType;
  scopeKey: string;
  title: string;
  summaryText: string;
  readinessStatus: EngineeringReadinessStatus;
  version: number;
  isStale: boolean;
  staleReason: string | null;
  sourceFingerprint: string;
  summary: EngineeringReportSummary;
  readiness: EngineeringReadinessAssessment;
  changeSummary: EngineeringChangeSummary;
  reviewAudit: EngineeringReviewAudit;
  verificationAudit: EngineeringVerificationAudit;
  recoveryAudit: EngineeringRecoveryAudit;
  securityFindings: EngineeringSecurityFinding[];
  evidence: EngineeringEvidenceItem[];
  limitations: string[];
  generatedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface EngineeringReportListItemDTO {
  id: string;
  projectId: string;
  operationType: EngineeringOperationType;
  scopeKey: string;
  title: string;
  summaryText: string;
  readinessStatus: EngineeringReadinessStatus;
  version: number;
  isStale: boolean;
  staleReason: string | null;
  changeSetId: string | null;
  executionId: string | null;
  planId: string | null;
  verificationRunId: string | null;
  recoveryRunId: string | null;
  evidenceCount: number;
  blockerCount: number;
  warningCount: number;
  generatedAt: string;
}

export const READINESS_STATUS_META: Record<
  EngineeringReadinessStatus,
  { label: string; tone: "success" | "warn" | "danger" | "neutral" | "info"; description: string }
> = {
  READY: {
    label: "Ready",
    tone: "success",
    description: "Complete evidence, approvals, and required verification passed with no blockers.",
  },
  READY_WITH_LIMITATIONS: {
    label: "Ready with limitations",
    tone: "info",
    description: "Required checks passed, with non-blocking optional checks or attribution limits.",
  },
  NEEDS_ATTENTION: {
    label: "Needs attention",
    tone: "warn",
    description: "Failures, regressions, or partial recovery require engineering follow-up.",
  },
  BLOCKED: {
    label: "Blocked",
    tone: "danger",
    description: "Critical blockers (missing approvals, unresolved conflicts, or rejections) prevent readiness.",
  },
  INCOMPLETE: {
    label: "Incomplete",
    tone: "neutral",
    description: "Required evidence or verification checks are missing or unavailable.",
  },
};

export class EngineeringReviewError extends Error {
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
    this.name = "EngineeringReviewError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
