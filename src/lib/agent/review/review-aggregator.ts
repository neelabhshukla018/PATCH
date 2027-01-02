import crypto from "node:crypto";
import { isSensitiveReviewPath, redactReviewText } from "@/lib/agent/review/review-redaction";
import type {
  EngineeringChangeEntry,
  EngineeringChangeSummary,
  EngineeringEvidenceItem,
  EngineeringEvidenceType,
  EngineeringOperationType,
  EngineeringRecoveryAudit,
  EngineeringReportSummary,
  EngineeringReviewAudit,
  EngineeringSecurityFinding,
  EngineeringVerificationAudit,
  EvidenceQuality,
  RecoveryRunSummaryEntry,
  ReviewDecisionEntry,
  VerificationAuditOutcome,
  VerificationCheckSummary,
} from "@/lib/agent/review/review-types";
import { EngineeringReviewError } from "@/lib/agent/review/review-types";

// ---------------------------------------------------------------------------
// Input Snapshot Types (decoupled from Prisma client for pure testability)
// ---------------------------------------------------------------------------

export interface ReviewProjectRef {
  id: string;
  userId: string;
  name: string;
  source: string;
}

export interface ReviewPlanInput {
  id: string;
  projectId: string;
  parentPlanId?: string | null;
  title: string;
  objective: string;
  expectedOutcome: string;
  status: string;
  version: number;
  overallComplexity: string;
  risks?: unknown;
  missingInformation?: unknown;
  validationWarnings?: unknown;
  sourceContext?: unknown;
  approvedAt?: string | null;
  approvedByUserId?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
  tasks?: Array<{
    taskKey: string;
    title: string;
    status: string;
    riskLevel: string;
    fileReferences?: unknown;
  }>;
}

export interface ReviewExecutionInput {
  id: string;
  projectId: string;
  planId: string | null;
  title: string;
  request: string;
  objective: string;
  status: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  tasks?: Array<{
    id: string;
    taskKey: string;
    title: string;
    status: string;
    riskLevel: string;
    recoveryAttempts: number;
    relevantFilePaths?: unknown;
    errorMessage?: string | null;
  }>;
  approvals?: Array<{
    id: string;
    kind: string;
    riskCategory: string;
    title: string;
    reason: string;
    decision: string;
    decidedByUserId: string | null;
    decisionNote: string | null;
    decidedAt: string | null;
    affectedFiles?: unknown;
    createdAt: string;
  }>;
  verifications?: Array<{
    id: string;
    checkType: string;
    command: string;
    status: string;
    exitCode: number | null;
    durationMs: number | null;
    summary: string | null;
    errorMessage: string | null;
    createdAt: string;
  }>;
}

