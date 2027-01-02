import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  EngineeringReadinessStatus as DbReadinessStatus,
  EngineeringReport as DbEngineeringReport,
  Prisma,
} from "@/generated/prisma/client";
import { loadOwnedProject } from "@/lib/projects/adapters/adapter-helpers";
import {
  aggregateEngineeringEvidence,
  computeSourceFingerprint,
  type EngineeringAggregationInput,
} from "@/lib/agent/review/review-aggregator";
import { evaluateEngineeringReadiness } from "@/lib/agent/review/readiness-evaluator";
import { redactReviewText, redactReviewValue } from "@/lib/agent/review/review-redaction";
import {
  EngineeringReviewError,
  type EngineeringEvidenceItem,
  type EngineeringOperationType,
  type EngineeringReadinessStatus,
  type EngineeringReportDTO,
  type EngineeringReportListItemDTO,
} from "@/lib/agent/review/review-types";

function buildScopeKey(input: {
  operationType: EngineeringOperationType;
  changeSetId?: string | null;
  executionId?: string | null;
  planId?: string | null;
  verificationRunId?: string | null;
  recoveryRunId?: string | null;
}): string {
  const parts: string[] = [input.operationType];
  if (input.changeSetId) parts.push(`cs:${input.changeSetId}`);
  if (input.executionId) parts.push(`exec:${input.executionId}`);
  if (input.planId) parts.push(`plan:${input.planId}`);
  if (input.verificationRunId) parts.push(`ver:${input.verificationRunId}`);
  if (input.recoveryRunId) parts.push(`rec:${input.recoveryRunId}`);
  return parts.join("|");
}

function toDto(row: DbEngineeringReport): EngineeringReportDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    changeSetId: row.changeSetId,
    executionId: row.executionId,
    planId: row.planId,
    verificationRunId: row.verificationRunId,
    recoveryRunId: row.recoveryRunId,
    operationType: row.operationType as EngineeringOperationType,
    scopeKey: row.scopeKey,
    title: row.title,
    summaryText: row.summaryText,
    readinessStatus: row.readinessStatus as EngineeringReadinessStatus,
    version: row.version,
    isStale: row.isStale,
    staleReason: row.staleReason,
    sourceFingerprint: row.sourceFingerprint,
    summary: row.summary as unknown as EngineeringReportDTO["summary"],
    readiness: row.readiness as unknown as EngineeringReportDTO["readiness"],
    changeSummary: row.changeSummary as unknown as EngineeringReportDTO["changeSummary"],
    reviewAudit: row.reviewAudit as unknown as EngineeringReportDTO["reviewAudit"],
    verificationAudit: row.verificationAudit as unknown as EngineeringReportDTO["verificationAudit"],
    recoveryAudit: row.recoveryAudit as unknown as EngineeringReportDTO["recoveryAudit"],
    securityFindings: row.securityFindings as unknown as EngineeringReportDTO["securityFindings"],
    evidence: row.evidence as unknown as EngineeringReportDTO["evidence"],
    limitations: row.limitations as unknown as EngineeringReportDTO["limitations"],
    generatedAt: row.generatedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toListItem(row: DbEngineeringReport): EngineeringReportListItemDTO {
  const readiness = (row.readiness ?? {}) as { blockers?: unknown[]; warnings?: unknown[] };
  const evidence = Array.isArray(row.evidence) ? row.evidence : [];
  return {
    id: row.id,
    projectId: row.projectId,
    operationType: row.operationType as EngineeringOperationType,
    scopeKey: row.scopeKey,
    title: row.title,
    summaryText: row.summaryText,
    readinessStatus: row.readinessStatus as EngineeringReadinessStatus,
    version: row.version,
    isStale: row.isStale,
    staleReason: row.staleReason,
    changeSetId: row.changeSetId,
    executionId: row.executionId,
    planId: row.planId,
    verificationRunId: row.verificationRunId,
    recoveryRunId: row.recoveryRunId,
    evidenceCount: evidence.length,
    blockerCount: Array.isArray(readiness.blockers) ? readiness.blockers.length : 0,
    warningCount: Array.isArray(readiness.warnings) ? readiness.warnings.length : 0,
    generatedAt: row.generatedAt.toISOString(),
  };
}

