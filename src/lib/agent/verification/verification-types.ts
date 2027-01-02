// Stage 10.5 — Project-Wide Verification types and DTOs

export type VerificationRunStatus =
  | "pending"
  | "planning"
  | "ready"
  | "running"
  | "partially_passed"
  | "passed"
  | "failed"
  | "cancelled"
  | "timed_out"
  | "blocked";

export type VerificationCheckCategory =
  | "typecheck"
  | "lint"
  | "unit_test"
  | "integration_test"
  | "build"
  | "security"
  | "dependency"
  | "config"
  | "custom";

export type VerificationCheckStatus =
  | "pending"
  | "ready"
  | "running"
  | "passed"
  | "failed"
  | "skipped"
  | "cancelled"
  | "timed_out"
  | "not_available"
  | "blocked";

export type VerificationFailureClassification =
  | "new_failure"
  | "pre_existing_failure"
  | "possibly_related_regression"
  | "unknown_origin";

export type BaselineAvailabilityStatus =
  | "available"
  | "missing"
  | "incomplete"
  | "not_applicable";

export type ProjectSourceMode = "CREATED" | "LOCAL" | "GITHUB";

export interface VerificationErrorDetails {
  [key: string]: unknown;
}

export class VerificationError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: VerificationErrorDetails;

  constructor(
    code: string,
    message: string,
    status = 400,
    details?: VerificationErrorDetails
  ) {
    super(message);
    this.name = "VerificationError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface PlannedVerificationCheck {
  checkKey: string;
  category: VerificationCheckCategory;
  name: string;
  command: string;
  args: string[];
  displayCommand: string;
  workingDirectory: string;
  required: boolean;
  executionOrder: number;
  parallelGroup: number;
  dependsOn: string[];
  selectionReason: string;
  expectedOutput: string;
  timeoutMs: number;
  requiresApproval: boolean;
  targetFiles: string[];
}

export interface VerificationAdapterCapability {
  source: ProjectSourceMode;
  canExecuteServerSide: boolean;
  requiresLocalBridge: boolean;
  isReadOnly: boolean;
  limitations: string[];
}

export interface VerificationPlanDTO {
  runId: string;
  projectId: string;
  changeSetId: string | null;
  packageManager: string | null;
  language: string | null;
  framework: string | null;
  affectedFiles: string[];
  affectedModules: string[];
  riskLevel: "low" | "medium" | "high";
  checks: PlannedVerificationCheck[];
  skippedDiscoveryNotes: string[];
  capability: VerificationAdapterCapability;
  createdAt: string;
}

export interface VerificationFailureAnalysisDTO {
  errorCategory: string;
  classification: VerificationFailureClassification;
  summary: string;
  failedTests: string[];
  relevantFiles: string[];
  relatedChangedFiles: string[];
  affectedModules: string[];
  evidence: string[];
  limitations: string[];
  failureSignature: string;
  sensitiveAreaAffected: boolean;
  baselineEvidence: {
    status: BaselineAvailabilityStatus;
    baselineRunId: string | null;
    baselineRecordedAt: string | null;
    matchedSignature: boolean;
    verified: boolean;
    note: string;
  };
}

