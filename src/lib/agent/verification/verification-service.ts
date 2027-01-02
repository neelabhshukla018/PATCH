import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  Prisma,
  VerificationCheckCategory as DbCheckCategory,
  VerificationCheckResult,
  VerificationCheckStatus as DbCheckStatus,
  VerificationRun,
  VerificationRunStatus as DbRunStatus,
} from "@/generated/prisma/client";
import type { ProjectIntelligence } from "@/lib/codebase/types";
import {
  createValidatedExecution,
  executePreparedCommandStream,
} from "@/lib/agent/execution/execution-service";
import { buildVerificationPlan } from "@/lib/agent/verification/verification-planner";
import {
  computeOverallVerificationStatus,
  computeVerificationSummary,
  isActiveRunStatus,
  isTerminalRunStatus,
} from "@/lib/agent/verification/verification-lifecycle";
import { executeVerificationSchedule } from "@/lib/agent/verification/verification-scheduler";
import { buildVerificationReport } from "@/lib/agent/verification/verification-report";
import { emitVerificationEvent } from "@/lib/agent/verification/verification-events";
import type { BaselineRunContext } from "@/lib/agent/verification/verification-failure-analyzer";
import {
  VerificationError,
  type BaselineAvailabilityStatus,
  type PlannedVerificationCheck,
  type ProjectSourceMode,
  type VerificationCheckCategory,
  type VerificationCheckResultDTO,
  type VerificationCheckStatus,
  type VerificationFailureAnalysisDTO,
  type VerificationPlanDTO,
  type VerificationReportDTO,
  type VerificationRunDetailDTO,
  type VerificationRunListItemDTO,
  type VerificationRunStatus,
  type VerificationRunSummaryDTO,
} from "@/lib/agent/verification/verification-types";

const activeControllers =
  (globalThis as unknown as {
    __patchVerificationControllers?: Map<string, AbortController>;
  });

function getControllerMap(): Map<string, AbortController> {
  if (!activeControllers.__patchVerificationControllers) {
    activeControllers.__patchVerificationControllers = new Map();
  }
  return activeControllers.__patchVerificationControllers;
}

function toDbRunStatus(s: VerificationRunStatus): DbRunStatus {
  return s.toUpperCase() as DbRunStatus;
}

function fromDbRunStatus(s: DbRunStatus): VerificationRunStatus {
  return s.toLowerCase() as VerificationRunStatus;
}

function toDbCheckCategory(c: VerificationCheckCategory): DbCheckCategory {
  return c.toUpperCase() as DbCheckCategory;
}

function fromDbCheckCategory(c: DbCheckCategory): VerificationCheckCategory {
  return c.toLowerCase() as VerificationCheckCategory;
}

function toDbCheckStatus(s: VerificationCheckStatus): DbCheckStatus {
  return s.toUpperCase() as DbCheckStatus;
}

function fromDbCheckStatus(s: DbCheckStatus): VerificationCheckStatus {
  return s.toLowerCase() as VerificationCheckStatus;
}