async function loadScopedAggregationInput(input: {
  userId: string;
  projectId: string;
  operationType: EngineeringOperationType;
  changeSetId?: string | null;
  executionId?: string | null;
  planId?: string | null;
  verificationRunId?: string | null;
  recoveryRunId?: string | null;
}): Promise<EngineeringAggregationInput> {
  const project = await loadOwnedProject(input.projectId, input.userId);

  // Verify explicit linked IDs strictly belong to this project & user
  if (input.changeSetId) {
    const cs = await prisma.changeSet.findFirst({
      where: { id: input.changeSetId, projectId: project.id, userId: input.userId },
      select: { id: true },
    });
    if (!cs) {
      throw new EngineeringReviewError(
        "CHANGE_SET_NOT_FOUND",
        "Linked Change Set was not found in this project.",
        404
      );
    }
  }
  if (input.executionId) {
    const ex = await prisma.agentExecution.findFirst({
      where: { id: input.executionId, projectId: project.id, userId: input.userId },
      select: { id: true },
    });
    if (!ex) {
      throw new EngineeringReviewError(
        "EXECUTION_NOT_FOUND",
        "Linked Agent Execution was not found in this project.",
        404
      );
    }
  }
  if (input.planId) {
    const pl = await prisma.agentTaskPlan.findFirst({
      where: { id: input.planId, projectId: project.id, userId: input.userId },
      select: { id: true },
    });
    if (!pl) {
      throw new EngineeringReviewError(
        "PLAN_NOT_FOUND",
        "Linked Engineering Plan was not found in this project.",
        404
      );
    }
  }
  if (input.verificationRunId) {
    const vr = await prisma.verificationRun.findFirst({
      where: { id: input.verificationRunId, projectId: project.id, userId: input.userId },
      select: { id: true },
    });
    if (!vr) {
      throw new EngineeringReviewError(
        "VERIFICATION_RUN_NOT_FOUND",
        "Linked Verification Run was not found in this project.",
        404
      );
    }
  }
  if (input.recoveryRunId) {
    const rr = await prisma.recoveryRun.findFirst({
      where: { id: input.recoveryRunId, projectId: project.id, userId: input.userId },
      select: { id: true },
    });
    if (!rr) {
      throw new EngineeringReviewError(
        "RECOVERY_RUN_NOT_FOUND",
        "Linked Recovery Run was not found in this project.",
        404
      );
    }
  }

  const [plans, executions, decisions, changeSets, fileOperations, verificationRuns, recoveryRuns, scans] =
    await Promise.all([
      prisma.agentTaskPlan.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.planId ? { id: input.planId } : {}),
        },
        select: {
          id: true,
          projectId: true,
          parentPlanId: true,
          title: true,
          objective: true,
          expectedOutcome: true,
          status: true,
          version: true,
          overallComplexity: true,
          risks: true,
          missingInformation: true,
          validationWarnings: true,
          sourceContext: true,
          approvedAt: true,
          approvedByUserId: true,
          rejectedAt: true,
          rejectionReason: true,
          createdAt: true,
          updatedAt: true,
          tasks: {
            select: {
              taskKey: true,
              title: true,
              status: true,
              riskLevel: true,
              fileReferences: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.agentExecution.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.executionId ? { id: input.executionId } : {}),
          ...(input.planId && !input.executionId ? { planId: input.planId } : {}),
        },
        include: {
          tasks: {
            select: {
              id: true,
              taskKey: true,
              title: true,
              status: true,
              riskLevel: true,
              recoveryAttempts: true,
              relevantFilePaths: true,
              errorMessage: true,
            },
          },
          approvals: {
            select: {
              id: true,
              kind: true,
              riskCategory: true,
              title: true,
              reason: true,
              decision: true,
              decidedByUserId: true,
              decisionNote: true,
              decidedAt: true,
              affectedFiles: true,
              createdAt: true,
            },
          },
          verifications: {
            select: {
              id: true,
              checkType: true,
              command: true,
              status: true,
              exitCode: true,
              durationMs: true,
              summary: true,
              errorMessage: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.agentDecision.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.executionId ? { executionId: input.executionId } : {}),
          ...(input.planId && !input.executionId ? { planId: input.planId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.changeSet.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.changeSetId ? { id: input.changeSetId } : {}),
          ...(input.executionId && !input.changeSetId ? { executionId: input.executionId } : {}),
          ...(input.planId && !input.changeSetId && !input.executionId ? { planId: input.planId } : {}),
        },
        include: {
          items: {
            select: {
              id: true,
              itemKey: true,
              operation: true,
              status: true,
              path: true,
              newPath: true,
              summary: true,
              dependsOn: true,
              diffStats: true,
              fileOperationId: true,
              conflictDetails: true,
            },
          },
          revisions: {
            select: {
              id: true,
              version: true,
              action: true,
              summary: true,
              actorUserId: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 25,
          },
          reviews: {
            select: {
              id: true,
              projectId: true,
              reviewerUserId: true,
              decision: true,
              summary: true,
              changeSetVersion: true,
              isStale: true,
              staleReason: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 25,
          },
          reviewComments: {
            select: {
              id: true,
              projectId: true,
              itemId: true,
              filePath: true,
              body: true,
              isResolved: true,
              isOutdated: true,
              authorUserId: true,
              lineNumber: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
        orderBy: { updatedAt: "desc" },
        take: 15,
      }),
      prisma.fileOperationRecord.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.planId ? { planId: input.planId } : {}),
        },
        select: {
          id: true,
          projectId: true,
          planId: true,
          operation: true,
          status: true,
          path: true,
          newPath: true,
          summary: true,
          previousFingerprint: true,
          newFingerprint: true,
          diffStats: true,
          metadata: true,
          revertsOperationId: true,
          errorCode: true,
          errorMessage: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.verificationRun.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.verificationRunId ? { id: input.verificationRunId } : {}),
          ...(input.changeSetId && !input.verificationRunId ? { changeSetId: input.changeSetId } : {}),
        },
        include: {
          checks: {
            select: {
              id: true,
              checkKey: true,
              category: true,
              name: true,
              displayCommand: true,
              required: true,
              status: true,
              exitCode: true,
              durationMs: true,
              timedOut: true,
              cancelled: true,
              summary: true,
              errorMessage: true,
              failureAnalysis: true,
              createdAt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.recoveryRun.findMany({
        where: {
          projectId: project.id,
          userId: input.userId,
          ...(input.recoveryRunId ? { id: input.recoveryRunId } : {}),
          ...(input.changeSetId && !input.recoveryRunId ? { changeSetId: input.changeSetId } : {}),
          ...(input.executionId && !input.recoveryRunId && !input.changeSetId ? { executionId: input.executionId } : {}),
        },
        include: {
          items: {
            select: {
              id: true,
              itemKey: true,
              operation: true,
              status: true,
              path: true,
              newPath: true,
              conflicts: true,
              resultAction: true,
              errorMessage: true,
              snapshotAvailable: true,
              snapshotTruncated: true,
            },
          },
          events: {
            select: {
              id: true,
              seq: true,
              type: true,
              itemKey: true,
              payload: true,
              createdAt: true,
            },
            orderBy: { seq: "asc" },
            take: 100,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.projectScan.findMany({
        where: { projectId: project.id, userId: input.userId },
        select: {
          id: true,
          projectId: true,
          status: true,
          completeness: true,
          fileCount: true,
          analyzedFileCount: true,
          warningCount: true,
          errorMessage: true,
          completedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

  return {
    project: {
      id: project.id,
      userId: project.userId,
      name: project.name,
      source: project.source,
    },
    operationType: input.operationType,
    plans: plans.map((p) => ({
      ...p,
      approvedAt: p.approvedAt?.toISOString() ?? null,
      rejectedAt: p.rejectedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })),
    executions: executions.map((e) => ({
      ...e,
      startedAt: e.startedAt?.toISOString() ?? null,
      completedAt: e.completedAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      approvals: e.approvals.map((a) => ({
        ...a,
        decidedAt: a.decidedAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
      verifications: e.verifications.map((v) => ({
        ...v,
        createdAt: v.createdAt.toISOString(),
      })),
    })),
    decisions: decisions.map((d) => ({
      ...d,
      submittedAt: d.submittedAt?.toISOString() ?? null,
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
    })),
    changeSets: changeSets.map((c) => ({
      ...c,
      approvedAt: c.approvedAt?.toISOString() ?? null,
      rejectedAt: c.rejectedAt?.toISOString() ?? null,
      appliedAt: c.appliedAt?.toISOString() ?? null,
      rolledBackAt: c.rolledBackAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      revisions: c.revisions.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      reviews: c.reviews.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
      reviewComments: c.reviewComments.map((cm) => ({ ...cm, createdAt: cm.createdAt.toISOString() })),
    })),
    fileOperations: fileOperations.map((f) => ({
      ...f,
      createdAt: f.createdAt.toISOString(),
    })),
    verificationRuns: verificationRuns.map((v) => ({
      ...v,
      startedAt: v.startedAt?.toISOString() ?? null,
      completedAt: v.completedAt?.toISOString() ?? null,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
      checks: v.checks.map((chk) => ({ ...chk, createdAt: chk.createdAt.toISOString() })),
    })),
    recoveryRuns: recoveryRuns.map((r) => ({
      ...r,
      approvedAt: r.approvedAt?.toISOString() ?? null,
      startedAt: r.startedAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
      events: r.events.map((ev) => ({ ...ev, createdAt: ev.createdAt.toISOString() })),
    })),
    scans: scans.map((s) => ({
      ...s,
      completedAt: s.completedAt?.toISOString() ?? null,
      createdAt: s.createdAt.toISOString(),
    })),
  };
}

export async function generateEngineeringReport(input: {
  userId: string;
  projectId: string;
  operationType: EngineeringOperationType;
  changeSetId?: string;
  executionId?: string;
  planId?: string;
  verificationRunId?: string;
  recoveryRunId?: string;
  title?: string;
  idempotencyKey?: string;
  requireApproval?: boolean;
}): Promise<EngineeringReportDTO> {
  if (input.idempotencyKey) {
    const existing = await prisma.engineeringReport.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        projectId: input.projectId,
        userId: input.userId,
      },
    });
    if (existing) return toDto(existing);
  }

  const aggInput = await loadScopedAggregationInput(input);
  const aggregated = aggregateEngineeringEvidence(aggInput);
  const readiness = evaluateEngineeringReadiness(aggregated, {
    requireApproval: input.requireApproval ?? true,
  });

  const scopeKey = buildScopeKey(input);
  const title =
    input.title?.trim() ||
    `Engineering Review — ${aggregated.summary.scopeLabel}`.slice(0, 160);
  const summaryText = redactReviewText(
    `${readiness.status}: ${aggregated.changeSummary.totalFilesChanged} file(s) changed, verification ${aggregated.verificationAudit.outcome}, review ${aggregated.reviewAudit.status}${aggregated.recoveryAudit.recoveryRequired ? ", recovery involved" : ""}.`
  );

  const created = await prisma.$transaction(async (tx) => {
    const latest = await tx.engineeringReport.findFirst({
      where: { projectId: input.projectId, scopeKey },
      orderBy: { version: "desc" },
      select: { version: true },
    });
    const nextVersion = (latest?.version ?? 0) + 1;

    // Mark prior versions for the same scope stale so no outdated report appears current
    if (nextVersion > 1) {
      await tx.engineeringReport.updateMany({
        where: { projectId: input.projectId, scopeKey, isStale: false },
        data: {
          isStale: true,
          staleReason: `Superseded by report version v${nextVersion}.`,
        },
      });
    }

    return tx.engineeringReport.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        changeSetId: input.changeSetId ?? null,
        executionId: input.executionId ?? null,
        planId: input.planId ?? null,
        verificationRunId: input.verificationRunId ?? null,
        recoveryRunId: input.recoveryRunId ?? null,
        operationType: input.operationType,
        scopeKey,
        title,
        summaryText,
        readinessStatus: readiness.status as DbReadinessStatus,
        version: nextVersion,
        isStale: false,
        sourceFingerprint: aggregated.sourceFingerprint,
        idempotencyKey: input.idempotencyKey ?? null,
        summary: redactReviewValue(aggregated.summary) as unknown as Prisma.InputJsonValue,
        readiness: redactReviewValue(readiness) as unknown as Prisma.InputJsonValue,
        changeSummary: redactReviewValue(aggregated.changeSummary) as unknown as Prisma.InputJsonValue,
        reviewAudit: redactReviewValue(aggregated.reviewAudit) as unknown as Prisma.InputJsonValue,
        verificationAudit: redactReviewValue(aggregated.verificationAudit) as unknown as Prisma.InputJsonValue,
        recoveryAudit: redactReviewValue(aggregated.recoveryAudit) as unknown as Prisma.InputJsonValue,
        securityFindings: redactReviewValue(aggregated.securityFindings) as unknown as Prisma.InputJsonValue,
        evidence: redactReviewValue(aggregated.evidence) as unknown as Prisma.InputJsonValue,
        limitations: redactReviewValue(readiness.limitations) as unknown as Prisma.InputJsonValue,
        generatedAt: new Date(),
      },
    });
  });

  return toDto(created);
}

export async function listEngineeringReports(input: {
  userId: string;
  projectId: string;
  operationType?: EngineeringOperationType;
  readinessStatus?: EngineeringReadinessStatus;
  changeSetId?: string;
  executionId?: string;
  planId?: string;
  includeStale?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{ reports: EngineeringReportListItemDTO[]; total: number }> {
  await loadOwnedProject(input.projectId, input.userId);

  const where: Prisma.EngineeringReportWhereInput = {
    projectId: input.projectId,
    userId: input.userId,
    ...(input.operationType ? { operationType: input.operationType } : {}),
    ...(input.readinessStatus ? { readinessStatus: input.readinessStatus as DbReadinessStatus } : {}),
    ...(input.changeSetId ? { changeSetId: input.changeSetId } : {}),
    ...(input.executionId ? { executionId: input.executionId } : {}),
    ...(input.planId ? { planId: input.planId } : {}),
    ...(input.includeStale === false ? { isStale: false } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.engineeringReport.findMany({
      where,
      orderBy: { generatedAt: "desc" },
      take: Math.min(Math.max(input.limit ?? 20, 1), 50),
      skip: Math.max(input.offset ?? 0, 0),
    }),
    prisma.engineeringReport.count({ where }),
  ]);

  return { reports: rows.map(toListItem), total };
}

export async function getEngineeringReport(input: {
  userId: string;
  projectId: string;
  reportId: string;
  checkFreshness?: boolean;
}): Promise<EngineeringReportDTO> {
  await loadOwnedProject(input.projectId, input.userId);
  const row = await prisma.engineeringReport.findFirst({
    where: {
      id: input.reportId,
      projectId: input.projectId,
      userId: input.userId,
    },
  });
  if (!row) {
    throw new EngineeringReviewError(
      "REPORT_NOT_FOUND",
      "Engineering report not found.",
      404
    );
  }

  if (input.checkFreshness !== false && !row.isStale) {
    const aggInput = await loadScopedAggregationInput({
      userId: input.userId,
      projectId: input.projectId,
      operationType: row.operationType as EngineeringOperationType,
      changeSetId: row.changeSetId,
      executionId: row.executionId,
      planId: row.planId,
      verificationRunId: row.verificationRunId,
      recoveryRunId: row.recoveryRunId,
    });
    const currentFingerprint = computeSourceFingerprint(aggInput);
    if (currentFingerprint !== row.sourceFingerprint) {
      const updated = await prisma.engineeringReport.update({
        where: { id: row.id },
        data: {
          isStale: true,
          staleReason: "Underlying source evidence changed after this report was generated.",
        },
      });
      return toDto(updated);
    }
  }

  return toDto(row);
}

export async function refreshEngineeringReport(input: {
  userId: string;
  projectId: string;
  reportId: string;
}): Promise<EngineeringReportDTO> {
  const existing = await getEngineeringReport({
    userId: input.userId,
    projectId: input.projectId,
    reportId: input.reportId,
    checkFreshness: false,
  });

  return generateEngineeringReport({
    userId: input.userId,
    projectId: input.projectId,
    operationType: existing.operationType,
    changeSetId: existing.changeSetId ?? undefined,
    executionId: existing.executionId ?? undefined,
    planId: existing.planId ?? undefined,
    verificationRunId: existing.verificationRunId ?? undefined,
    recoveryRunId: existing.recoveryRunId ?? undefined,
    title: existing.title,
  });
}

export async function getReportEvidence(input: {
  userId: string;
  projectId: string;
  reportId: string;
  evidenceId?: string;
  type?: string;
}): Promise<{ evidence: EngineeringEvidenceItem[] }> {
  const report = await getEngineeringReport({
    userId: input.userId,
    projectId: input.projectId,
    reportId: input.reportId,
    checkFreshness: false,
  });
  let items = report.evidence;
  if (input.evidenceId) {
    items = items.filter((e) => e.id === input.evidenceId);
    if (items.length === 0) {
      throw new EngineeringReviewError(
        "EVIDENCE_NOT_FOUND",
        "Evidence item not found in this report.",
        404
      );
    }
  }
  if (input.type) {
    items = items.filter((e) => e.type === input.type);
  }
  return { evidence: items };
}