export interface VerificationCheckResultDTO {
  id: string;
  runId: string;
  checkKey: string;
  commandExecutionId: string | null;
  category: VerificationCheckCategory;
  name: string;
  command: string;
  args: string[];
  displayCommand: string;
  workingDirectory: string;
  required: boolean;
  executionOrder: number;
  parallelGroup: number;
  dependsOn: string[];
  selectionReason: string;
  expectedOutput: string;
  timeoutMs: number;
  status: VerificationCheckStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number | null;
  timedOut: boolean;
  cancelled: boolean;
  failureAnalysis: VerificationFailureAnalysisDTO | null;
  summary: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface VerificationRunSummaryDTO {
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  cancelled: number;
  timedOut: number;
  notAvailable: number;
  blocked: number;
  running: number;
  pending: number;
  requiredTotal: number;
  requiredPassed: number;
  requiredFailed: number;
  requiredSkippedOrMissing: number;
  durationMs: number | null;
}

export interface VerificationReportFailureEntry {
  checkKey: string;
  checkName: string;
  command: string;
  category: VerificationCheckCategory;
  required: boolean;
  errorCategory: string;
  classification: VerificationFailureClassification;
  summary: string;
  failedTests: string[];
  relevantFiles: string[];
  relatedChangedFiles: string[];
  evidence: string[];
}

export interface VerificationReportDTO {
  runId: string;
  projectId: string;
  changeSetId: string | null;
  overallStatus: VerificationRunStatus;
  summary: VerificationRunSummaryDTO;
  checksExecuted: Array<{
    checkKey: string;
    name: string;
    category: VerificationCheckCategory;
    command: string;
    status: VerificationCheckStatus;
    required: boolean;
    durationMs: number | null;
    exitCode: number | null;
  }>;
  checksNotExecuted: Array<{
    checkKey: string;
    name: string;
    category: VerificationCheckCategory;
    command: string;
    status: VerificationCheckStatus;
    required: boolean;
    reason: string;
  }>;
  newFailures: VerificationReportFailureEntry[];
  preExistingFailures: VerificationReportFailureEntry[];
  possiblyRelatedRegressions: VerificationReportFailureEntry[];
  unknownFailures: VerificationReportFailureEntry[];
  baseline: {
    status: BaselineAvailabilityStatus;
    baselineRunId: string | null;
    source: string | null;
    recordedAt: string | null;
    regressionAttributionLimited: boolean;
    notes: string[];
  };
  affectedFiles: string[];
  affectedModules: string[];
  capability: VerificationAdapterCapability;
  recommendations: string[];
  generatedAt: string;
}

export interface VerificationRunDetailDTO {
  id: string;
  projectId: string;
  changeSetId: string | null;
  source: ProjectSourceMode;
  title: string;
  status: VerificationRunStatus;
  maxConcurrency: number;
  affectedFiles: string[];
  affectedModules: string[];
  baselineRunId: string | null;
  baselineStatus: BaselineAvailabilityStatus;
  baselineSource: string | null;
  baselineRecordedAt: string | null;
  plan: VerificationPlanDTO;
  summary: VerificationRunSummaryDTO;
  report: VerificationReportDTO | null;
  checks: VerificationCheckResultDTO[];
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  startedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationRunListItemDTO {
  id: string;
  projectId: string;
  changeSetId: string | null;
  source: ProjectSourceMode;
  title: string;
  status: VerificationRunStatus;
  baselineStatus: BaselineAvailabilityStatus;
  summary: VerificationRunSummaryDTO;
  affectedFileCount: number;
  durationMs: number | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export const VERIFICATION_STATUS_META: Record<
  VerificationRunStatus,
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  planning: { label: "Planning", className: "bg-[#eef3ff] text-[#294c9e]" },
  ready: { label: "Ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  running: { label: "Running", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  partially_passed: {
    label: "Partially Passed",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  passed: { label: "Passed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  cancelled: { label: "Cancelled", className: "bg-[#f3f2ed] text-[#8b8980]" },
  timed_out: { label: "Timed Out", className: "bg-[#fbeceb] text-[#8f2d27]" },
  blocked: { label: "Blocked", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

export const VERIFICATION_CHECK_STATUS_META: Record<
  VerificationCheckStatus,
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  ready: { label: "Ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  running: { label: "Running", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  passed: { label: "Passed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  skipped: { label: "Skipped", className: "bg-[#f3f2ed] text-[#8b8980]" },
  cancelled: { label: "Cancelled", className: "bg-[#f3f2ed] text-[#8b8980]" },
  timed_out: { label: "Timed Out", className: "bg-[#fbeceb] text-[#8f2d27]" },
  not_available: {
    label: "Unavailable",
    className: "bg-[#f3f2ed] text-[#8b8980]",
  },
  blocked: { label: "Blocked", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

export const FAILURE_CLASSIFICATION_META: Record<
  VerificationFailureClassification,
  { label: string; className: string }
> = {
  new_failure: {
    label: "New failure",
    className: "bg-[#fbeceb] text-[#8f2d27]",
  },
  pre_existing_failure: {
    label: "Pre-existing",
    className: "bg-[#f3f2ed] text-[#5c5b55]",
  },
  possibly_related_regression: {
    label: "Possible regression",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  unknown_origin: {
    label: "Unknown origin",
    className: "bg-[#eef3ff] text-[#294c9e]",
  },
};