export interface ReviewDecisionInput {
  id: string;
  projectId: string;
  planId: string | null;
  executionId: string | null;
  decisionType: string;
  title: string;
  status: string;
  selectedOptionId: string | null;
  userResponse: string | null;
  affectedFiles?: unknown;
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewChangeSetItemInput {
  id: string;
  itemKey: string;
  operation: string;
  status: string;
  path: string;
  newPath: string | null;
  summary: string;
  dependsOn?: unknown;
  diffStats?: unknown;
  fileOperationId: string | null;
  conflictDetails?: unknown;
}

export interface ReviewChangeSetInput {
  id: string;
  projectId: string;
  planId: string | null;
  executionId: string | null;
  title: string;
  description: string;
  status: string;
  version: number;
  baseSnapshotHash: string | null;
  impactSummary?: unknown;
  conflicts?: unknown;
  approvedAt: string | null;
  approvedByUserId: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  appliedAt: string | null;
  rolledBackAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: ReviewChangeSetItemInput[];
  revisions?: Array<{
    id: string;
    version: number;
    action: string;
    summary: string;
    actorUserId: string | null;
    createdAt: string;
  }>;
  reviews?: Array<{
    id: string;
    projectId: string;
    reviewerUserId: string;
    decision: string;
    summary: string;
    changeSetVersion: number;
    isStale: boolean;
    staleReason: string | null;
    createdAt: string;
  }>;
  reviewComments?: Array<{
    id: string;
    projectId: string;
    itemId: string;
    filePath: string;
    body: string;
    isResolved: boolean;
    isOutdated: boolean;
    authorUserId: string;
    lineNumber: number | null;
    createdAt: string;
  }>;
}

export interface ReviewFileOperationInput {
  id: string;
  projectId: string;
  planId: string | null;
  operation: string;
  status: string;
  path: string;
  newPath: string | null;
  summary: string | null;
  previousFingerprint?: string | null;
  newFingerprint?: string | null;
  diffStats?: unknown;
  metadata?: unknown;
  revertsOperationId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ReviewVerificationRunInput {
  id: string;
  projectId: string;
  changeSetId: string | null;
  title: string;
  status: string;
  baselineStatus: string;
  baselineRunId: string | null;
  affectedFiles?: unknown;
  affectedModules?: unknown;
  summary?: unknown;
  report?: unknown;
  durationMs: number | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  checks: Array<{
    id: string;
    checkKey: string;
    category: string;
    name: string;
    displayCommand: string;
    required: boolean;
    status: string;
    exitCode: number | null;
    durationMs: number | null;
    timedOut: boolean;
    cancelled: boolean;
    summary: string | null;
    errorMessage: string | null;
    failureAnalysis?: unknown;
    createdAt: string;
  }>;
}

export interface ReviewRecoveryRunInput {
  id: string;
  projectId: string;
  changeSetId: string | null;
  executionId: string | null;
  verificationRunId: string | null;
  postVerificationRunId: string | null;
  targetType: string;
  targetId: string | null;
  reason: string;
  title: string;
  summaryText: string;
  status: string;
  riskLevel: string;
  approvalLevel: string;
  conflicts?: unknown;
  risks?: unknown;
  verificationOutcome?: unknown;
  approvedAt: string | null;
  approvedByUserId: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    id: string;
    itemKey: string;
    operation: string;
    status: string;
    path: string;
    newPath: string | null;
    conflicts?: unknown;
    resultAction: string | null;
    errorMessage: string | null;
    snapshotAvailable: boolean;
    snapshotTruncated: boolean;
  }>;
  events?: Array<{
    id: string;
    seq: number;
    type: string;
    itemKey: string | null;
    payload?: unknown;
    createdAt: string;
  }>;
}

export interface ReviewScanInput {
  id: string;
  projectId: string;
  status: string;
  completeness: string;
  fileCount: number;
  analyzedFileCount: number;
  warningCount: number;
  errorMessage: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface EngineeringAggregationInput {
  project: ReviewProjectRef;
  operationType: EngineeringOperationType;
  plans: ReviewPlanInput[];
  executions: ReviewExecutionInput[];
  decisions: ReviewDecisionInput[];
  changeSets: ReviewChangeSetInput[];
  fileOperations: ReviewFileOperationInput[];
  verificationRuns: ReviewVerificationRunInput[];
  recoveryRuns: ReviewRecoveryRunInput[];
  scans: ReviewScanInput[];
}

export interface EngineeringAggregationOutput {
  evidence: EngineeringEvidenceItem[];
  changeSummary: EngineeringChangeSummary;
  reviewAudit: EngineeringReviewAudit;
  verificationAudit: EngineeringVerificationAudit;
  recoveryAudit: EngineeringRecoveryAudit;
  securityFindings: EngineeringSecurityFinding[];
  summary: EngineeringReportSummary;
  sourceFingerprint: string;
  inconsistentTimestamps: number;
  limitations: string[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEvidenceId(type: EngineeringEvidenceType, sourceSystem: string, recordId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(`${type}:${sourceSystem}:${recordId}`)
    .digest("hex")
    .slice(0, 12);
  return `ev_${hash}`;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.length > 0);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function moduleFromPath(filePath: string): string {
  const parts = filePath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length <= 1) return "(root)";
  if (parts[0] === "src" && parts.length >= 3) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function readDiffStats(value: unknown): { additions: number | null; deletions: number | null; reliable: boolean } {
  const rec = asRecord(value);
  if (!rec) return { additions: null, deletions: null, reliable: false };
  if (rec.isBinary === true || rec.unavailable === true || rec.truncated === true) {
    return { additions: null, deletions: null, reliable: false };
  }
  const add =
    typeof rec.additions === "number"
      ? rec.additions
      : typeof rec.added === "number"
        ? rec.added
        : typeof rec.addedLines === "number"
          ? rec.addedLines
          : null;
  const del =
    typeof rec.deletions === "number"
      ? rec.deletions
      : typeof rec.removed === "number"
        ? rec.removed
        : typeof rec.removedLines === "number"
          ? rec.removedLines
          : null;
  if (add === null && del === null) return { additions: null, deletions: null, reliable: false };
  return { additions: add ?? 0, deletions: del ?? 0, reliable: true };
}

function normalizeTitleKey(title: string): string {
  return title.trim().toLowerCase().replace(/\s+/g, " ");
}

function isApprovedLikePlanStatus(status: string): boolean {
  const s = status.toUpperCase();
  return s === "APPROVED" || s === "IN_PROGRESS" || s === "COMPLETED";
}

function isApprovedLikeChangeSetStatus(status: string): boolean {
  const s = status.toUpperCase();
  return s === "APPROVED" || s === "APPLYING" || s === "APPLIED" || s === "PARTIALLY_APPLIED";
}

function parseMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function normalizeChangeOp(op: string): EngineeringChangeEntry["operation"] {
  const lower = op.toLowerCase();
  if (lower.includes("create_dir")) return "create_directory";
  if (lower.includes("rename_dir")) return "rename_directory";
  if (lower.includes("create")) return "create";
  if (lower.includes("delete")) return "delete";
  if (lower.includes("rename")) return "rename";
  return "modify";
}

function assertSameProject(projectId: string, recordProjectId: string, label: string, id: string): void {
  if (recordProjectId !== projectId) {
    throw new EngineeringReviewError(
      "CROSS_PROJECT_REFERENCE",
      `${label} (${id}) does not belong to project ${projectId}.`,
      403,
      { label, recordId: id, projectId }
    );
  }
}

export function computeSourceFingerprint(input: EngineeringAggregationInput): string {
  const parts: string[] = [
    `project:${input.project.id}`,
    `op:${input.operationType}`,
    ...input.plans.map((p) => `plan:${p.id}:${p.version}:${p.status}:${p.parentPlanId ?? ""}:${p.updatedAt}`).sort(),
    ...input.executions.map((e) => `exec:${e.id}:${e.status}:${e.updatedAt}`).sort(),
    ...input.decisions.map((d) => `dec:${d.id}:${d.status}:${d.updatedAt}`).sort(),
    ...input.changeSets
      .map(
        (c) =>
          `cs:${c.id}:${c.version}:${c.status}:${c.updatedAt}:rev=${c.reviews?.length ?? 0}:cmt=${c.reviewComments?.length ?? 0}:unresolved=${c.reviewComments?.filter((cm) => !cm.isResolved).length ?? 0}`
      )
      .sort(),
    ...input.fileOperations
      .map(
        (f) =>
          `fop:${f.id}:${f.status}:${f.previousFingerprint ?? ""}:${f.newFingerprint ?? ""}:${f.createdAt}`
      )
      .sort(),
    ...input.verificationRuns.map((v) => `ver:${v.id}:${v.status}:${v.updatedAt}:chk=${v.checks.length}`).sort(),
    ...input.recoveryRuns.map((r) => `rec:${r.id}:${r.status}:${r.updatedAt}:post=${r.postVerificationRunId ?? ""}`).sort(),
    ...input.scans.map((s) => `scan:${s.id}:${s.status}:${s.createdAt}`).sort(),
  ];
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
}

// ---------------------------------------------------------------------------
// Core Aggregator
// ---------------------------------------------------------------------------

export function aggregateEngineeringEvidence(
  input: EngineeringAggregationInput
): EngineeringAggregationOutput {
  const projectId = input.project.id;
  const limitations: string[] = [];
  let inconsistentTimestamps = 0;

  // Enforce strict single-project boundary before processing any record
  for (const p of input.plans) assertSameProject(projectId, p.projectId, "EngineeringPlan", p.id);
  for (const e of input.executions) assertSameProject(projectId, e.projectId, "AgentExecution", e.id);
  for (const d of input.decisions) assertSameProject(projectId, d.projectId, "AgentDecision", d.id);
  for (const c of input.changeSets) {
    assertSameProject(projectId, c.projectId, "ChangeSet", c.id);
    for (const r of c.reviews ?? []) assertSameProject(projectId, r.projectId, "ChangeSetReview", r.id);
    for (const cm of c.reviewComments ?? []) assertSameProject(projectId, cm.projectId, "ChangeSetReviewComment", cm.id);
  }
  for (const f of input.fileOperations) assertSameProject(projectId, f.projectId, "FileOperationRecord", f.id);
  for (const v of input.verificationRuns) assertSameProject(projectId, v.projectId, "VerificationRun", v.id);
  for (const r of input.recoveryRuns) assertSameProject(projectId, r.projectId, "RecoveryRun", r.id);
  for (const s of input.scans) assertSameProject(projectId, s.projectId, "ProjectScan", s.id);

  // Check timestamp consistency
  const checkTimestampOrder = (start?: string | null, end?: string | null) => {
    if (!start || !end) return;
    const sMs = Date.parse(start);
    const eMs = Date.parse(end);
    if (!Number.isNaN(sMs) && !Number.isNaN(eMs) && eMs < sMs) {
      inconsistentTimestamps += 1;
    }
  };
  for (const e of input.executions) checkTimestampOrder(e.startedAt ?? e.createdAt, e.completedAt);
  for (const v of input.verificationRuns) checkTimestampOrder(v.startedAt ?? v.createdAt, v.completedAt);
  for (const r of input.recoveryRuns) checkTimestampOrder(r.startedAt ?? r.createdAt, r.completedAt);
  if (inconsistentTimestamps > 0) {
    limitations.push(`Detected ${inconsistentTimestamps} record(s) with completedAt earlier than startedAt.`);
  }

  // Deduplicated evidence collector
  const evidenceMap = new Map<string, EngineeringEvidenceItem>();
  const addEvidence = (
    type: EngineeringEvidenceType,
    sourceSystem: string,
    model: string,
    recordId: string,
    data: {
      timestamp: string | null;
      status: string;
      filePaths?: string[];
      quality?: EvidenceQuality;
      summary: string;
      parentId?: string | null;
      metadata?: Record<string, unknown>;
    }
  ): string => {
    const id = makeEvidenceId(type, sourceSystem, recordId);
    if (evidenceMap.has(id)) return id;
    const filePaths = Array.from(new Set((data.filePaths ?? []).filter(Boolean)));
    const modules = Array.from(new Set(filePaths.map(moduleFromPath)));
    evidenceMap.set(id, {
      id,
      type,
      sourceRecordId: recordId,
      sourceSystem,
      timestamp: data.timestamp,
      status: data.status,
      filePaths,
      modules,
      quality: data.quality ?? "authoritative",
      summary: redactReviewText(data.summary).slice(0, 400),
      sourceReference: {
        model,
        recordId,
        projectId,
        parentId: data.parentId ?? null,
      },
      ...(data.metadata ? { metadata: data.metadata } : {}),
    });
    return id;
  };

  // --- 1. Evidence from Plans, Executions, Decisions, Scans ---
  for (const plan of input.plans) {
    const taskFiles = (plan.tasks ?? []).flatMap((t) => asStringArray(t.fileReferences));
    addEvidence("engineering_plan", "stage_10_2", "AgentTaskPlan", plan.id, {
      timestamp: plan.updatedAt || plan.createdAt,
      status: plan.status.toLowerCase(),
      filePaths: taskFiles,
      summary: `Plan v${plan.version}: ${plan.title} (${plan.status})`,
    });
  }

  for (const exec of input.executions) {
    addEvidence("user_request", "stage_8", "AgentExecution", exec.id, {
      timestamp: exec.createdAt,
      status: exec.status.toLowerCase(),
      summary: exec.request || exec.title,
    });
    for (const appr of exec.approvals ?? []) {
      addEvidence("approval_or_rejection", "stage_8", "AgentExecutionApproval", appr.id, {
        timestamp: appr.decidedAt ?? appr.createdAt,
        status: appr.decision.toLowerCase(),
        filePaths: asStringArray(appr.affectedFiles),
        summary: `${appr.title} (${appr.decision})`,
        parentId: exec.id,
      });
    }
  }

  for (const dec of input.decisions) {
    addEvidence("user_decision", "stage_8_2", "AgentDecision", dec.id, {
      timestamp: dec.submittedAt ?? dec.updatedAt ?? dec.createdAt,
      status: dec.status.toLowerCase(),
      filePaths: asStringArray(dec.affectedFiles),
      summary: `Decision: ${dec.title} (${dec.status})`,
      parentId: dec.executionId ?? dec.planId,
    });
  }

  for (const scan of input.scans) {
    addEvidence("project_scan", "stage_9_1", "ProjectScan", scan.id, {
      timestamp: scan.completedAt ?? scan.createdAt,
      status: scan.status.toLowerCase(),
      quality: scan.completeness === "COMPLETE" ? "authoritative" : "partial",
      summary: `Project scan (${scan.completeness}): ${scan.analyzedFileCount}/${scan.fileCount} files analyzed`,
    });
  }

  // --- 2. Change Summary (with operation-ID deduplication, hash reconciliation & provenance tracking) ---
  const entries: EngineeringChangeEntry[] = [];
  const linkedFileOpIds = new Set<string>();
  const linkedChangeSetItemIds = new Set<string>();
  const deps: Array<{ from: string; to: string; kind: string }> = [];
  const archImpact = new Set<string>();
  const unresolvedImpactWarnings: string[] = [];
  const hashMismatches: NonNullable<EngineeringChangeSummary["hashMismatches"]> = [];
  let duplicateHistoryEntriesDeduped = 0;

  // Consume Stage 10.1 impact analysis evidence stored on plans' sourceContext
  for (const plan of input.plans) {
    const sc = asRecord(plan.sourceContext);
    const engPlan = asRecord(sc?.engineeringPlan);
    const impactRef = asRecord(engPlan?.impactAnalysisReference);
    if (impactRef) {
      for (const area of asStringArray(impactRef.affectedModules ?? impactRef.affectedAreas)) {
        archImpact.add(area);
      }
      for (const w of asStringArray(impactRef.warnings)) {
        unresolvedImpactWarnings.push(w);
      }
      for (const f of asStringArray(impactRef.affectedFiles)) {
        deps.push({ from: plan.id, to: f, kind: "impact_analysis_file" });
      }
    }
    const riskSummary = asRecord(engPlan?.riskSummary);
    if (riskSummary && Array.isArray(riskSummary.factors)) {
      for (const factor of riskSummary.factors) {
        const rec = asRecord(factor);
        if (rec && typeof rec.summary === "string" && rec.severity === "high") {
          unresolvedImpactWarnings.push(redactReviewText(rec.summary));
        }
      }
    }
  }

  for (const cs of input.changeSets) {
    for (const rev of cs.revisions ?? []) {
      addEvidence("change_set_revision", "stage_10_3", "ChangeSetRevision", rev.id, {
        timestamp: rev.createdAt,
        status: rev.action,
        summary: `ChangeSet v${rev.version}: ${rev.summary}`,
        parentId: cs.id,
      });
    }
    const impact = asRecord(cs.impactSummary);
    if (impact) {
      for (const w of asStringArray(impact.warnings)) unresolvedImpactWarnings.push(w);
      for (const a of asStringArray(impact.affectedAreas ?? impact.affectedModules)) archImpact.add(a);
    }

    for (const item of cs.items) {
      if (item.fileOperationId) linkedFileOpIds.add(item.fileOperationId);
      linkedChangeSetItemIds.add(item.id);
      const op = normalizeChangeOp(item.operation);
      const stats = readDiffStats(item.diffStats);
      const evId = addEvidence("file_mutation", "stage_10_3", "ChangeSetItem", item.id, {
        timestamp: cs.appliedAt ?? cs.updatedAt,
        status: item.status.toLowerCase(),
        filePaths: [item.path, ...(item.newPath ? [item.newPath] : [])],
        quality: stats.reliable ? "authoritative" : "partial",
        summary: `${op.toUpperCase()} ${item.path}${item.newPath ? ` -> ${item.newPath}` : ""}`,
        parentId: cs.id,
        metadata: item.fileOperationId ? { fileOperationId: item.fileOperationId } : undefined,
      });

      for (const dep of asStringArray(item.dependsOn)) {
        deps.push({ from: item.path, to: dep, kind: "change_set_dependency" });
      }

      // Only deduplicate identical item IDs (re-delivered evidence), never unrelated operations on the same path
      const existingById = entries.find(
        (e) => e.operationId && (e.operationId === item.id || (item.fileOperationId && e.operationId === item.fileOperationId))
      );
      if (existingById) {
        duplicateHistoryEntriesDeduped += 1;
        if (!existingById.evidenceIds.includes(evId)) existingById.evidenceIds.push(evId);
        continue;
      }

      const matchingFop = item.fileOperationId
        ? input.fileOperations.find((f) => f.id === item.fileOperationId)
        : null;
      const mergedStats = stats.reliable ? stats : matchingFop ? readDiffStats(matchingFop.diffStats) : stats;

      entries.push({
        path: item.path,
        newPath: item.newPath,
        operation: op,
        origin: matchingFop ? "both" : "change_set",
        originId: cs.id,
        operationId: item.fileOperationId ?? item.id,
        changeSetId: cs.id,
        executionId: cs.executionId,
        status: item.status.toLowerCase(),
        additions: mergedStats.additions,
        deletions: mergedStats.deletions,
        statsReliable: mergedStats.reliable,
        sensitive: isSensitiveReviewPath(item.path) || (item.newPath ? isSensitiveReviewPath(item.newPath) : false),
        module: moduleFromPath(item.path),
        evidenceIds: [evId],
        hashReconciliation:
          matchingFop?.newFingerprint || matchingFop?.previousFingerprint ? "verified" : "unavailable",
        provenanceDetail: matchingFop
          ? `Linked ChangeSet ${cs.id} and FileOperation ${matchingFop.id}`
          : `ChangeSet ${cs.id}`,
      });
    }
  }

  // Chronological hash reconciliation & file operation tracking
  const sortedFileOps = input.fileOperations
    .slice()
    .sort((a, b) => parseMs(a.createdAt) - parseMs(b.createdAt));
  const lastFingerprintByPath = new Map<string, string>();
  const seenFileOpIds = new Set<string>();

  for (const fop of sortedFileOps) {
    // Track chronological hash continuity even for linked operations
    if (fop.previousFingerprint && lastFingerprintByPath.has(fop.path)) {
      const priorFp = lastFingerprintByPath.get(fop.path)!;
      if (priorFp !== fop.previousFingerprint) {
        hashMismatches.push({
          path: fop.path,
          expectedFingerprint: priorFp,
          actualFingerprint: fop.previousFingerprint,
          reason: `FileOperation ${fop.id} expected previous hash ${fop.previousFingerprint.slice(0, 10)}, but prior operation left ${priorFp.slice(0, 10)}.`,
        });
      }
    }
    if (fop.newFingerprint) {
      lastFingerprintByPath.set(fop.newPath ?? fop.path, fop.newFingerprint);
    }

    // Deduplicate only by authoritative ID link (duplicate event delivery or explicit FK link)
    const meta = asRecord(fop.metadata);
    const metaChangeSetItemId = typeof meta?.changeSetItemId === "string" ? meta.changeSetItemId : null;
    if (seenFileOpIds.has(fop.id) || linkedFileOpIds.has(fop.id) || (metaChangeSetItemId && linkedChangeSetItemIds.has(metaChangeSetItemId))) {
      duplicateHistoryEntriesDeduped += 1;
      continue;
    }
    seenFileOpIds.add(fop.id);

    const op = normalizeChangeOp(fop.operation);
    const stats = readDiffStats(fop.diffStats);
    const evId = addEvidence("file_mutation", "stage_5", "FileOperationRecord", fop.id, {
      timestamp: fop.createdAt,
      status: fop.status.toLowerCase(),
      filePaths: [fop.path, ...(fop.newPath ? [fop.newPath] : [])],
      quality: stats.reliable ? "authoritative" : "partial",
      summary: `${op.toUpperCase()} ${fop.path}${fop.newPath ? ` -> ${fop.newPath}` : ""}`,
      parentId: fop.planId,
    });

    const originMeta = typeof meta?.origin === "string" ? meta.origin : null;
    const origin: EngineeringChangeEntry["origin"] = fop.planId
      ? "file_operation"
      : originMeta === "change_set"
        ? "change_set"
        : "unknown";
    const hasMismatch = hashMismatches.some((m) => m.path === fop.path);

    entries.push({
      path: fop.path,
      newPath: fop.newPath,
      operation: op,
      origin,
      originId: fop.planId ?? fop.id,
      operationId: fop.id,
      changeSetId: typeof meta?.changeSetId === "string" ? meta.changeSetId : null,
      executionId: typeof meta?.executionId === "string" ? meta.executionId : null,
      status: fop.status.toLowerCase(),
      additions: stats.additions,
      deletions: stats.deletions,
      statsReliable: stats.reliable,
      sensitive: isSensitiveReviewPath(fop.path) || (fop.newPath ? isSensitiveReviewPath(fop.newPath) : false),
      module: moduleFromPath(fop.path),
      evidenceIds: [evId],
      hashReconciliation: hasMismatch
        ? "mismatch"
        : fop.newFingerprint || fop.previousFingerprint
          ? "verified"
          : "unavailable",
      provenanceDetail: fop.planId
        ? `FileOperation ${fop.id} linked to Plan ${fop.planId}`
        : `FileOperation ${fop.id} has no linked Change Set or Plan`,
    });
  }

  // Classify per-file lifecycle (distinguish CREATE followed by MODIFY)
  const opsByPath = new Map<string, Set<EngineeringChangeEntry["operation"]>>();
  for (const e of entries) {
    const s = opsByPath.get(e.path) ?? new Set();
    s.add(e.operation);
    opsByPath.set(e.path, s);
  }
  const createdThenModifiedPaths: string[] = [];
  for (const [p, ops] of opsByPath.entries()) {
    if (ops.has("create") && ops.has("modify")) {
      createdThenModifiedPaths.push(p);
    }
  }
  for (const e of entries) {
    const ops = opsByPath.get(e.path);
    if (ops?.has("create") && ops.has("modify")) {
      e.lifecycle = "created_then_modified";
    } else if (e.operation === "create") {
      e.lifecycle = "created";
    } else if (e.operation === "modify") {
      e.lifecycle = "modified";
    } else if (e.operation === "delete") {
      e.lifecycle = "deleted";
    } else if (e.operation === "rename") {
      e.lifecycle = "renamed";
    } else {
      e.lifecycle = "directory_changed";
    }
  }

  const createdSet = new Set(entries.filter((e) => e.operation === "create").map((e) => e.path));
  const filesCreated = Array.from(createdSet);
  const filesModified = Array.from(
    new Set(
      entries
        .filter((e) => e.operation === "modify" && !createdSet.has(e.path))
        .map((e) => e.path)
    )
  );
  const filesDeleted = Array.from(new Set(entries.filter((e) => e.operation === "delete").map((e) => e.path)));
  const filesRenamed = entries
    .filter((e) => e.operation === "rename" && e.newPath)
    .map((e) => ({ from: e.path, to: e.newPath! }));
  const uniqueRenamedSources = new Set(filesRenamed.map((r) => r.from));
  const directoriesChanged = Array.from(
    new Set(
      entries
        .filter((e) => e.operation === "create_directory" || e.operation === "rename_directory")
        .map((e) => e.path)
    )
  );
  const uniqueFinalFilePaths = new Set([
    ...filesCreated,
    ...filesModified,
    ...filesDeleted,
    ...uniqueRenamedSources,
  ]);
  const sensitivePaths = Array.from(new Set(entries.filter((e) => e.sensitive).map((e) => e.path)));
  const unknownOriginPaths = Array.from(new Set(entries.filter((e) => e.origin === "unknown").map((e) => e.path)));
  const affectedModules = Array.from(new Set(entries.map((e) => e.module)));
  const diffStatsComplete = entries.length > 0 && entries.every((e) => e.statsReliable);
  const reliableEntries = entries.filter((e) => e.statsReliable);
  const totalAdditions =
    reliableEntries.length > 0 ? reliableEntries.reduce((s, e) => s + (e.additions ?? 0), 0) : null;
  const totalDeletions =
    reliableEntries.length > 0 ? reliableEntries.reduce((s, e) => s + (e.deletions ?? 0), 0) : null;

  if (entries.length > 0 && !diffStatsComplete) {
    limitations.push("Diff line statistics are incomplete for one or more changed files.");
  }
  if (unknownOriginPaths.length > 0) {
    limitations.push(`${unknownOriginPaths.length} changed file(s) lack originating Change Set or plan attribution.`);
  }
  if (hashMismatches.length > 0) {
    limitations.push(`${hashMismatches.length} file hash mismatch(es) detected across sequential operations.`);
  }

  let riskClassification: EngineeringChangeSummary["riskClassification"] = "low";
  if (sensitivePaths.length > 0 && filesDeleted.length > 0) riskClassification = "critical";
  else if (sensitivePaths.length > 0 || uniqueFinalFilePaths.size >= 15) riskClassification = "high";
  else if (uniqueFinalFilePaths.size >= 5 || filesDeleted.length > 0) riskClassification = "medium";

  const changeSummary: EngineeringChangeSummary = {
    filesCreated,
    filesModified,
    filesDeleted,
    filesRenamed,
    directoriesChanged,
    totalFilesChanged: uniqueFinalFilePaths.size,
    totalOperations: entries.length,
    totalAdditions,
    totalDeletions,
    diffStatsComplete,
    affectedModules,
    dependencyRelationships: deps,
    architecturalImpact: Array.from(archImpact),
    riskClassification,
    sensitivePaths,
    unresolvedImpactWarnings: Array.from(new Set(unresolvedImpactWarnings)),
    unknownOriginPaths,
    createdThenModifiedPaths,
    hashMismatches,
    duplicateHistoryEntriesDeduped,
    entries,
  };

  // --- 3. Review & Approval Audit (with active vs historical/superseded reconciliation) ---
  const reviewerDecisions: ReviewDecisionEntry[] = [];
  const historicalDecisions: ReviewDecisionEntry[] = [];
  const supersededDecisions: ReviewDecisionEntry[] = [];
  const unassociatedDecisions: ReviewDecisionEntry[] = [];
  const activeRejectionSources: string[] = [];
  const approvalTimestamps: string[] = [];
  const rejectionReasons: string[] = [];
  const skippedDecisions: ReviewDecisionEntry[] = [];
  const pendingApprovals: ReviewDecisionEntry[] = [];
  const missingRequiredDecisions: string[] = [];
  const reviewNotes: string[] = [];

  let totalComments = 0;
  let unresolvedComments = 0;
  let resolvedComments = 0;
  let outdatedComments = 0;
  let blockingUnresolved = 0;

  // Determine plan supersession (requires explicit lineage or higher version of same title in same project)
  // An unrelated newer approved plan MUST NOT automatically supersede an older rejected plan.
  const supersededPlanBy = new Map<string, string>();
  const plansByTimeDesc = input.plans
    .slice()
    .sort((a, b) => parseMs(b.updatedAt || b.createdAt) - parseMs(a.updatedAt || a.createdAt));
  // Tracked solely to surface unassociated historical decisions honestly (never used to auto-supersede rejected plans/CS)
  const newestApprovedPlan =
    plansByTimeDesc.find((p) => isApprovedLikePlanStatus(p.status)) ?? null;

  for (const plan of input.plans) {
    // 1. Explicit child lineage within the same project
    const child = plansByTimeDesc.find(
      (other) =>
        other.id !== plan.id &&
        other.projectId === plan.projectId &&
        other.parentPlanId === plan.id
    );
    if (child) {
      supersededPlanBy.set(plan.id, child.id);
      continue;
    }
    // 2. Higher version of the same normalized title within the same project
    const titleKey = normalizeTitleKey(plan.title);
    const newerVersion = plansByTimeDesc.find(
      (other) =>
        other.id !== plan.id &&
        other.projectId === plan.projectId &&
        normalizeTitleKey(other.title) === titleKey &&
        (other.version > plan.version ||
          (other.version === plan.version && parseMs(other.createdAt) > parseMs(plan.createdAt)))
    );
    if (newerVersion) {
      supersededPlanBy.set(plan.id, newerVersion.id);
      continue;
    }
  }

  // Determine Change Set supersession (requires established workflow relationship in same project)
  // Unrelated newer approved Change Sets MUST NOT automatically supersede older rejected Change Sets.
  const supersededChangeSetBy = new Map<string, string>();
  const csByTimeDesc = input.changeSets
    .slice()
    .sort((a, b) => parseMs(b.updatedAt || b.createdAt) - parseMs(a.updatedAt || a.createdAt));
  const newestApprovedCs =
    csByTimeDesc.find((cs) => isApprovedLikeChangeSetStatus(cs.status)) ?? null;

  for (const cs of input.changeSets) {
    if (cs.status !== "REJECTED") continue;
    const csSupersedingPlanId = cs.planId ? supersededPlanBy.get(cs.planId) : undefined;
    const sameWorkflowNewer = csByTimeDesc.find(
      (other) =>
        other.id !== cs.id &&
        other.projectId === cs.projectId &&
        isApprovedLikeChangeSetStatus(other.status) &&
        parseMs(other.approvedAt || other.updatedAt || other.createdAt) >=
          parseMs(cs.rejectedAt || cs.updatedAt || cs.createdAt) &&
        ((cs.planId && other.planId === cs.planId) ||
          (csSupersedingPlanId && other.planId === csSupersedingPlanId) ||
          (cs.executionId && other.executionId === cs.executionId) ||
          normalizeTitleKey(other.title) === normalizeTitleKey(cs.title))
    );
    if (sameWorkflowNewer) {
      supersededChangeSetBy.set(cs.id, sameWorkflowNewer.id);
    }
  }

  // Determine historical executions superseded by a related newer approved execution in the same project
  const execsByTimeDesc = input.executions
    .slice()
    .sort((a, b) => parseMs(b.updatedAt || b.createdAt) - parseMs(a.updatedAt || a.createdAt));
  const activeExecutionIds = new Set<string>();
  const historicalExecutionIds = new Set<string>();
  for (const exec of execsByTimeDesc) {
    const linkedToSupersededPlan = Boolean(exec.planId && supersededPlanBy.has(exec.planId));
    const hasRejection = (exec.approvals ?? []).some((a) => a.decision === "REJECTED");
    const relatedApprovedExec = execsByTimeDesc.find(
      (other) =>
        other.id !== exec.id &&
        other.projectId === exec.projectId &&
        parseMs(other.createdAt) > parseMs(exec.createdAt) &&
        (other.approvals ?? []).some((a) => a.decision === "APPROVED") &&
        Boolean(
          exec.planId &&
            (other.planId === exec.planId ||
              other.planId === supersededPlanBy.get(exec.planId))
        )
    );
    if (linkedToSupersededPlan || (hasRejection && Boolean(relatedApprovedExec))) {
      historicalExecutionIds.add(exec.id);
    } else {
      activeExecutionIds.add(exec.id);
    }
  }

  const activePlanIds = new Set(
    input.plans.filter((p) => !supersededPlanBy.has(p.id)).map((p) => p.id)
  );
  const activeChangeSetIds = new Set(
    input.changeSets.filter((cs) => !supersededChangeSetBy.has(cs.id)).map((cs) => cs.id)
  );

  for (const cs of input.changeSets) {
    const csSupersededBy = supersededChangeSetBy.get(cs.id) ?? null;
    const csIsSuperseded = Boolean(csSupersededBy);

    for (const r of cs.reviews ?? []) {
      const evId = addEvidence("code_review", "stage_10_4", "ChangeSetReview", r.id, {
        timestamp: r.createdAt,
        status: r.decision.toLowerCase(),
        summary: `Review ${r.decision}${r.isStale ? " (stale)" : ""}${csIsSuperseded ? " (superseded)" : ""}: ${r.summary || "No summary"}`,
        parentId: cs.id,
        quality: r.isStale || csIsSuperseded ? "partial" : "authoritative",
      });
      const scopeStatus: ReviewDecisionEntry["scopeStatus"] = csIsSuperseded
        ? "superseded"
        : r.isStale
          ? "historical"
          : "active";
      const entry: ReviewDecisionEntry = {
        id: r.id,
        kind: "change_set_review",
        title: `ChangeSet v${r.changeSetVersion} review`,
        status: r.decision.toLowerCase(),
        actorUserId: r.reviewerUserId,
        timestamp: r.createdAt,
        note: r.summary ? redactReviewText(r.summary) : null,
        isStale: r.isStale || csIsSuperseded,
        evidenceId: evId,
        scopeStatus,
        supersededById: csSupersededBy,
        relatedChangeSetId: cs.id,
        relatedPlanId: cs.planId,
        relatedExecutionId: cs.executionId,
      };
      reviewerDecisions.push(entry);
      if (csIsSuperseded) {
        supersededDecisions.push(entry);
      } else if (r.isStale) {
        historicalDecisions.push(entry);
      } else {
        if (r.decision === "APPROVED") approvalTimestamps.push(r.createdAt);
        if (r.decision === "REJECTED") {
          activeRejectionSources.push(`change_set_review:${r.id}`);
          if (r.summary) rejectionReasons.push(redactReviewText(r.summary));
        }
      }
    }

    if (csIsSuperseded) {
      reviewNotes.push(
        `Historical rejected ChangeSet "${cs.title}" (${cs.id}) was superseded by ${csSupersededBy}.`
      );
    } else if (cs.status === "AWAITING_APPROVAL") {
      const evId = addEvidence("approval_or_rejection", "stage_10_3", "ChangeSet", cs.id, {
        timestamp: cs.updatedAt,
        status: "pending",
        summary: `ChangeSet "${cs.title}" is awaiting approval (not approved).`,
      });
      pendingApprovals.push({
        id: cs.id,
        kind: "change_set_review",
        title: `ChangeSet approval: ${cs.title}`,
        status: "pending",
        actorUserId: null,
        timestamp: cs.updatedAt,
        note: "Approval requested but not yet granted.",
        isStale: false,
        evidenceId: evId,
        scopeStatus: "active",
        relatedChangeSetId: cs.id,
      });
    } else if (cs.status === "REJECTED") {
      activeRejectionSources.push(`change_set:${cs.id}`);
      if (cs.rejectionReason) rejectionReasons.push(redactReviewText(cs.rejectionReason));
    } else if (cs.approvedAt && !(cs.reviews ?? []).some((r) => r.decision === "APPROVED" && !r.isStale)) {
      approvalTimestamps.push(cs.approvedAt);
    }

    for (const cm of cs.reviewComments ?? []) {
      totalComments += 1;
      if (cm.isOutdated || csIsSuperseded) {
        outdatedComments += 1;
      } else if (cm.isResolved) {
        resolvedComments += 1;
      } else {
        unresolvedComments += 1;
        if (/\b(?:block|blocker|critical|security|must fix|bug|unsafe)\b/i.test(cm.body)) {
          blockingUnresolved += 1;
        }
      }
    }
  }

  for (const plan of input.plans) {
    const supersededBy = supersededPlanBy.get(plan.id) ?? null;
    const isSuperseded = Boolean(supersededBy);

    if (plan.status === "APPROVED" && plan.approvedAt) {
      const evId = addEvidence("approval_or_rejection", "stage_10_2", "AgentTaskPlan", plan.id, {
        timestamp: plan.approvedAt,
        status: "approved",
        summary: `Plan "${plan.title}" (v${plan.version}) approved${isSuperseded ? ` (superseded by ${supersededBy})` : ""}.`,
        quality: isSuperseded ? "partial" : "authoritative",
      });
      const entry: ReviewDecisionEntry = {
        id: plan.id,
        kind: "plan_approval",
        title: `Plan approval: ${plan.title}`,
        status: "approved",
        actorUserId: plan.approvedByUserId ?? null,
        timestamp: plan.approvedAt,
        note: null,
        isStale: isSuperseded,
        evidenceId: evId,
        scopeStatus: isSuperseded ? "superseded" : "active",
        supersededById: supersededBy,
        relatedPlanId: plan.id,
      };
      reviewerDecisions.push(entry);
      if (isSuperseded) {
        supersededDecisions.push(entry);
      } else {
        approvalTimestamps.push(plan.approvedAt);
      }
    } else if (plan.status === "REJECTED") {
      const evId = addEvidence("approval_or_rejection", "stage_10_2", "AgentTaskPlan", plan.id, {
        timestamp: plan.rejectedAt ?? plan.updatedAt,
        status: "rejected",
        summary: `Plan "${plan.title}" (v${plan.version}) rejected${isSuperseded ? ` (superseded by ${supersededBy})` : ""}.`,
        quality: isSuperseded ? "partial" : "authoritative",
      });
      const entry: ReviewDecisionEntry = {
        id: plan.id,
        kind: "plan_approval",
        title: `Plan rejection: ${plan.title}`,
        status: "rejected",
        actorUserId: null,
        timestamp: plan.rejectedAt ?? plan.updatedAt,
        note: plan.rejectionReason ? redactReviewText(plan.rejectionReason) : null,
        isStale: isSuperseded,
        evidenceId: evId,
        scopeStatus: isSuperseded ? "superseded" : "active",
        supersededById: supersededBy,
        relatedPlanId: plan.id,
      };
      reviewerDecisions.push(entry);
      if (isSuperseded) {
        supersededDecisions.push(entry);
        reviewNotes.push(
          `Historical rejected plan "${plan.title}" (v${plan.version}, ${plan.id}) was superseded by newer plan ${supersededBy} and does not block current readiness.`
        );
      } else {
        activeRejectionSources.push(`plan:${plan.id}`);
        if (plan.rejectionReason) rejectionReasons.push(redactReviewText(plan.rejectionReason));
      }
    } else if (plan.status === "AWAITING_REVIEW") {
      if (isSuperseded) {
        reviewNotes.push(
          `Older awaiting-review plan "${plan.title}" (v${plan.version}, ${plan.id}) was superseded by ${supersededBy}.`
        );
      } else {
        const evId = addEvidence("approval_or_rejection", "stage_10_2", "AgentTaskPlan", plan.id, {
          timestamp: plan.updatedAt,
          status: "pending",
          summary: `Plan "${plan.title}" awaiting review.`,
        });
        pendingApprovals.push({
          id: plan.id,
          kind: "plan_approval",
          title: `Plan review: ${plan.title}`,
          status: "pending",
          actorUserId: null,
          timestamp: plan.updatedAt,
          note: null,
          isStale: false,
          evidenceId: evId,
          scopeStatus: "active",
          relatedPlanId: plan.id,
        });
      }
    }
  }

  for (const dec of input.decisions) {
    const evId = makeEvidenceId("user_decision", "stage_8_2", dec.id);
    let scopeStatus: ReviewDecisionEntry["scopeStatus"] = "active";
    let supersededById: string | null = null;

    if (dec.planId && supersededPlanBy.has(dec.planId)) {
      scopeStatus = "superseded";
      supersededById = supersededPlanBy.get(dec.planId) ?? null;
    } else if (dec.executionId && historicalExecutionIds.has(dec.executionId)) {
      scopeStatus = "historical";
    } else if (!dec.planId && !dec.executionId && (activePlanIds.size > 0 || activeChangeSetIds.size > 0 || activeExecutionIds.size > 0)) {
      // Check whether the decision explicitly belongs to no plan or execution in a multi-workflow report
      const hasNewerApprovedWorkflow = Boolean(newestApprovedPlan || newestApprovedCs);
      if (dec.status === "REJECTED" && hasNewerApprovedWorkflow) {
        const decMs = parseMs(dec.submittedAt ?? dec.updatedAt ?? dec.createdAt);
        const latestApprovedMs = Math.max(
          parseMs(newestApprovedPlan?.approvedAt ?? newestApprovedPlan?.updatedAt),
          parseMs(newestApprovedCs?.approvedAt ?? newestApprovedCs?.updatedAt)
        );
        if (latestApprovedMs > decMs) {
          scopeStatus = "unassociated";
        }
      }
    }

    const entry: ReviewDecisionEntry = {
      id: dec.id,
      kind: "agent_decision",
      title: dec.title,
      status: dec.status.toLowerCase(),
      actorUserId: null,
      timestamp: dec.submittedAt ?? dec.updatedAt,
      note: dec.userResponse ? redactReviewText(dec.userResponse) : null,
      isStale: scopeStatus === "superseded" || scopeStatus === "historical",
      evidenceId: evId,
      scopeStatus,
      supersededById,
      relatedPlanId: dec.planId,
      relatedExecutionId: dec.executionId,
    };
    reviewerDecisions.push(entry);

    if (scopeStatus === "superseded") {
      supersededDecisions.push(entry);
      continue;
    }
    if (scopeStatus === "historical") {
      historicalDecisions.push(entry);
      continue;
    }
    if (scopeStatus === "unassociated") {
      unassociatedDecisions.push(entry);
      reviewNotes.push(
        `Historical decision "${dec.title}" (${dec.id}, ${dec.status.toLowerCase()}) has no explicit plan or execution relationship to the current approved workflow.`
      );
      limitations.push(
        `Decision "${dec.title}" (${dec.id}) lacks explicit workflow linkage; preserved for audit review.`
      );
      continue;
    }

    if (dec.status === "SKIPPED") {
      skippedDecisions.push(entry);
      if (dec.decisionType === "APPROVAL") {
        missingRequiredDecisions.push(`Required approval decision "${dec.title}" was skipped (not accepted).`);
      }
    } else if (dec.status === "PENDING") {
      pendingApprovals.push(entry);
    } else if (dec.status === "REJECTED") {
      activeRejectionSources.push(`agent_decision:${dec.id}`);
      rejectionReasons.push(entry.note || `Decision "${dec.title}" was rejected.`);
    }
  }

  for (const exec of input.executions) {
    const execIsHistorical = historicalExecutionIds.has(exec.id);
    for (const appr of exec.approvals ?? []) {
      const evId = makeEvidenceId("approval_or_rejection", "stage_8", appr.id);
      if (execIsHistorical) {
        historicalDecisions.push({
          id: appr.id,
          kind: "execution_approval",
          title: appr.title,
          status: appr.decision.toLowerCase(),
          actorUserId: appr.decidedByUserId,
          timestamp: appr.decidedAt ?? appr.createdAt,
          note: appr.decisionNote ? redactReviewText(appr.decisionNote) : appr.reason,
          isStale: true,
          evidenceId: evId,
          scopeStatus: "historical",
          relatedExecutionId: exec.id,
          relatedPlanId: exec.planId,
        });
        continue;
      }
      if (appr.decision === "PENDING") {
        pendingApprovals.push({
          id: appr.id,
          kind: "execution_approval",
          title: appr.title,
          status: "pending",
          actorUserId: null,
          timestamp: appr.createdAt,
          note: appr.reason,
          isStale: false,
          evidenceId: evId,
          scopeStatus: "active",
          relatedExecutionId: exec.id,
          relatedPlanId: exec.planId,
        });
      } else if (appr.decision === "REJECTED") {
        activeRejectionSources.push(`execution_approval:${appr.id}`);
        rejectionReasons.push(appr.decisionNote ? redactReviewText(appr.decisionNote) : appr.title);
      } else if (appr.decision === "APPROVED" && appr.decidedAt) {
        approvalTimestamps.push(appr.decidedAt);
      }
    }
  }

  const activeDecisions = reviewerDecisions.filter(
    (d) => d.scopeStatus !== "superseded" && d.scopeStatus !== "historical" && d.scopeStatus !== "unassociated" && !d.isStale
  );
  const hasCurrentApproval = approvalTimestamps.length > 0 && pendingApprovals.length === 0;
  const hasRejection = activeRejectionSources.length > 0;
  const hasChangesRequested = activeDecisions.some((d) => d.status === "changes_requested");

  let reviewStatus: EngineeringReviewAudit["status"] = "missing";
  if (hasRejection) reviewStatus = "rejected";
  else if (hasChangesRequested) reviewStatus = "changes_requested";
  else if (pendingApprovals.length > 0) reviewStatus = "pending";
  else if (hasCurrentApproval) reviewStatus = "approved";

  if (input.executions.some((e) => e.status === "COMPLETED") && !hasCurrentApproval) {
    reviewNotes.push("Execution completed without a current approval record; completion does not imply approval.");
  }
  if (skippedDecisions.length > 0) {
    reviewNotes.push(`${skippedDecisions.length} decision(s) were skipped and are not treated as accepted.`);
  }

  const reviewAudit: EngineeringReviewAudit = {
    status: reviewStatus,
    requiredApprovalPresent: hasCurrentApproval && missingRequiredDecisions.length === 0,
    reviewerDecisions,
    historicalDecisions,
    supersededDecisions,
    unassociatedDecisions,
    activeRejectionSources,
    comments: {
      total: totalComments,
      unresolved: unresolvedComments,
      resolved: resolvedComments,
      outdated: outdatedComments,
      blockingUnresolved,
    },
    approvalTimestamps: Array.from(new Set(approvalTimestamps)).sort(),
    rejectionReasons: Array.from(new Set(rejectionReasons)),
    skippedDecisions,
    pendingApprovals,
    missingRequiredDecisions,
    notes: reviewNotes,
  };

  // --- 4. Verification Audit ---
  const sortedRuns = input.verificationRuns
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const latestRun = sortedRuns[0] ?? null;

  const allChecks: VerificationCheckSummary[] = [];
  const newFailures: VerificationCheckSummary[] = [];
  const preExistingFailures: VerificationCheckSummary[] = [];
  const possiblyRelatedRegressions: VerificationCheckSummary[] = [];
  const unknownOriginFailures: VerificationCheckSummary[] = [];

  for (const run of sortedRuns) {
    addEvidence("verification_report", "stage_10_5", "VerificationRun", run.id, {
      timestamp: run.completedAt ?? run.updatedAt ?? run.createdAt,
      status: run.status.toLowerCase(),
      filePaths: asStringArray(run.affectedFiles),
      quality: run.baselineStatus === "available" ? "authoritative" : "partial",
      summary: `Verification run "${run.title}": ${run.status} (baseline: ${run.baselineStatus})`,
    });

    for (const chk of run.checks) {
      const fa = asRecord(chk.failureAnalysis);
      const classification = typeof fa?.classification === "string" ? fa.classification : null;
      const evId = addEvidence("verification_check", "stage_10_5", "VerificationCheckResult", chk.id, {
        timestamp: chk.createdAt,
        status: chk.status.toLowerCase(),
        summary: `${chk.name} (${chk.required ? "required" : "optional"}): ${chk.status}`,
        parentId: run.id,
        quality: chk.status === "NOT_AVAILABLE" ? "unavailable" : "authoritative",
      });
      const entry: VerificationCheckSummary = {
        checkKey: chk.checkKey,
        runId: run.id,
        name: chk.name,
        category: chk.category.toLowerCase(),
        command: chk.displayCommand,
        required: chk.required,
        status: chk.status.toLowerCase(),
        durationMs: chk.durationMs,
        exitCode: chk.exitCode,
        classification,
        reason: chk.summary || chk.errorMessage || null,
        evidenceId: evId,
      };
      allChecks.push(entry);

      if (chk.status === "FAILED" || chk.status === "TIMED_OUT") {
        if (classification === "new_failure") newFailures.push(entry);
        else if (classification === "pre_existing_failure") preExistingFailures.push(entry);
        else if (classification === "possibly_related_regression") possiblyRelatedRegressions.push(entry);
        else unknownOriginFailures.push(entry);
      }
    }
  }

  // Evaluate latest run's counts so older fixed runs don't mask current state
  const activeChecks = latestRun
    ? allChecks.filter((c) => c.runId === latestRun.id)
    : [];

  const isExecuted = (s: string) => s === "passed" || s === "failed" || s === "timed_out";
  const passedChecks = activeChecks.filter((c) => c.status === "passed").length;
  const failedChecks = activeChecks.filter((c) => c.status === "failed").length;
  const skippedChecks = activeChecks.filter((c) => c.status === "skipped").length;
  const timedOutChecks = activeChecks.filter((c) => c.status === "timed_out").length;
  const cancelledChecks = activeChecks.filter((c) => c.status === "cancelled").length;
  const unavailableChecks = activeChecks.filter((c) => c.status === "not_available").length;
  const executedChecks = activeChecks.filter((c) => isExecuted(c.status)).length;

  const reqChecks = activeChecks.filter((c) => c.required);
  const requiredChecksPassed = reqChecks.filter((c) => c.status === "passed").length;
  const requiredChecksFailed = reqChecks.filter(
    (c) => c.status === "failed" || c.status === "timed_out"
  ).length;
  const requiredChecksNotExecuted = reqChecks.filter(
    (c) => !isExecuted(c.status)
  ).length;

  const optChecks = activeChecks.filter((c) => !c.required);
  const optionalFailed = optChecks.filter(
    (c) => c.status === "failed" || c.status === "timed_out"
  ).length;

  let outcome: VerificationAuditOutcome = "missing";
  if (!latestRun || activeChecks.length === 0) {
    outcome = "missing";
  } else if (requiredChecksFailed > 0) {
    outcome = "required_failed";
  } else if (requiredChecksNotExecuted > 0) {
    outcome =
      unavailableChecks > 0 && reqChecks.every((c) => c.status === "not_available")
        ? "unavailable"
        : "required_not_executed";
  } else if (optionalFailed > 0) {
    outcome = "optional_failed";
  } else if (reqChecks.length > 0 && requiredChecksPassed === reqChecks.length) {
    outcome = "all_required_passed";
  } else if (passedChecks > 0) {
    outcome = "all_required_passed";
  } else if (unavailableChecks === activeChecks.length) {
    outcome = "unavailable";
  }

  const baselineStatus: EngineeringVerificationAudit["baselineStatus"] = latestRun
    ? latestRun.baselineStatus === "available"
      ? "available"
      : latestRun.baselineStatus === "incomplete"
        ? "incomplete"
        : "missing"
    : "unknown";
  const baselineAttributionLimited = baselineStatus !== "available";
  const baselineNotes: string[] = [];
  if (baselineStatus === "missing") {
    baselineNotes.push("No baseline verification run recorded; failures cannot be proven pre-existing.");
  } else if (baselineStatus === "incomplete") {
    baselineNotes.push("Baseline verification run is incomplete; regression attribution is limited.");
  }

  const verificationNotes: string[] = [];
  if (outcome === "missing") {
    verificationNotes.push("No Stage 10.5 verification run evidence was found for this operation.");
  } else if (outcome === "required_not_executed" || outcome === "unavailable") {
    verificationNotes.push("Required checks were skipped, cancelled, or unavailable; verification is not passed.");
  }

  const verificationAudit: EngineeringVerificationAudit = {
    outcome,
    runsCount: sortedRuns.length,
    latestRunId: latestRun?.id ?? null,
    selectedChecks: activeChecks.length,
    executedChecks,
    passedChecks,
    failedChecks,
    skippedChecks,
    timedOutChecks,
    cancelledChecks,
    unavailableChecks,
    requiredChecksTotal: reqChecks.length,
    requiredChecksPassed,
    requiredChecksFailed,
    requiredChecksNotExecuted,
    newFailures,
    preExistingFailures,
    possiblyRelatedRegressions,
    unknownOriginFailures,
    totalDurationMs: latestRun?.durationMs ?? null,
    baselineStatus,
    baselineAttributionLimited,
    baselineNotes,
    checks: activeChecks,
    notes: verificationNotes,
  };

  // --- 5. Recovery Audit ---
  const recoveryRunById = new Map(input.verificationRuns.map((v) => [v.id, v]));
  const recoverySummaries: RecoveryRunSummaryEntry[] = [];
  const filesRestored = new Set<string>();
  const filesNotRestored = new Set<string>();
  const recoveryConflicts: EngineeringRecoveryAudit["conflicts"] = [];
  const failedRecoveryOps: EngineeringRecoveryAudit["failedOperations"] = [];
  const interruptedOps: string[] = [];
  const reconciliationOutcomes: string[] = [];
  const recoveryApprovals: EngineeringRecoveryAudit["recoveryApprovals"] = [];
  const dataLossRisks: string[] = [];
  const recoveryNotes: string[] = [];

  for (const r of input.recoveryRuns) {
    const evId = addEvidence("recovery_operation", "stage_10_6", "RecoveryRun", r.id, {
      timestamp: r.completedAt ?? r.updatedAt ?? r.createdAt,
      status: r.status.toLowerCase(),
      filePaths: r.items.map((i) => i.path),
      summary: `Recovery "${r.title}" (${r.reason}): ${r.status}`,
      parentId: r.changeSetId ?? r.executionId,
    });

    for (const ev of r.events ?? []) {
      addEvidence("recovery_event", "stage_10_6", "RecoveryEvent", ev.id, {
        timestamp: ev.createdAt,
        status: ev.type,
        summary: `Recovery event #${ev.seq}: ${ev.type}${ev.itemKey ? ` (${ev.itemKey})` : ""}`,
        parentId: r.id,
      });
      if (ev.type.includes("reconcil")) {
        reconciliationOutcomes.push(`${r.id}: ${ev.type}`);
      }
    }

    let itemsRestored = 0;
    let itemsNotRestored = 0;
    let conflictsCount = 0;
    let failedCount = 0;
    let interrupted = r.reason === "PROCESS_INTERRUPTION" || r.reason === "INTERRUPTED_EXECUTION";

    for (const item of r.items) {
      if (item.status === "RECOVERED") {
        itemsRestored += 1;
        filesRestored.add(item.path);
      } else if (item.status === "CONFLICT") {
        itemsNotRestored += 1;
        conflictsCount += 1;
        filesNotRestored.add(item.path);
        const list = Array.isArray(item.conflicts) ? item.conflicts : [];
        if (list.length === 0) {
          recoveryConflicts.push({
            path: item.path,
            code: "CONFLICT",
            message: item.errorMessage || "Unresolved recovery conflict.",
            recoveryRunId: r.id,
          });
        } else {
          for (const c of list) {
            const rec = asRecord(c);
            recoveryConflicts.push({
              path: item.path,
              code: typeof rec?.code === "string" ? rec.code : "CONFLICT",
              message: typeof rec?.message === "string" ? rec.message : "Unresolved recovery conflict.",
              recoveryRunId: r.id,
            });
          }
        }
      } else if (item.status === "FAILED" || item.status === "UNCERTAIN") {
        itemsNotRestored += 1;
        failedCount += 1;
        filesNotRestored.add(item.path);
        if (item.status === "UNCERTAIN") interrupted = true;
        failedRecoveryOps.push({
          path: item.path,
          recoveryRunId: r.id,
          message: item.errorMessage || `Recovery item ended in ${item.status}.`,
        });
      } else if (item.status === "SKIPPED" || item.status === "PENDING" || item.status === "RUNNING") {
        itemsNotRestored += 1;
        filesNotRestored.add(item.path);
      }
      if (!item.snapshotAvailable || item.snapshotTruncated) {
        dataLossRisks.push(`Snapshot unavailable or truncated for ${item.path} in recovery ${r.id}.`);
      }
    }

    if (interrupted) {
      interruptedOps.push(`${r.title} (${r.id})`);
    }

    const postRun = r.postVerificationRunId ? recoveryRunById.get(r.postVerificationRunId) ?? null : null;
    const outcomeRec = asRecord(r.verificationOutcome);
    const postStatus = postRun
      ? postRun.status.toLowerCase()
      : typeof outcomeRec?.status === "string"
        ? outcomeRec.status.toLowerCase()
        : null;

    if (postRun) {
      addEvidence("recovery_verification", "stage_10_6", "VerificationRun", postRun.id, {
        timestamp: postRun.completedAt ?? postRun.updatedAt,
        status: postRun.status.toLowerCase(),
        summary: `Post-recovery verification: ${postRun.status}`,
        parentId: r.id,
      });
    }

    const approvalStatus: RecoveryRunSummaryEntry["approvalStatus"] =
      r.approvalLevel === "NONE"
        ? "not_required"
        : r.approvalLevel === "BLOCKED"
          ? "blocked"
          : r.approvedAt
            ? "approved"
            : "pending";
    recoveryApprovals.push({
      recoveryRunId: r.id,
      approved: Boolean(r.approvedAt) || r.approvalLevel === "NONE",
      approvedAt: r.approvedAt,
    });

    recoverySummaries.push({
      id: r.id,
      status: r.status.toLowerCase(),
      reason: r.reason.toLowerCase(),
      targetType: r.targetType.toLowerCase(),
      targetId: r.targetId,
      riskLevel: r.riskLevel.toLowerCase(),
      approvalStatus,
      itemsRestored,
      itemsNotRestored,
      conflictsCount,
      failedCount,
      interrupted,
      postVerificationRunId: r.postVerificationRunId,
      postVerificationStatus: postStatus,
      reconciliationOutcome: reconciliationOutcomes.length > 0 ? "reconciled" : null,
      evidenceId: evId,
    });
  }

  const recoveryRequired = input.recoveryRuns.length > 0;
  const partialRecovery = input.recoveryRuns.some((r) => r.status === "PARTIALLY_RECOVERED");
  const hasUnresolvedConflicts =
    recoveryConflicts.length > 0 || input.recoveryRuns.some((r) => r.status === "CONFLICT");
  const hasFailedRecovery =
    failedRecoveryOps.length > 0 || input.recoveryRuns.some((r) => r.status === "FAILED");
  const hasInterruptedRecovery = interruptedOps.length > 0;

  let postRecoveryVerificationStatus: EngineeringRecoveryAudit["postRecoveryVerificationStatus"] =
    "not_applicable";
  if (recoveryRequired) {
    const statuses = recoverySummaries.map((s) => s.postVerificationStatus);
    if (statuses.some((s) => s === "failed" || s === "timed_out")) {
      postRecoveryVerificationStatus = "failed";
    } else if (statuses.some((s) => s === "running" || s === "pending")) {
      postRecoveryVerificationStatus = "pending";
    } else if (statuses.length > 0 && statuses.every((s) => s === "passed")) {
      postRecoveryVerificationStatus = "passed";
    } else {
      postRecoveryVerificationStatus = "missing";
    }
    if (partialRecovery) {
      recoveryNotes.push("Recovery completed only partially; some files were not restored.");
    }
    if (postRecoveryVerificationStatus !== "passed") {
      recoveryNotes.push(
        `Successful recovery is distinct from post-recovery verification (currently: ${postRecoveryVerificationStatus}).`
      );
    }
  }

  const recoveryAudit: EngineeringRecoveryAudit = {
    recoveryRequired,
    recoveryCount: input.recoveryRuns.length,
    partialRecovery,
    hasUnresolvedConflicts,
    hasFailedRecovery,
    hasInterruptedRecovery,
    postRecoveryVerificationStatus,
    reasons: Array.from(new Set(input.recoveryRuns.map((r) => r.reason.toLowerCase()))),
    originalOperations: Array.from(
      new Set(input.recoveryRuns.map((r) => `${r.targetType.toLowerCase()}:${r.targetId ?? "unknown"}`))
    ),
    recoveryPlans: input.recoveryRuns.map((r) => `${r.title} (${r.status.toLowerCase()})`),
    filesRestored: Array.from(filesRestored),
    filesNotRestored: Array.from(filesNotRestored),
    conflicts: recoveryConflicts,
    failedOperations: failedRecoveryOps,
    interruptedOperations: interruptedOps,
    reconciliationOutcomes,
    recoveryApprovals,
    dataLossRisks: Array.from(new Set(dataLossRisks)),
    runs: recoverySummaries,
    notes: recoveryNotes,
  };

  // --- 6. Security Findings ---
  const securityFindings: EngineeringSecurityFinding[] = [];
  if (changeSummary.sensitivePaths.length > 0) {
    const evId = addEvidence("security_finding", "stage_10_7", "EngineeringReport", projectId, {
      timestamp: new Date().toISOString(),
      status: "flagged",
      filePaths: changeSummary.sensitivePaths,
      summary: `Sensitive paths modified: ${changeSummary.sensitivePaths.join(", ")}`,
    });
    securityFindings.push({
      id: `sec_sensitive_${changeSummary.sensitivePaths.length}`,
      severity: "high",
      code: "SENSITIVE_PATH_MODIFIED",
      message: `${changeSummary.sensitivePaths.length} sensitive path(s) were involved in this operation.`,
      paths: changeSummary.sensitivePaths,
      status: reviewAudit.requiredApprovalPresent ? "mitigated" : "open",
      evidenceId: evId,
    });
    if (verificationAudit.outcome === "missing" || verificationAudit.outcome === "unavailable") {
      securityFindings.push({
        id: "sec_missing_verification",
        severity: "high",
        code: "SENSITIVE_CHANGE_UNVERIFIED",
        message: "Security-sensitive changes lack authoritative verification evidence.",
        paths: changeSummary.sensitivePaths,
        status: "missing_evidence",
        evidenceId: evId,
      });
    }
  }

  for (const chk of activeChecks.filter(
    (c) => c.category === "security" && (c.status === "failed" || c.status === "timed_out")
  )) {
    securityFindings.push({
      id: `sec_chk_${chk.checkKey}`,
      severity: "critical",
      code: "SECURITY_CHECK_FAILED",
      message: `Security verification check "${chk.name}" ${chk.status}.`,
      paths: [],
      status: "open",
      evidenceId: chk.evidenceId,
    });
  }

  // --- 7. Executive Summary Answering All 12 Questions ---
  const primaryExec = input.executions[0] ?? null;
  const primaryPlan = input.plans[0] ?? null;
  const primaryCs = input.changeSets[0] ?? null;

  const incompleteItems: string[] = [];
  if (verificationAudit.outcome === "missing") incompleteItems.push("Verification has not been run.");
  if (verificationAudit.requiredChecksNotExecuted > 0) {
    incompleteItems.push(`${verificationAudit.requiredChecksNotExecuted} required verification check(s) not executed.`);
  }
  if (reviewAudit.pendingApprovals.length > 0) {
    incompleteItems.push(`${reviewAudit.pendingApprovals.length} approval(s) still pending.`);
  }
  if (recoveryAudit.partialRecovery) incompleteItems.push("Recovery was only partial.");
  if (recoveryAudit.hasUnresolvedConflicts) incompleteItems.push("Unresolved recovery conflicts remain.");
  if (changeSummary.unknownOriginPaths.length > 0) {
    incompleteItems.push(`${changeSummary.unknownOriginPaths.length} file change(s) lack source attribution.`);
  }

  const evidenceSignals = [
    input.plans.length > 0 || input.executions.length > 0,
    input.changeSets.length > 0 || input.fileOperations.length > 0,
    reviewAudit.reviewerDecisions.length > 0,
    verificationAudit.runsCount > 0,
  ];
  const evidenceCompletenessRatio = Number(
    (evidenceSignals.filter(Boolean).length / evidenceSignals.length).toFixed(2)
  );

  const summary: EngineeringReportSummary = {
    request: primaryExec?.request ?? primaryPlan?.title ?? primaryCs?.title ?? `Engineering review for ${input.project.name}`,
    plannedObjective: primaryPlan?.objective ?? primaryExec?.objective ?? primaryCs?.description ?? "No explicit plan objective recorded.",
    operationType: input.operationType,
    scopeLabel: primaryCs?.title ?? primaryExec?.title ?? primaryPlan?.title ?? input.project.name,
    whatWasRequested: primaryExec?.request ?? "No persisted user request record linked.",
    whatWasPlanned: primaryPlan ? `${primaryPlan.title} (v${primaryPlan.version}, ${primaryPlan.status.toLowerCase()})` : "No persisted engineering plan linked.",
    userDecisionsSummary: `${reviewAudit.reviewerDecisions.length} recorded decision(s); ${reviewAudit.pendingApprovals.length} pending; ${reviewAudit.skippedDecisions.length} skipped.`,
    filesChangedCount: changeSummary.totalFilesChanged,
    whyFilesChanged: primaryPlan?.objective ?? primaryCs?.description ?? primaryExec?.request ?? "Originating rationale not recorded.",
    reviewOutcome: reviewAudit.status,
    verificationOutcome: verificationAudit.outcome,
    regressionsDetected:
      verificationAudit.newFailures.length > 0 || verificationAudit.possiblyRelatedRegressions.length > 0,
    recoveryRequired: recoveryAudit.recoveryRequired,
    incompleteItems,
    evidenceCompletenessRatio,
    inconsistentTimestamps,
  };

  return {
    evidence: Array.from(evidenceMap.values()),
    changeSummary,
    reviewAudit,
    verificationAudit,
    recoveryAudit,
    securityFindings,
    summary,
    sourceFingerprint: computeSourceFingerprint(input),
    inconsistentTimestamps,
    limitations: Array.from(new Set(limitations)),
  };
}