function toCheckDTO(row: VerificationCheckResult): VerificationCheckResultDTO {
  return {
    id: row.id,
    runId: row.runId,
    checkKey: row.checkKey,
    commandExecutionId: row.commandExecutionId,
    category: fromDbCheckCategory(row.category),
    name: row.name,
    command: row.command,
    args: Array.isArray(row.args) ? (row.args as string[]) : [],
    displayCommand: row.displayCommand,
    workingDirectory: row.workingDirectory,
    required: row.required,
    executionOrder: row.executionOrder,
    parallelGroup: row.parallelGroup,
    dependsOn: Array.isArray(row.dependsOn) ? (row.dependsOn as string[]) : [],
    selectionReason: row.selectionReason,
    expectedOutput: row.expectedOutput,
    timeoutMs: row.timeoutMs,
    status: fromDbCheckStatus(row.status),
    exitCode: row.exitCode,
    stdout: row.stdout,
    stderr: row.stderr,
    stdoutTruncated: row.stdoutTruncated,
    stderrTruncated: row.stderrTruncated,
    durationMs: row.durationMs,
    timedOut: row.timedOut,
    cancelled: row.cancelled,
    failureAnalysis: (row.failureAnalysis as VerificationFailureAnalysisDTO | null) ?? null,
    summary: row.summary,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

function toRunDetailDTO(
  run: VerificationRun & { checks: VerificationCheckResult[] }
): VerificationRunDetailDTO {
  const checks = [...run.checks]
    .sort((a, b) => a.parallelGroup - b.parallelGroup || a.executionOrder - b.executionOrder)
    .map(toCheckDTO);

  const summary: VerificationRunSummaryDTO =
    (run.summary as VerificationRunSummaryDTO | null) ??
    computeVerificationSummary(checks, run.durationMs);

  return {
    id: run.id,
    projectId: run.projectId,
    changeSetId: run.changeSetId,
    source: run.source as ProjectSourceMode,
    title: run.title,
    status: fromDbRunStatus(run.status),
    maxConcurrency: run.maxConcurrency,
    affectedFiles: Array.isArray(run.affectedFiles)
      ? (run.affectedFiles as string[])
      : [],
    affectedModules: Array.isArray(run.affectedModules)
      ? (run.affectedModules as string[])
      : [],
    baselineRunId: run.baselineRunId,
    baselineStatus: (run.baselineStatus as BaselineAvailabilityStatus) ?? "missing",
    baselineSource: run.baselineSource,
    baselineRecordedAt: run.baselineRecordedAt
      ? run.baselineRecordedAt.toISOString()
      : null,
    plan: (run.plan as unknown as VerificationPlanDTO),
    summary,
    report: (run.report as unknown as VerificationReportDTO | null) ?? null,
    checks,
    errorCode: run.errorCode,
    errorMessage: run.errorMessage,
    durationMs: run.durationMs,
    startedAt: run.startedAt ? run.startedAt.toISOString() : null,
    cancelledAt: run.cancelledAt ? run.cancelledAt.toISOString() : null,
    completedAt: run.completedAt ? run.completedAt.toISOString() : null,
    createdAt: run.createdAt.toISOString(),
    updatedAt: run.updatedAt.toISOString(),
  };
}

async function assertProjectOwned(userId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, userId },
    select: {
      id: true,
      userId: true,
      source: true,
      primaryLanguage: true,
      framework: true,
      packageManager: true,
      fileTree: true,
      files: {
        where: {
          path: {
            in: [
              "package.json",
              "package-lock.json",
              "pnpm-lock.yaml",
              "yarn.lock",
              "bun.lock",
              "bun.lockb",
              "tsconfig.json",
              "pyproject.toml",
              "requirements.txt",
              "eslint.config.mjs",
              "eslint.config.js",
              "eslint.config.ts",
              ".eslintrc.json",
              ".eslintrc.js",
              "prisma/schema.prisma",
              "patch.verification.json",
            ],
          },
        },
        select: { path: true, content: true },
      },
      scans: {
        where: { status: { in: ["COMPLETED", "PARTIAL"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { intelligence: true },
      },
    },
  });

  if (!project) {
    throw new VerificationError("PROJECT_NOT_FOUND", "Project not found.", 404);
  }
  return project;
}

async function loadBaselineContext(input: {
  userId: string;
  projectId: string;
  baselineRunId?: string | null;
}): Promise<BaselineRunContext> {
  const isBaselineRunIncomplete = (
    r: VerificationRun & { checks: VerificationCheckResult[] }
  ): boolean => {
    const dbStatus = fromDbRunStatus(r.status);
    return (
      dbStatus === "cancelled" ||
      dbStatus === "timed_out" ||
      dbStatus === "blocked" ||
      dbStatus === "running" ||
      dbStatus === "pending" ||
      dbStatus === "ready" ||
      dbStatus === "planning" ||
      r.checks.length === 0 ||
      r.checks.some(
        (c) =>
          c.required &&
          (c.status === "SKIPPED" ||
            c.status === "CANCELLED" ||
            c.status === "NOT_AVAILABLE" ||
            c.status === "TIMED_OUT" ||
            c.status === "BLOCKED" ||
            c.status === "PENDING" ||
            c.status === "READY" ||
            c.status === "RUNNING")
      )
    );
  };

  let row: (VerificationRun & { checks: VerificationCheckResult[] }) | null = null;

  if (input.baselineRunId) {
    const found = await prisma.verificationRun.findUnique({
      where: { id: input.baselineRunId },
      include: { checks: true },
    });
    if (!found) {
      return {
        status: "missing",
        baselineRunId: null,
        source: null,
        recordedAt: null,
        checks: [],
      };
    }
    if (found.projectId !== input.projectId || found.userId !== input.userId) {
      throw new VerificationError(
        "CROSS_PROJECT_BASELINE",
        "Baseline verification run does not belong to this project.",
        403
      );
    }
    row = found;
  } else {
    // Prefer the most recent complete terminal run; fall back to most recent terminal run (marked incomplete honestly)
    const candidates = await prisma.verificationRun.findMany({
      where: {
        projectId: input.projectId,
        userId: input.userId,
        status: { in: ["PASSED", "FAILED", "PARTIALLY_PASSED"] },
      },
      orderBy: { completedAt: "desc" },
      take: 10,
      include: { checks: true },
    });
    row = candidates.find((c) => !isBaselineRunIncomplete(c)) ?? candidates[0] ?? null;
  }

  if (!row) {
    return {
      status: "missing",
      baselineRunId: null,
      source: null,
      recordedAt: null,
      checks: [],
    };
  }

  const incomplete = isBaselineRunIncomplete(row);

  return {
    status: incomplete ? "incomplete" : "available",
    baselineRunId: row.id,
    source: row.changeSetId
      ? `verification_run (changeSet ${row.changeSetId})`
      : "verification_run (project baseline)",
    recordedAt: (row.completedAt ?? row.updatedAt).toISOString(),
    checks: row.checks.map((c) => {
      const fa = c.failureAnalysis as VerificationFailureAnalysisDTO | null;
      return {
        checkKey: c.checkKey,
        status: fromDbCheckStatus(c.status),
        failureSignature: fa?.failureSignature ?? null,
        failedTests: fa?.failedTests ?? [],
      };
    }),
  };
}

function extractFilePathsFromTree(fileTree: unknown): string[] {
  if (!Array.isArray(fileTree)) return [];
  const paths: string[] = [];
  for (const node of fileTree) {
    if (
      node &&
      typeof node === "object" &&
      "path" in node &&
      typeof (node as { path?: unknown }).path === "string"
    ) {
      const type = (node as { type?: unknown }).type;
      if (!type || type === "file") {
        paths.push((node as { path: string }).path);
      }
    }
  }
  return paths;
}

export async function listVerificationRuns(input: {
  userId: string;
  projectId: string;
  changeSetId?: string;
  limit?: number;
}): Promise<VerificationRunListItemDTO[]> {
  await assertProjectOwned(input.userId, input.projectId);

  if (input.changeSetId) {
    const cs = await prisma.changeSet.findFirst({
      where: {
        id: input.changeSetId,
        projectId: input.projectId,
        userId: input.userId,
      },
      select: { id: true },
    });
    if (!cs) {
      throw new VerificationError("CHANGE_SET_NOT_FOUND", "Change Set not found.", 404);
    }
  }

  const rows = await prisma.verificationRun.findMany({
    where: {
      userId: input.userId,
      projectId: input.projectId,
      ...(input.changeSetId ? { changeSetId: input.changeSetId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: input.limit ?? 20,
    include: { checks: true },
  });

  return rows.map((r) => {
    const checks = r.checks.map(toCheckDTO);
    const summary: VerificationRunSummaryDTO =
      (r.summary as VerificationRunSummaryDTO | null) ??
      computeVerificationSummary(checks, r.durationMs);
    return {
      id: r.id,
      projectId: r.projectId,
      changeSetId: r.changeSetId,
      source: r.source as ProjectSourceMode,
      title: r.title,
      status: fromDbRunStatus(r.status),
      baselineStatus: (r.baselineStatus as BaselineAvailabilityStatus) ?? "missing",
      summary,
      affectedFileCount: Array.isArray(r.affectedFiles) ? r.affectedFiles.length : 0,
      durationMs: r.durationMs,
      startedAt: r.startedAt ? r.startedAt.toISOString() : null,
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function getVerificationRun(input: {
  userId: string;
  projectId: string;
  runId: string;
}): Promise<VerificationRunDetailDTO> {
  const row = await prisma.verificationRun.findFirst({
    where: {
      id: input.runId,
      projectId: input.projectId,
      userId: input.userId,
    },
    include: { checks: true },
  });
  if (!row) {
    throw new VerificationError(
      "VERIFICATION_RUN_NOT_FOUND",
      "Verification run not found.",
      404
    );
  }
  return toRunDetailDTO(row);
}

export async function getVerificationReport(input: {
  userId: string;
  projectId: string;
  runId: string;
}): Promise<VerificationReportDTO> {
  const detail = await getVerificationRun(input);
  if (detail.report) return detail.report;
  return buildVerificationReport({
    runId: detail.id,
    projectId: detail.projectId,
    changeSetId: detail.changeSetId,
    checks: detail.checks,
    affectedFiles: detail.affectedFiles,
    affectedModules: detail.affectedModules,
    baselineStatus: detail.baselineStatus,
    baselineRunId: detail.baselineRunId,
    baselineSource: detail.baselineSource,
    baselineRecordedAt: detail.baselineRecordedAt,
    capability: detail.plan.capability,
    durationMs: detail.durationMs,
  });
}

export interface VerificationApprovalSnapshot {
  changeSetId?: string | null;
  changeSetVersion?: number | null;
  changeSetBaseSnapshotHash?: string | null;
  approvalPlanId?: string | null;
  approvalPlanVersion?: number | null;
  approvalDecisionId?: string | null;
}

export interface ServerSideVerificationApprovalResult {
  approved: boolean;
  code:
    | "APPROVED_BY_DECISION"
    | "APPROVED_BY_PLAN"
    | "APPROVED_BY_CHANGESET"
    | "NO_APPROVAL_RECORD"
    | "APPROVAL_CROSS_PROJECT"
    | "APPROVAL_DECISION_MISSING"
    | "APPROVAL_DECISION_REJECTED"
    | "APPROVAL_DECISION_SKIPPED"
    | "APPROVAL_DECISION_PENDING"
    | "APPROVAL_DECISION_TYPE_INVALID"
    | "APPROVAL_PLAN_MISSING"
    | "APPROVAL_PLAN_NOT_APPROVED"
    | "APPROVAL_PLAN_OUTDATED"
    | "APPROVAL_CHANGESET_MISSING"
    | "APPROVAL_CHANGESET_NOT_APPROVED"
    | "APPROVAL_CHANGESET_CHANGED"
    | "APPROVAL_INVALID_RELATIONSHIP";
  reason: string;
  approvedByUserId: string | null;
  planId: string | null;
  planVersion: number | null;
  decisionId: string | null;
  changeSetId: string | null;
  changeSetVersion: number | null;
}

/**
 * Independently verifies persisted server-side approval state for verification checks
 * that require approval (`requiresApproval: true` in command policy).
 * Never trusts any client-supplied boolean flag such as `planApproved`.
 */
export async function resolveServerSideVerificationApproval(input: {
  userId: string;
  projectId: string;
  changeSetId?: string | null;
  snapshot?: VerificationApprovalSnapshot | null;
  approvalPlanId?: string | null;
  approvalPlanVersion?: number | null;
  approvalDecisionId?: string | null;
}): Promise<ServerSideVerificationApprovalResult> {
  const effectiveChangeSetId = input.changeSetId ?? input.snapshot?.changeSetId ?? null;
  const effectivePlanId = input.approvalPlanId ?? input.snapshot?.approvalPlanId ?? null;
  const effectivePlanVersion =
    input.approvalPlanVersion ?? input.snapshot?.approvalPlanVersion ?? null;
  const effectiveDecisionId =
    input.approvalDecisionId ?? input.snapshot?.approvalDecisionId ?? null;

  const deny = (
    code: ServerSideVerificationApprovalResult["code"],
    reason: string,
    extra?: Partial<ServerSideVerificationApprovalResult>
  ): ServerSideVerificationApprovalResult => ({
    approved: false,
    code,
    reason,
    approvedByUserId: null,
    planId: effectivePlanId,
    planVersion: effectivePlanVersion,
    decisionId: effectiveDecisionId,
    changeSetId: effectiveChangeSetId,
    changeSetVersion: null,
    ...extra,
  });

  // 1. Verify project ownership
  const ownedProject = await prisma.project.findFirst({
    where: { id: input.projectId, userId: input.userId },
    select: { id: true },
  });
  if (!ownedProject) {
    return deny(
      "APPROVAL_CROSS_PROJECT",
      "Project does not exist or is not owned by the authenticated user."
    );
  }

  let linkedPlanId = effectivePlanId;
  let linkedChangeSetVersion: number | null = null;
  let changeSetApproved = false;
  let changeSetApprovedByUserId: string | null = null;

  // 2. If linked to a Change Set, verify ownership, approval validity, and version/snapshot stability
  if (effectiveChangeSetId) {
    const cs = await prisma.changeSet.findFirst({
      where: { id: effectiveChangeSetId },
      select: {
        id: true,
        userId: true,
        projectId: true,
        planId: true,
        executionId: true,
        status: true,
        version: true,
        baseSnapshotHash: true,
        approvedAt: true,
        approvedByUserId: true,
        rejectedAt: true,
        cancelledAt: true,
        updatedAt: true,
      },
    });

    if (!cs) {
      return deny("APPROVAL_CHANGESET_MISSING", "Linked Change Set was not found.");
    }
    if (cs.userId !== input.userId || cs.projectId !== input.projectId) {
      return deny(
        "APPROVAL_CROSS_PROJECT",
        "Change Set belongs to another user or project."
      );
    }

    linkedChangeSetVersion = cs.version;

    // Detect Change Set mutations after snapshot creation
    if (
      input.snapshot?.changeSetVersion != null &&
      cs.version !== input.snapshot.changeSetVersion
    ) {
      return deny(
        "APPROVAL_CHANGESET_CHANGED",
        `Change Set version changed from v${input.snapshot.changeSetVersion} to v${cs.version} since this verification run was created.`,
        { changeSetVersion: cs.version }
      );
    }
    if (
      input.snapshot?.changeSetBaseSnapshotHash != null &&
      cs.baseSnapshotHash !== input.snapshot.changeSetBaseSnapshotHash
    ) {
      return deny(
        "APPROVAL_CHANGESET_CHANGED",
        "Change Set base snapshot hash changed since this verification run was created.",
        { changeSetVersion: cs.version }
      );
    }

    if (
      (cs.status === "APPROVED" || cs.status === "APPLIED" || cs.status === "APPLYING") &&
      cs.approvedAt &&
      !cs.rejectedAt &&
      !cs.cancelledAt &&
      cs.approvedByUserId === input.userId
    ) {
      changeSetApproved = true;
      changeSetApprovedByUserId = cs.approvedByUserId;
    } else if (
      cs.status === "REJECTED" ||
      cs.status === "CANCELLED" ||
      cs.status === "CONFLICT" ||
      cs.status === "ROLLED_BACK"
    ) {
      return deny(
        "APPROVAL_CHANGESET_NOT_APPROVED",
        `Linked Change Set is in non-approved status (${cs.status}).`,
        { changeSetVersion: cs.version }
      );
    }

    if (!linkedPlanId && cs.planId) {
      linkedPlanId = cs.planId;
    } else if (linkedPlanId && cs.planId && linkedPlanId !== cs.planId) {
      return deny(
        "APPROVAL_INVALID_RELATIONSHIP",
        "Provided approval plan does not match the linked Change Set's engineering plan.",
        { changeSetVersion: cs.version }
      );
    }
  }

  // 3. Verify engineering plan ownership, status, and exact version when referenced/linked
  let verifiedPlan: {
    id: string;
    version: number;
    status: string;
    approvedByUserId: string | null;
    approvedAt: Date | null;
  } | null = null;

  if (linkedPlanId) {
    const planRow = await prisma.agentTaskPlan.findFirst({
      where: { id: linkedPlanId },
      select: {
        id: true,
        userId: true,
        projectId: true,
        version: true,
        status: true,
        approvedAt: true,
        approvedByUserId: true,
        rejectedAt: true,
        cancelledAt: true,
      },
    });

    if (!planRow) {
      return deny("APPROVAL_PLAN_MISSING", "Referenced engineering plan was not found.", {
        changeSetVersion: linkedChangeSetVersion,
      });
    }
    if (planRow.userId !== input.userId || planRow.projectId !== input.projectId) {
      return deny(
        "APPROVAL_CROSS_PROJECT",
        "Engineering plan belongs to another user or project.",
        { changeSetVersion: linkedChangeSetVersion }
      );
    }
    if (effectivePlanVersion != null && planRow.version !== effectivePlanVersion) {
      return deny(
        "APPROVAL_PLAN_OUTDATED",
        `Engineering plan version mismatch: expected v${effectivePlanVersion}, current persisted version is v${planRow.version}.`,
        { planId: planRow.id, planVersion: planRow.version, changeSetVersion: linkedChangeSetVersion }
      );
    }
    if (
      planRow.status !== "APPROVED" ||
      !planRow.approvedAt ||
      planRow.rejectedAt ||
      planRow.cancelledAt
    ) {
      return deny(
        "APPROVAL_PLAN_NOT_APPROVED",
        `Engineering plan is not currently approved (status: ${planRow.status}).`,
        { planId: planRow.id, planVersion: planRow.version, changeSetVersion: linkedChangeSetVersion }
      );
    }

    verifiedPlan = planRow;
  }

  // 4. Verify persisted AgentDecision record when explicitly referenced
  if (effectiveDecisionId) {
    const decision = await prisma.agentDecision.findFirst({
      where: { id: effectiveDecisionId },
      select: {
        id: true,
        userId: true,
        projectId: true,
        planId: true,
        executionId: true,
        decisionType: true,
        status: true,
        submittedAt: true,
      },
    });

    if (!decision) {
      return deny("APPROVAL_DECISION_MISSING", "Persisted approval decision was not found.", {
        planId: verifiedPlan?.id ?? linkedPlanId,
        planVersion: verifiedPlan?.version ?? effectivePlanVersion,
        changeSetVersion: linkedChangeSetVersion,
      });
    }
    if (decision.userId !== input.userId || decision.projectId !== input.projectId) {
      return deny(
        "APPROVAL_CROSS_PROJECT",
        "Approval decision belongs to another user or project.",
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }
    if (decision.decisionType !== "APPROVAL") {
      return deny(
        "APPROVAL_DECISION_TYPE_INVALID",
        `Decision record is not an approval decision (type: ${decision.decisionType}).`,
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }
    if (decision.status === "REJECTED") {
      return deny("APPROVAL_DECISION_REJECTED", "Approval decision was rejected.", {
        planId: verifiedPlan?.id ?? linkedPlanId,
        planVersion: verifiedPlan?.version ?? effectivePlanVersion,
        changeSetVersion: linkedChangeSetVersion,
      });
    }
    if (decision.status === "SKIPPED") {
      return deny("APPROVAL_DECISION_SKIPPED", "Approval decision was skipped.", {
        planId: verifiedPlan?.id ?? linkedPlanId,
        planVersion: verifiedPlan?.version ?? effectivePlanVersion,
        changeSetVersion: linkedChangeSetVersion,
      });
    }
    if (decision.status === "PENDING" || decision.status === "SUBMITTED") {
      return deny(
        "APPROVAL_DECISION_PENDING",
        `Approval decision has not been accepted yet (status: ${decision.status}).`,
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }
    if (decision.status !== "ACCEPTED") {
      return deny(
        "APPROVAL_DECISION_PENDING",
        `Approval decision is not accepted (status: ${decision.status}).`,
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }
    if (linkedPlanId && decision.planId && decision.planId !== linkedPlanId) {
      return deny(
        "APPROVAL_INVALID_RELATIONSHIP",
        "Approval decision is linked to a different engineering plan.",
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }
    if (linkedPlanId && !decision.planId) {
      return deny(
        "APPROVAL_INVALID_RELATIONSHIP",
        "Approval decision is not linked to the specified engineering plan.",
        {
          planId: verifiedPlan?.id ?? linkedPlanId,
          planVersion: verifiedPlan?.version ?? effectivePlanVersion,
          changeSetVersion: linkedChangeSetVersion,
        }
      );
    }

    return {
      approved: true,
      code: "APPROVED_BY_DECISION",
      reason: "Verified persisted ACCEPTED approval decision.",
      approvedByUserId: input.userId,
      planId: verifiedPlan?.id ?? decision.planId ?? null,
      planVersion: verifiedPlan?.version ?? effectivePlanVersion,
      decisionId: decision.id,
      changeSetId: effectiveChangeSetId,
      changeSetVersion: linkedChangeSetVersion,
    };
  }

  // 5. Fallback: if a linked plan is approved, verify it isn't missing required decision linkage
  if (verifiedPlan) {
    return {
      approved: true,
      code: "APPROVED_BY_PLAN",
      reason: "Verified persisted APPROVED engineering plan.",
      approvedByUserId: verifiedPlan.approvedByUserId ?? input.userId,
      planId: verifiedPlan.id,
      planVersion: verifiedPlan.version,
      decisionId: null,
      changeSetId: effectiveChangeSetId,
      changeSetVersion: linkedChangeSetVersion,
    };
  }

  if (changeSetApproved) {
    return {
      approved: true,
      code: "APPROVED_BY_CHANGESET",
      reason: "Verified persisted APPROVED Change Set.",
      approvedByUserId: changeSetApprovedByUserId,
      planId: null,
      planVersion: null,
      decisionId: null,
      changeSetId: effectiveChangeSetId,
      changeSetVersion: linkedChangeSetVersion,
    };
  }

  return deny(
    "NO_APPROVAL_RECORD",
    "No persisted server-side approval record is linked to this verification run.",
    { changeSetVersion: linkedChangeSetVersion }
  );
}

export async function createVerificationRun(input: {
  userId: string;
  projectId: string;
  title?: string;
  changeSetId?: string | null;
  baselineRunId?: string | null;
  changedFiles?: string[];
  idempotencyKey?: string;
  maxConcurrency?: number;
  previousFailureKeys?: string[];
  engineeringPlanRequirements?: string[];
  autoStart?: boolean;
  approvalPlanId?: string | null;
  approvalPlanVersion?: number | null;
  approvalDecisionId?: string | null;
}): Promise<VerificationRunDetailDTO> {
  // 1. Idempotency check
  if (input.idempotencyKey) {
    const existing = await prisma.verificationRun.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { checks: true },
    });
    if (existing) {
      if (existing.userId !== input.userId || existing.projectId !== input.projectId) {
        throw new VerificationError(
          "IDEMPOTENCY_CONFLICT",
          "Idempotency key is already used.",
          409
        );
      }
      return toRunDetailDTO(existing);
    }
  }

  const project = await assertProjectOwned(input.userId, input.projectId);

  // 2. Ownership check for Change Set
  let changeSetOperations: Array<{
    path: string;
    operation: "create" | "modify" | "delete" | "rename";
    newPath?: string | null;
  }> = [];
  let runTitle = input.title ?? "Project-Wide Verification";

  let changeSetSnapshot: VerificationApprovalSnapshot | null = null;

  if (input.changeSetId) {
    const cs = await prisma.changeSet.findFirst({
      where: {
        id: input.changeSetId,
        projectId: input.projectId,
        userId: input.userId,
      },
      include: { items: true },
    });
    if (!cs) {
      throw new VerificationError("CHANGE_SET_NOT_FOUND", "Change Set not found.", 404);
    }
    changeSetSnapshot = {
      changeSetId: cs.id,
      changeSetVersion: cs.version,
      changeSetBaseSnapshotHash: cs.baseSnapshotHash,
      approvalPlanId: input.approvalPlanId ?? cs.planId ?? null,
      approvalPlanVersion: input.approvalPlanVersion ?? null,
      approvalDecisionId: input.approvalDecisionId ?? null,
    };
    changeSetOperations = cs.items.map((item) => ({
      path: item.path,
      operation: item.operation.toLowerCase() as "create" | "modify" | "delete" | "rename",
      newPath: item.newPath,
    }));
    if (!input.title) {
      runTitle = `Verify: ${cs.title}`.slice(0, 160);
    }
  } else if (
    input.approvalPlanId ||
    input.approvalPlanVersion != null ||
    input.approvalDecisionId
  ) {
    changeSetSnapshot = {
      approvalPlanId: input.approvalPlanId ?? null,
      approvalPlanVersion: input.approvalPlanVersion ?? null,
      approvalDecisionId: input.approvalDecisionId ?? null,
    };
  }

  // 3. Load manifest metadata
  let scripts: Record<string, string> = {};
  const pkgFile = project.files.find((f) => f.path === "package.json");
  if (pkgFile) {
    try {
      const parsed = JSON.parse(pkgFile.content) as { scripts?: Record<string, string> };
      if (parsed && parsed.scripts && typeof parsed.scripts === "object") {
        scripts = parsed.scripts;
      }
    } catch {
      scripts = {};
    }
  }

  let projectVerificationConfig = null;
  const configFile = project.files.find((f) => f.path === "patch.verification.json");
  if (configFile) {
    try {
      projectVerificationConfig = JSON.parse(configFile.content);
    } catch {
      projectVerificationConfig = null;
    }
  }

  const allFiles = Array.from(
    new Set([
      ...extractFilePathsFromTree(project.fileTree),
      ...project.files.map((f) => f.path),
    ])
  );
  const intelligence = (project.scans[0]?.intelligence as ProjectIntelligence | null) ?? null;

  // 4. Load baseline context honestly
  const baseline = await loadBaselineContext({
    userId: input.userId,
    projectId: input.projectId,
    baselineRunId: input.baselineRunId,
  });

  // 5. Create placeholder run row so plan carries the real runId
  const initialStatus: VerificationRunStatus = "planning";
  const createdRun = await prisma.verificationRun.create({
    data: {
      userId: input.userId,
      projectId: input.projectId,
      changeSetId: input.changeSetId ?? null,
      source: project.source,
      title: runTitle,
      status: toDbRunStatus(initialStatus),
      idempotencyKey: input.idempotencyKey ?? null,
      maxConcurrency: input.maxConcurrency ?? 2,
      baselineRunId: baseline.baselineRunId,
      baselineStatus: baseline.status,
      baselineSource: baseline.source,
      baselineRecordedAt: baseline.recordedAt ? new Date(baseline.recordedAt) : null,
    },
  });

  // 6. Build explicit verification plan
  const plan = buildVerificationPlan({
    runId: createdRun.id,
    projectId: project.id,
    changeSetId: input.changeSetId ?? null,
    source: project.source as ProjectSourceMode,
    primaryLanguage: project.primaryLanguage,
    framework: project.framework,
    packageManager: project.packageManager,
    scripts,
    files: allFiles,
    hasTsConfig: project.files.some((f) => f.path === "tsconfig.json"),
    hasPyproject: project.files.some((f) => f.path === "pyproject.toml"),
    hasRequirementsTxt: project.files.some((f) => f.path === "requirements.txt"),
    hasEslintConfig: project.files.some((f) => /eslint/i.test(f.path)),
    hasPrismaSchema: project.files.some((f) => f.path === "prisma/schema.prisma"),
    changedFiles: input.changedFiles,
    changeSetOperations,
    intelligence,
    previousFailureKeys: input.previousFailureKeys,
    engineeringPlanRequirements: input.engineeringPlanRequirements,
    projectVerificationConfig,
  });

  // 7. Persist checks and finalize plan status
  const isRunnableServerSide = plan.capability.canExecuteServerSide;
  const checkInitialStatus: VerificationCheckStatus = !isRunnableServerSide
    ? "not_available"
    : "pending";
  const runInitialStatus: VerificationRunStatus =
    plan.checks.length === 0 || !isRunnableServerSide ? "blocked" : "ready";

  await prisma.$transaction(async (tx) => {
    if (plan.checks.length > 0) {
      await tx.verificationCheckResult.createMany({
        data: plan.checks.map((c) => ({
          runId: createdRun.id,
          checkKey: c.checkKey,
          category: toDbCheckCategory(c.category),
          name: c.name,
          command: c.command,
          args: c.args as unknown as Prisma.InputJsonValue,
          displayCommand: c.displayCommand,
          workingDirectory: c.workingDirectory,
          required: c.required,
          executionOrder: c.executionOrder,
          parallelGroup: c.parallelGroup,
          dependsOn: c.dependsOn as unknown as Prisma.InputJsonValue,
          selectionReason: c.selectionReason,
          expectedOutput: c.expectedOutput,
          timeoutMs: c.timeoutMs,
          status: toDbCheckStatus(checkInitialStatus),
          summary: !isRunnableServerSide
            ? plan.capability.limitations[0] ??
              "Server-side execution is unavailable for this project source."
            : null,
        })),
      });
    }

    const storedChecks = await tx.verificationCheckResult.findMany({
      where: { runId: createdRun.id },
    });
    const dtoChecks = storedChecks.map(toCheckDTO);
    const summary = computeVerificationSummary(dtoChecks, 0);
    const initialReport =
      runInitialStatus === "blocked"
        ? buildVerificationReport({
            runId: createdRun.id,
            projectId: project.id,
            changeSetId: input.changeSetId ?? null,
            checks: dtoChecks,
            affectedFiles: plan.affectedFiles,
            affectedModules: plan.affectedModules,
            baselineStatus: baseline.status,
            baselineRunId: baseline.baselineRunId,
            baselineSource: baseline.source,
            baselineRecordedAt: baseline.recordedAt,
            capability: plan.capability,
            overallStatusOverride: "blocked",
            durationMs: 0,
          })
        : null;

    await tx.verificationRun.update({
      where: { id: createdRun.id },
      data: {
        status: toDbRunStatus(runInitialStatus),
        affectedFiles: plan.affectedFiles as unknown as Prisma.InputJsonValue,
        affectedModules: plan.affectedModules as unknown as Prisma.InputJsonValue,
        plan: {
          ...plan,
          ...(changeSetSnapshot ? { approvalSnapshot: changeSetSnapshot } : {}),
        } as unknown as Prisma.InputJsonValue,
        summary: summary as unknown as Prisma.InputJsonValue,
        ...(initialReport
          ? {
              report: initialReport as unknown as Prisma.InputJsonValue,
              completedAt: new Date(),
              errorCode: !isRunnableServerSide ? "SOURCE_UNSUPPORTED" : "NO_CHECKS",
              errorMessage: !isRunnableServerSide
                ? plan.capability.limitations[0]
                : plan.skippedDiscoveryNotes[0] ?? "No executable verification checks discovered.",
            }
          : {}),
      },
    });
  });

  if (input.autoStart && runInitialStatus === "ready") {
    return startVerificationRun({
      userId: input.userId,
      projectId: input.projectId,
      runId: createdRun.id,
      approvalPlanId: input.approvalPlanId,
      approvalPlanVersion: input.approvalPlanVersion,
      approvalDecisionId: input.approvalDecisionId,
    });
  }

  return getVerificationRun({
    userId: input.userId,
    projectId: input.projectId,
    runId: createdRun.id,
  });
}

export async function startVerificationRun(input: {
  userId: string;
  projectId: string;
  runId: string;
  approvalPlanId?: string | null;
  approvalPlanVersion?: number | null;
  approvalDecisionId?: string | null;
  maxConcurrency?: number;
}): Promise<VerificationRunDetailDTO> {
  const row = await prisma.verificationRun.findFirst({
    where: {
      id: input.runId,
      projectId: input.projectId,
      userId: input.userId,
    },
    include: { checks: true },
  });

  if (!row) {
    throw new VerificationError(
      "VERIFICATION_RUN_NOT_FOUND",
      "Verification run not found.",
      404
    );
  }

  const currentStatus = fromDbRunStatus(row.status);
  if (isTerminalRunStatus(currentStatus) || currentStatus === "running") {
    return toRunDetailDTO(row);
  }

  const plan = row.plan as unknown as VerificationPlanDTO & {
    approvalSnapshot?: VerificationApprovalSnapshot;
  };
  if (!plan?.capability?.canExecuteServerSide) {
    throw new VerificationError(
      "EXECUTION_UNSUPPORTED",
      plan?.capability?.limitations?.[0] ??
        "Server-side verification execution is not supported for this project source.",
      400
    );
  }

  // Independently verify persisted server-side approval (never trust client booleans)
  const hasExplicitApprovalRef = Boolean(
    input.approvalPlanId ||
      input.approvalPlanVersion != null ||
      input.approvalDecisionId
  );
  const serverApproval = await resolveServerSideVerificationApproval({
    userId: input.userId,
    projectId: input.projectId,
    changeSetId: row.changeSetId,
    snapshot: plan.approvalSnapshot ?? null,
    approvalPlanId: input.approvalPlanId,
    approvalPlanVersion: input.approvalPlanVersion,
    approvalDecisionId: input.approvalDecisionId,
  });

  if (hasExplicitApprovalRef && !serverApproval.approved) {
    throw new VerificationError(serverApproval.code, serverApproval.reason, 403);
  }

  const verifiedPlanApproved = serverApproval.approved;

  // Atomic transition READY -> RUNNING to prevent concurrent duplicate execution
  const claimed = await prisma.verificationRun.updateMany({
    where: {
      id: row.id,
      userId: input.userId,
      projectId: input.projectId,
      status: { in: ["READY", "PENDING"] },
    },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
      maxConcurrency: input.maxConcurrency ?? row.maxConcurrency,
    },
  });

  if (claimed.count === 0) {
    return getVerificationRun({
      userId: input.userId,
      projectId: input.projectId,
      runId: row.id,
    });
  }

  emitVerificationEvent({
    type: "run.updated",
    runId: row.id,
    timestamp: new Date().toISOString(),
    payload: { status: "running" },
  });

  const controller = new AbortController();
  getControllerMap().set(row.id, controller);

  const project = await prisma.project.findFirst({
    where: { id: input.projectId, userId: input.userId },
    select: {
      scans: {
        where: { status: { in: ["COMPLETED", "PARTIAL"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { intelligence: true },
      },
    },
  });
  const intelligence = (project?.scans[0]?.intelligence as ProjectIntelligence | null) ?? null;

  const baseline = await loadBaselineContext({
    userId: input.userId,
    projectId: input.projectId,
    baselineRunId: row.baselineRunId,
  });

  // Fire-and-forget async execution so the HTTP route returns immediately
  const startedMs = Date.now();
  void (async () => {
    try {
      await executeVerificationSchedule({
        checks: (plan.checks ?? []) as PlannedVerificationCheck[],
        maxConcurrency: input.maxConcurrency ?? row.maxConcurrency,
        planApproved: verifiedPlanApproved,
        signal: controller.signal,
        changedFiles: plan.affectedFiles ?? [],
        affectedModules: plan.affectedModules ?? [],
        intelligence,
        baseline,
        onCheckStart: async (check) => {
          await prisma.verificationCheckResult.update({
            where: {
              runId_checkKey: { runId: row.id, checkKey: check.checkKey },
            },
            data: { status: "RUNNING", startedAt: new Date() },
          });
          emitVerificationEvent({
            type: "check.started",
            runId: row.id,
            timestamp: new Date().toISOString(),
            payload: { checkKey: check.checkKey, command: check.displayCommand },
          });
        },
        onCheckComplete: async (check, outcome) => {
          await prisma.verificationCheckResult.update({
            where: {
              runId_checkKey: { runId: row.id, checkKey: check.checkKey },
            },
            data: {
              commandExecutionId: outcome.commandExecutionId,
              status: toDbCheckStatus(outcome.status),
              exitCode: outcome.exitCode,
              stdout: outcome.stdout,
              stderr: outcome.stderr,
              stdoutTruncated: outcome.stdoutTruncated,
              stderrTruncated: outcome.stderrTruncated,
              durationMs: outcome.durationMs,
              timedOut: outcome.timedOut,
              cancelled: outcome.cancelled,
              failureAnalysis: outcome.failureAnalysis
                ? (outcome.failureAnalysis as unknown as Prisma.InputJsonValue)
                : undefined,
              summary: outcome.summary,
              errorMessage: outcome.errorMessage,
              completedAt: new Date(outcome.completedAt),
            },
          });
          emitVerificationEvent({
            type: "check.completed",
            runId: row.id,
            timestamp: outcome.completedAt,
            payload: {
              checkKey: check.checkKey,
              status: outcome.status,
              exitCode: outcome.exitCode,
              durationMs: outcome.durationMs,
            },
          });
        },
        executeCheck: async (check, signal) => {
          const checkStart = Date.now();
          const prepared = await createValidatedExecution({
            userId: input.userId,
            projectId: input.projectId,
            command: check.command,
            args: check.args,
            workingDirectory: check.workingDirectory,
            timeoutMs: check.timeoutMs,
          });

          if (prepared.execution.requiresApproval && verifiedPlanApproved) {
            await prisma.commandExecution.update({
              where: { id: prepared.execution.id },
              data: {
                approvedAt: new Date(),
                approvedByUserId: serverApproval.approvedByUserId ?? input.userId,
              },
            });
          }

          const stream = executePreparedCommandStream({
            userId: input.userId,
            projectId: input.projectId,
            executionId: prepared.execution.id,
            signal,
          });

          let exitCode: number | null = null;
          let stdout = "";
          let stderr = "";
          let execStatus = "failed";
          let errorMessage: string | null = null;
          let errorCode: string | null = null;

          for await (const evt of stream) {
            if (evt.type === "done") {
              exitCode = evt.execution.exitCode;
              stdout = evt.execution.stdout;
              stderr = evt.execution.stderr;
              execStatus = evt.execution.status;
              errorMessage = evt.execution.errorMessage;
              errorCode = evt.execution.errorCode;
            }
          }

          const timedOut = execStatus === "timed_out" || errorCode === "TIMEOUT";
          const cancelled = execStatus === "cancelled" || errorCode === "CANCELLED";

          return {
            commandExecutionId: prepared.execution.id,
            status: timedOut
              ? "timed_out"
              : cancelled
                ? "cancelled"
                : execStatus === "completed" && exitCode === 0
                  ? "completed"
                  : "failed",
            exitCode,
            stdout,
            stderr,
            durationMs: Date.now() - checkStart,
            errorMessage,
          };
        },
      });

      const finalChecks = (
        await prisma.verificationCheckResult.findMany({ where: { runId: row.id } })
      ).map(toCheckDTO);

      const durationMs = Date.now() - startedMs;
      const runCancelled = controller.signal.aborted;
      const finalStatus = computeOverallVerificationStatus({
        checks: finalChecks,
        runCancelled,
      });
      const summary = computeVerificationSummary(finalChecks, durationMs);
      const report = buildVerificationReport({
        runId: row.id,
        projectId: input.projectId,
        changeSetId: row.changeSetId,
        checks: finalChecks,
        affectedFiles: plan.affectedFiles ?? [],
        affectedModules: plan.affectedModules ?? [],
        baselineStatus: baseline.status,
        baselineRunId: baseline.baselineRunId,
        baselineSource: baseline.source,
        baselineRecordedAt: baseline.recordedAt,
        capability: plan.capability,
        runCancelled,
        overallStatusOverride: finalStatus,
        durationMs,
      });

      await prisma.verificationRun.update({
        where: { id: row.id },
        data: {
          status: toDbRunStatus(finalStatus),
          summary: summary as unknown as Prisma.InputJsonValue,
          report: report as unknown as Prisma.InputJsonValue,
          durationMs,
          completedAt: new Date(),
        },
      });

      emitVerificationEvent({
        type: runCancelled ? "run.cancelled" : "run.completed",
        runId: row.id,
        timestamp: new Date().toISOString(),
        payload: { status: finalStatus, durationMs },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Verification execution error.";
      const durationMs = Date.now() - startedMs;
      await prisma.verificationRun.update({
        where: { id: row.id },
        data: {
          status: controller.signal.aborted ? "CANCELLED" : "FAILED",
          errorCode: controller.signal.aborted ? "CANCELLED" : "EXECUTION_ERROR",
          errorMessage: msg.slice(0, 1000),
          durationMs,
          completedAt: new Date(),
        },
      });
      emitVerificationEvent({
        type: "run.completed",
        runId: row.id,
        timestamp: new Date().toISOString(),
        payload: {
          status: controller.signal.aborted ? "cancelled" : "failed",
          errorMessage: msg.slice(0, 300),
        },
      });
    } finally {
      getControllerMap().delete(row.id);
    }
  })();

  return getVerificationRun({
    userId: input.userId,
    projectId: input.projectId,
    runId: row.id,
  });
}

export async function cancelVerificationRun(input: {
  userId: string;
  projectId: string;
  runId: string;
  reason?: string;
}): Promise<VerificationRunDetailDTO> {
  const row = await prisma.verificationRun.findFirst({
    where: {
      id: input.runId,
      projectId: input.projectId,
      userId: input.userId,
    },
    include: { checks: true },
  });
  if (!row) {
    throw new VerificationError(
      "VERIFICATION_RUN_NOT_FOUND",
      "Verification run not found.",
      404
    );
  }

  const currentStatus = fromDbRunStatus(row.status);
  if (!isActiveRunStatus(currentStatus)) {
    return toRunDetailDTO(row);
  }

  const controller = getControllerMap().get(row.id);
  if (controller) {
    controller.abort();
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.verificationCheckResult.updateMany({
      where: {
        runId: row.id,
        status: { in: ["PENDING", "READY", "RUNNING"] },
      },
      data: {
        status: "CANCELLED",
        cancelled: true,
        summary: input.reason ?? "Cancelled by user.",
        completedAt: now,
      },
    });

    const updatedChecks = (
      await tx.verificationCheckResult.findMany({ where: { runId: row.id } })
    ).map(toCheckDTO);

    const plan = row.plan as unknown as VerificationPlanDTO;
    const summary = computeVerificationSummary(updatedChecks, row.durationMs);
    const report = buildVerificationReport({
      runId: row.id,
      projectId: input.projectId,
      changeSetId: row.changeSetId,
      checks: updatedChecks,
      affectedFiles: plan?.affectedFiles ?? [],
      affectedModules: plan?.affectedModules ?? [],
      baselineStatus: (row.baselineStatus as BaselineAvailabilityStatus) ?? "missing",
      baselineRunId: row.baselineRunId,
      baselineSource: row.baselineSource,
      baselineRecordedAt: row.baselineRecordedAt
        ? row.baselineRecordedAt.toISOString()
        : null,
      capability: plan?.capability ?? {
        source: row.source as ProjectSourceMode,
        canExecuteServerSide: row.source === "CREATED",
        requiresLocalBridge: row.source === "LOCAL",
        isReadOnly: row.source === "GITHUB",
        limitations: [],
      },
      runCancelled: true,
      overallStatusOverride: "cancelled",
      durationMs: row.startedAt ? now.getTime() - row.startedAt.getTime() : 0,
    });

    await tx.verificationRun.update({
      where: { id: row.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelledByUserId: input.userId,
        completedAt: now,
        summary: summary as unknown as Prisma.InputJsonValue,
        report: report as unknown as Prisma.InputJsonValue,
        errorCode: "CANCELLED",
        errorMessage: input.reason ?? "Verification run cancelled by user.",
      },
    });
  });

  emitVerificationEvent({
    type: "run.cancelled",
    runId: row.id,
    timestamp: now.toISOString(),
    payload: { reason: input.reason ?? "Cancelled by user." },
  });

  return getVerificationRun({
    userId: input.userId,
    projectId: input.projectId,
    runId: row.id,
  });
}
