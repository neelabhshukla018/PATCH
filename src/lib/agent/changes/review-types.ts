import type {
  ChangeSetConflict,
  ChangeSetImpactSummary,
  ChangeSetItemStatus,
  ChangeSetOperation,
  ChangeSetStatus,
} from "@/lib/agent/changes/change-set-types";
import type {
  FileDiffResult,
  SideBySideHunk,
} from "@/lib/agent/tools/diff/diff-types";
import type { SupportedLanguage } from "@/lib/agent/changes/diff-syntax";

export const MAX_REVIEW_COMMENT_LENGTH = 4000;
export const MAX_REVIEW_SUMMARY_LENGTH = 2000;

export type DiffViewMode = "auto" | "side-by-side" | "unified";

export type ChangeSetDiffSide = "original" | "proposed" | "file";

export type ChangeSetReviewDecision =
  | "approved"
  | "changes_requested"
  | "rejected";

export type RiskEvidenceSource = "confirmed" | "inferred";

export type FileRiskLevel = "low" | "medium" | "high" | "critical";

export interface RiskFinding {
  code: string;
  severity: FileRiskLevel;
  source: RiskEvidenceSource;
  message: string;
}

export interface FileRiskAssessment {
  level: FileRiskLevel;
  findings: RiskFinding[];
  directImporters: string[];
  affectedApiRoutes: string[];
  affectedDatabaseSchemas: string[];
  affectedTests: string[];
  relatedTaskKey: string | null;
  relatedPlanTitle: string | null;
  validationState: "clean" | "warning" | "conflict";
}

export interface ReviewCommentDTO {
  id: string;
  projectId: string;
  changeSetId: string;
  itemId: string;
  itemKey: string;
  authorUserId: string;
  authorName: string | null;
  authorEmail: string | null;
  parentCommentId: string | null;
  filePath: string;
  diffSide: ChangeSetDiffSide;
  lineNumber: number | null;
  lineContentHash: string | null;
  changeSetVersion: number;
  body: string;
  isResolved: boolean;
  resolvedByUserId: string | null;
  resolvedAt: string | null;
  isOutdated: boolean;
  outdatedReason: string | null;
  createdAt: string;
  updatedAt: string;
  replies: ReviewCommentDTO[];
}

export interface ReviewItemStateDTO {
  itemId: string;
  itemKey: string;
  reviewed: boolean;
  approved: boolean;
  reviewerUserId: string;
  changeSetVersion: number;
  isStale: boolean;
  updatedAt: string;
}

export interface ChangeSetReviewRecordDTO {
  id: string;
  projectId: string;
  changeSetId: string;
  reviewerUserId: string;
  reviewerName: string | null;
  reviewerEmail: string | null;
  decision: ChangeSetReviewDecision;
  summary: string;
  changeSetVersion: number;
  snapshotHash: string | null;
  isStale: boolean;
  staleReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChangeSetFileDiffDTO {
  itemId: string;
  itemKey: string;
  operation: ChangeSetOperation;
  status: ChangeSetItemStatus;
  path: string;
  newPath: string | null;
  summary: string;
  taskKey: string | null;
  language: SupportedLanguage;
  originalExists: boolean;
  originalHash: string | null;
  originalSize: number | null;
  proposedHash: string | null;
  proposedSize: number | null;
  snapshotTruncated: boolean;
  isSensitive: boolean;
  isBinary: boolean;
  isUnsupported: boolean;
  diffAvailable: boolean;
  unavailableReason: string | null;
  diff: FileDiffResult | null;
  sideBySideHunks: SideBySideHunk[];
  risk: FileRiskAssessment;
  reviewState: {
    reviewed: boolean;
    approved: boolean;
    isStale: boolean;
  };
  conflicts: ChangeSetConflict[];
  commentCount: number;
  unresolvedCommentCount: number;
}

export interface ChangeSetDiffStats {
  totalFiles: number;
  filesCreated: number;
  filesModified: number;
  filesDeleted: number;
  filesRenamed: number;
  totalAddedLines: number;
  totalRemovedLines: number;
  totalModifiedLines: number;
  binaryFiles: number;
  truncatedFiles: number;
  sensitiveFiles: number;
  reviewedFiles: number;
  unresolvedComments: number;
  outdatedComments: number;
  blockingConflicts: number;
}

export interface ChangeSetDiffPayload {
  changeSetId: string;
  projectId: string;
  title: string;
  description: string;
  source: "local" | "created" | "github";
  status: ChangeSetStatus;
  version: number;
  baseSnapshotHash: string | null;
  planId: string | null;
  planTitle: string | null;
  planVersion: number | null;
  impactSummary: ChangeSetImpactSummary | null;
  isReadOnlySource: boolean;
  stats: ChangeSetDiffStats;
  files: ChangeSetFileDiffDTO[];
  latestReview: ChangeSetReviewRecordDTO | null;
  hasStaleReview: boolean;
  generatedAt: string;
}

export interface ChangeSetReviewSummaryPayload {
  changeSetId: string;
  projectId: string;
  changeSetStatus: ChangeSetStatus;
  changeSetVersion: number;
  baseSnapshotHash: string | null;
  latestReview: ChangeSetReviewRecordDTO | null;
  hasStaleReview: boolean;
  reviews: ChangeSetReviewRecordDTO[];
  comments: ReviewCommentDTO[];
  itemStates: ReviewItemStateDTO[];
  totalComments: number;
  unresolvedComments: number;
  outdatedComments: number;
}

export type ReviewErrorCode =
  | "CHANGE_SET_NOT_FOUND"
  | "ITEM_NOT_FOUND"
  | "COMMENT_NOT_FOUND"
  | "STALE_REVIEW"
  | "CONFLICT_DETECTED"
  | "INVALID_TRANSITION"
  | "INVALID_PAYLOAD"
  | "PERMISSION_DENIED"
  | "INTERNAL_ERROR";

export class ReviewError extends Error {
  readonly code: ReviewErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: ReviewErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ReviewError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
