import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import type {
  Prisma,
  RecoveryApprovalLevel as DbApprovalLevel,
  RecoveryItem,
  RecoveryItemStatus as DbItemStatus,
  RecoveryOperationType as DbOpType,
  RecoveryReason as DbReason,
  RecoveryRiskLevel as DbRiskLevel,
  RecoveryRun,
  RecoveryRunStatus as DbRunStatus,
  RecoveryTargetType as DbTargetType,
} from "@/generated/prisma/client";
import type { FileTreeNode } from "@/lib/project-types";
import {
  computeContentFingerprint,
  getUtf8ByteLength,
} from "@/lib/agent/tools/security/file-security";
import {
  ensurePathInTree,
  removePathFromTree,
  renamePathInTree,
} from "@/lib/agent/tools/adapters/tree-utils";
import { recordFileOperation } from "@/lib/agent/tools/history/change-history";
import { createVerificationRun } from "@/lib/agent/verification/verification-service";
import { buildRecoveryPlan } from "@/lib/agent/recovery/recovery-planner";
import {
  executeRecoverySequence,
  reconcileInterruptedItem,
  type RecoveryMutationAdapter,
} from "@/lib/agent/recovery/recovery-executor";
import {
  assertValidRecoveryTransition,
  canApproveRecovery,
  canCancelRecovery,
  canExecuteRecovery,
  computeAggregateRecoveryStatus,
  computeRecoveryCounts,
  isActiveRecoveryStatus,
} from "@/lib/agent/recovery/recovery-lifecycle";
import { redactRecoverySecrets } from "@/lib/agent/recovery/recovery-conflicts";
import {
  RecoveryError,
  type ProjectSourceMode,
  type RecoveryApprovalLevel,
  type RecoveryConflictDTO,
  type RecoveryEventDTO,
  type RecoveryExpectedVerificationDTO,
  type RecoveryItemDTO,
  type RecoveryItemPlanInput,
  type RecoveryItemStatus,
  type RecoveryLiveFileState,
  type RecoveryOperationType,
  type RecoveryPlanDTO,
  type RecoveryReason,
  type RecoveryReportDTO,
  type RecoveryResolutionAction,
  type RecoveryRiskLevel,
  type RecoveryRunDetailDTO,
  type RecoveryRunStatus,
  type RecoveryRunSummaryDTO,
  type RecoveryTargetType,
  type RecoveryVerificationOutcomeStatus,
  type RecoveryVerificationSummaryDTO,
} from "@/lib/agent/recovery/recovery-types";

const LOCK_TTL_MS = 5 * 60 * 1000;

const activeCancelFlags =
  globalThis as unknown as {
    __patchRecoveryCancelled?: Set<string>;
  };

function getCancelSet(): Set<string> {
  if (!activeCancelFlags.__patchRecoveryCancelled) {
    activeCancelFlags.__patchRecoveryCancelled = new Set();
  }
  return activeCancelFlags.__patchRecoveryCancelled;
}

function toDbRunStatus(s: RecoveryRunStatus): DbRunStatus {
  return s.toUpperCase() as DbRunStatus;
}
function fromDbRunStatus(s: DbRunStatus): RecoveryRunStatus {
  return s.toLowerCase() as RecoveryRunStatus;
}
function toDbItemStatus(s: RecoveryItemStatus): DbItemStatus {
  return s.toUpperCase() as DbItemStatus;
}
function fromDbItemStatus(s: DbItemStatus): RecoveryItemStatus {
  return s.toLowerCase() as RecoveryItemStatus;
}
function toDbOp(o: RecoveryOperationType): DbOpType {
  return o.toUpperCase() as DbOpType;
}
function fromDbOp(o: DbOpType): RecoveryOperationType {
  return o.toLowerCase() as RecoveryOperationType;
}
function toDbRisk(r: RecoveryRiskLevel): DbRiskLevel {
  return r.toUpperCase() as DbRiskLevel;
}
function fromDbRisk(r: DbRiskLevel): RecoveryRiskLevel {
  return r.toLowerCase() as RecoveryRiskLevel;
}
function toDbApproval(a: RecoveryApprovalLevel): DbApprovalLevel {
  return a.toUpperCase() as DbApprovalLevel;
}
function fromDbApproval(a: DbApprovalLevel): RecoveryApprovalLevel {
  return a.toLowerCase() as RecoveryApprovalLevel;
}
function toDbTargetType(t: RecoveryTargetType): DbTargetType {
  return t.toUpperCase() as DbTargetType;
}
function fromDbTargetType(t: DbTargetType): RecoveryTargetType {
  return t.toLowerCase() as RecoveryTargetType;
}
function toDbReason(r: RecoveryReason): DbReason {
  return r.toUpperCase() as DbReason;
}
function fromDbReason(r: DbReason): RecoveryReason {
  return r.toLowerCase() as RecoveryReason;
}

function asTree(value: unknown): FileTreeNode[] {
  return Array.isArray(value) ? (value as FileTreeNode[]) : [];
}

function toItemDTO(row: RecoveryItem): RecoveryItemDTO {
  return {
    id: row.id,
    recoveryRunId: row.recoveryRunId,
    itemKey: row.itemKey,
    sourceItemId: row.sourceItemId,
    fileOperationId: row.fileOperationId,
    operation: fromDbOp(row.operation),
    status: fromDbItemStatus(row.status),
    path: row.path,
    newPath: row.newPath,
    recoveryOrder: row.recoveryOrder,
    dependsOn: Array.isArray(row.dependsOn) ? (row.dependsOn as string[]) : [],
    originalExists: row.originalExists,
    originalFingerprint: row.originalFingerprint,
    expectedCurrentFp: row.expectedCurrentFp,
    currentFingerprint: row.currentFingerprint,
    expectedRestoreFp: row.expectedRestoreFp,
    actualRestoredFp: row.actualRestoredFp,
    snapshotAvailable: row.snapshotAvailable,
    snapshotTruncated: row.snapshotTruncated,
    riskLevel: fromDbRisk(row.riskLevel),
    conflicts: Array.isArray(row.conflicts)
      ? (row.conflicts as unknown as RecoveryConflictDTO[])
      : [],
    resolutionAction: row.resolutionAction,
    resolutionNote: row.resolutionNote,
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    resultAction: row.resultAction,
    revertOperationId: row.revertOperationId,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    attemptCount: row.attemptCount,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
  };
}

function toSummaryDTO(
  row: RecoveryRun & { items: RecoveryItem[] }
): RecoveryRunSummaryDTO {
  const itemDTOs = row.items.map(toItemDTO);
  const conflicts = Array.isArray(row.conflicts)
    ? (row.conflicts as unknown as RecoveryConflictDTO[])
    : [];

  return {
    id: row.id,
    projectId: row.projectId,
    source: row.source as ProjectSourceMode,
    targetType: fromDbTargetType(row.targetType),
    targetId: row.targetId,
    changeSetId: row.changeSetId,
    executionId: row.executionId,
    verificationRunId: row.verificationRunId,
    postVerificationRunId: row.postVerificationRunId,
    reason: fromDbReason(row.reason),
    title: row.title,
    summaryText: row.summaryText,
    status: fromDbRunStatus(row.status),
    riskLevel: fromDbRisk(row.riskLevel),
    approvalLevel: fromDbApproval(row.approvalLevel),
    isGlobalAtomic: row.isGlobalAtomic,
    counts: computeRecoveryCounts(itemDTOs),
    conflictCount: conflicts.length,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    startedAt: row.startedAt ? row.startedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDetailDTO(
  row: RecoveryRun & {
    items: RecoveryItem[];
    events: Array<{
      id: string;
      seq: number;
      type: string;
      itemKey: string | null;
      payload: Prisma.JsonValue;
      createdAt: Date;
    }>;
  }
): RecoveryRunDetailDTO {
  const items = [...row.items]
    .sort((a, b) => a.recoveryOrder - b.recoveryOrder || a.itemKey.localeCompare(b.itemKey))
    .map(toItemDTO);
  const events: RecoveryEventDTO[] = [...row.events]
    .sort((a, b) => a.seq - b.seq)
    .map((e) => ({
      id: e.id,
      seq: e.seq,
      type: e.type,
      itemKey: e.itemKey,
      payload: (e.payload as Record<string, unknown>) ?? {},
      createdAt: e.createdAt.toISOString(),
    }));

  return {
    ...toSummaryDTO(row),
    plan: (row.plan as unknown as RecoveryPlanDTO) ?? ({} as RecoveryPlanDTO),
    conflicts: Array.isArray(row.conflicts)
      ? (row.conflicts as unknown as RecoveryConflictDTO[])
      : [],
    risks: Array.isArray(row.risks) ? (row.risks as string[]) : [],
    expectedVerification: Array.isArray(row.expectedVerification)
      ? (row.expectedVerification as unknown as RecoveryExpectedVerificationDTO[])
      : [],
    verificationOutcome:
      (row.verificationOutcome as unknown as RecoveryVerificationSummaryDTO | null) ??
      null,
    report: (row.report as unknown as RecoveryReportDTO | null) ?? null,
    decisionId: row.decisionId,
    approvalNote: row.approvalNote,
    cancellationReason: row.cancellationReason,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    items,
    events,
  };
}

async function appendRecoveryEvent(
  recoveryRunId: string,
  type: string,
  payload: Record<string, unknown>,
  itemKey?: string | null
): Promise<void> {
  const last = await prisma.recoveryEvent.findFirst({
    where: { recoveryRunId },
    orderBy: { seq: "desc" },
    select: { seq: true },
  });
  await prisma.recoveryEvent.create({
    data: {
      id: crypto.randomUUID(),
      recoveryRunId,
      seq: (last?.seq ?? 0) + 1,
      type,
      itemKey: itemKey ?? null,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
  });
}

async function loadOwnedRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
}) {
  const run = await prisma.recoveryRun.findFirst({
    where: {
      id: input.recoveryId,
      projectId: input.projectId,
      userId: input.userId,
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });
  if (!run) {
    throw new RecoveryError("RECOVERY_NOT_FOUND", "Recovery run not found.", 404);
  }
  return run;
}

function mapChangeSetOpToRecoveryOp(
  op: "CREATE" | "MODIFY" | "DELETE" | "RENAME"
): RecoveryOperationType {
  switch (op) {
    case "CREATE":
      return "create";
    case "MODIFY":
      return "update";
    case "DELETE":
      return "delete";
    case "RENAME":
      return "rename";
  }
}

function mapFileOpToRecoveryOp(
  op:
    | "CREATE_FILE"
    | "EDIT_FILE"
    | "DELETE_FILE"
    | "RENAME_FILE"
    | "CREATE_DIRECTORY"
    | "RENAME_DIRECTORY"
    | "ROLLBACK"
): RecoveryOperationType | null {
  switch (op) {
    case "CREATE_FILE":
      return "create";
    case "EDIT_FILE":
      return "update";
    case "DELETE_FILE":
      return "delete";
    case "RENAME_FILE":
      return "rename";
    case "CREATE_DIRECTORY":
      return "create_directory";
    case "RENAME_DIRECTORY":
      return "rename_directory";
    case "ROLLBACK":
      return null;
  }
}

async function inspectCreatedProjectPaths(
  projectId: string,
  paths: string[]
): Promise<Record<string, RecoveryLiveFileState>> {
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { fileTree: true },
  });
  const tree = asTree(project?.fileTree);
  const files = await prisma.projectFile.findMany({
    where: { projectId, path: { in: uniquePaths } },
    select: { path: true, content: true, size: true },
  });
  const fileMap = new Map(files.map((f) => [f.path, f]));

  const states: Record<string, RecoveryLiveFileState> = {};
  for (const p of uniquePaths) {
    const file = fileMap.get(p);
    if (file) {
      states[p] = {
        exists: true,
        kind: "file",
        fingerprint: await computeContentFingerprint(file.content),
        size: file.size,
        parentExists: true,
      };
      continue;
    }

    const dirNode = tree.find((n) => n.path === p && n.type === "dir");
    if (dirNode) {
      const prefix = `${p}/`;
      const hasChildren =
        tree.some((n) => n.path.startsWith(prefix)) ||
        (await prisma.projectFile.count({
          where: { projectId, path: { startsWith: prefix } },
        })) > 0;
      states[p] = {
        exists: true,
        kind: "dir",
        fingerprint: null,
        isEmptyDir: !hasChildren,
        parentExists: true,
      };
      continue;
    }

    states[p] = {
      exists: false,
      fingerprint: null,
      parentExists: true,
    };
  }
  return states;
}

function createCreatedDbRecoveryAdapter(
  projectId: string,
  userId: string
): RecoveryMutationAdapter {
  return {
    source: "CREATED",
    async inspectPath(relativePath: string): Promise<RecoveryLiveFileState> {
      const map = await inspectCreatedProjectPaths(projectId, [relativePath]);
      return map[relativePath] ?? { exists: false, fingerprint: null, parentExists: true };
    },
    async removeFile(relativePath: string) {
      await prisma.$transaction(async (tx) => {
        const proj = await tx.project.findFirst({
          where: { id: projectId, userId },
          select: { fileTree: true },
        });
        if (!proj) throw new Error("Project not found.");
        const existing = await tx.projectFile.findUnique({
          where: { projectId_path: { projectId, path: relativePath } },
        });
        if (existing) {
          await tx.projectFile.delete({ where: { id: existing.id } });
        }
        const nextTree = removePathFromTree(asTree(proj.fileTree), relativePath, "file");
        await tx.project.update({
          where: { id: projectId },
          data: {
            fileTree: nextTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
      });
      return {
        action: `Removed created file "${relativePath}".`,
        restoredFp: null,
      };
    },
    async writeFile(relativePath: string, content: string) {
      const size = getUtf8ByteLength(content);
      await prisma.$transaction(async (tx) => {
        const proj = await tx.project.findFirst({
          where: { id: projectId, userId },
          select: { fileTree: true },
        });
        if (!proj) throw new Error("Project not found.");
        await tx.projectFile.upsert({
          where: { projectId_path: { projectId, path: relativePath } },
          create: { projectId, path: relativePath, content, size },
          update: { content, size },
        });
        const nextTree = ensurePathInTree(asTree(proj.fileTree), relativePath, "file", size);
        await tx.project.update({
          where: { id: projectId },
          data: {
            fileTree: nextTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
      });
      return {
        action: `Restored "${relativePath}" from authoritative snapshot.`,
        restoredFp: await computeContentFingerprint(content),
      };
    },
    async renamePath(fromPath: string, toPath: string) {
      let restoredFp: string | null = null;
      await prisma.$transaction(async (tx) => {
        const proj = await tx.project.findFirst({
          where: { id: projectId, userId },
          select: { fileTree: true },
        });
        if (!proj) throw new Error("Project not found.");
        const moved = await tx.projectFile.findUnique({
          where: { projectId_path: { projectId, path: fromPath } },
        });
        if (!moved) {
          throw new Error(`Cannot reverse rename: "${fromPath}" no longer exists.`);
        }
        await tx.projectFile.update({
          where: { id: moved.id },
          data: { path: toPath },
        });
        restoredFp = await computeContentFingerprint(moved.content);
        const nextTree = renamePathInTree(asTree(proj.fileTree), fromPath, toPath, "file");
        await tx.project.update({
          where: { id: projectId },
          data: {
            fileTree: nextTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
      });
      return {
        action: `Renamed "${fromPath}" back to "${toPath}".`,
        restoredFp,
      };
    },
    async removeEmptyDirectory(relativePath: string) {
      await prisma.$transaction(async (tx) => {
        const proj = await tx.project.findFirst({
          where: { id: projectId, userId },
          select: { fileTree: true },
        });
        if (!proj) throw new Error("Project not found.");
        const nextTree = removePathFromTree(asTree(proj.fileTree), relativePath, "dir");
        await tx.project.update({
          where: { id: projectId },
          data: {
            fileTree: nextTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
      });
      return {
        action: `Removed empty directory "${relativePath}".`,
        restoredFp: null,
      };
    },
  };
}

export function buildRecoveryReport(input: {
  run: RecoveryRun & { items: RecoveryItem[] };
  verification?: RecoveryVerificationSummaryDTO | null;
}): RecoveryReportDTO {
  const status = fromDbRunStatus(input.run.status);
  const items = input.run.items.map(toItemDTO);
  const allConflicts = items.flatMap((i) => i.conflicts);

  const recoveredFiles = items
    .filter((i) => i.status === "recovered")
    .map((i) => ({
      itemKey: i.itemKey,
      operation: i.operation,
      path: i.path,
      newPath: i.newPath,
      action: i.resultAction ?? "Recovered.",
      restoredFingerprint: i.actualRestoredFp,
    }));

  const unrecoveredFiles = items
    .filter((i) => i.status !== "recovered")
    .map((i) => ({
      itemKey: i.itemKey,
      operation: i.operation,
      path: i.path,
      newPath: i.newPath,
      status: i.status,
      reason:
        i.errorMessage ??
        i.conflicts[0]?.message ??
        (i.status === "skipped" ? "Skipped by user decision." : "Not yet recovered."),
    }));

  const failures = items
    .filter((i) => i.status === "failed" || i.status === "uncertain")
    .map((i) => ({
      itemKey: i.itemKey,
      path: i.path,
      errorCode: i.errorCode,
      errorMessage: i.errorMessage,
    }));

  const verification = input.verification ?? null;
  let outcome: RecoveryVerificationOutcomeStatus = "not_run";
  if (status === "conflict") {
    outcome = "recovery_blocked_by_conflicts";
  } else if (status === "partially_recovered") {
    outcome = verification?.outcome ?? "recovery_partial";
  } else if (verification) {
    outcome = verification.outcome;
  } else if (status === "recovered") {
    outcome = "verification_unavailable";
  }

  const remainingRisks: string[] = [];
  if (!input.run.isGlobalAtomic && items.length > 1) {
    remainingRisks.push(
      "Multi-file recovery is not globally atomic; verify cross-file consistency."
    );
  }
  if (unrecoveredFiles.length > 0) {
    remainingRisks.push(
      `${unrecoveredFiles.length} file(s) remain unrecovered and may contain partial or conflicting state.`
    );
  }
  if (!verification || verification.outcome === "verification_unavailable") {
    remainingRisks.push(
      "Post-recovery verification has not passed yet. Do not assume project health solely from file restoration."
    );
  }
  if (verification?.outcome === "recovery_verified_failed") {
    remainingRisks.push(
      "Files were restored, but post-recovery verification failed. Manual inspection is required."
    );
  }

  const recommendations: string[] = [];
  if (allConflicts.some((c) => c.severity === "blocking")) {
    recommendations.push(
      "Review each blocking conflict and choose skip, keep_current, or manually reconcile the file."
    );
  }
  if (failures.length > 0) {
    recommendations.push("Inspect failed or uncertain items and run reconciliation before retrying.");
  }
  if (!verification && status === "recovered") {
    recommendations.push("Run Stage 10.5 project verification to confirm repository health.");
  }

  return {
    recoveryId: input.run.id,
    status,
    outcome,
    generatedAt: new Date().toISOString(),
    summary:
      status === "recovered"
        ? `Recovered ${recoveredFiles.length}/${items.length} file(s).`
        : `Recovery finished with status "${status}": ${recoveredFiles.length} recovered, ${unrecoveredFiles.length} unrecovered.`,
    isGlobalAtomic: input.run.isGlobalAtomic,
    recoveredFiles,
    unrecoveredFiles,
    conflicts: allConflicts,
    failures,
    verification,
    remainingRisks,
    recommendations,
  };
}

/**
 * Generates a read-only, inspectable Recovery Plan and persists it in DB.
 * NEVER mutates project files.
 */
export async function createRecoveryPlan(input: {
  userId: string;
  projectId: string;
  targetType: RecoveryTargetType;
  targetId: string;
  reason: RecoveryReason;
  title?: string;
  idempotencyKey?: string;
  itemKeys?: string[];
}): Promise<RecoveryRunDetailDTO> {
  if (input.idempotencyKey) {
    const existing = await prisma.recoveryRun.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        userId: input.userId,
        projectId: input.projectId,
      },
      include: {
        items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
        events: { orderBy: [{ seq: "asc" }] },
      },
    });
    if (existing) {
      return toDetailDTO(existing);
    }
  }

  const project = await prisma.project.findFirst({
    where: { id: input.projectId, userId: input.userId },
    select: { id: true, source: true, name: true },
  });
  if (!project) {
    throw new RecoveryError("PROJECT_NOT_FOUND", "Project not found.", 404);
  }
  const source = project.source as ProjectSourceMode;

  let changeSetId: string | null = null;
  let executionId: string | null = null;
  let verificationRunId: string | null = null;
  let title = input.title ?? "Safe Recovery Plan";
  const planInputs: RecoveryItemPlanInput[] = [];
  let isPartialTarget = false;

  if (input.targetType === "change_set") {
    const cs = await prisma.changeSet.findFirst({
      where: { id: input.targetId, projectId: input.projectId, userId: input.userId },
      include: { items: { orderBy: [{ executionOrder: "asc" }] } },
    });
    if (!cs) {
      throw new RecoveryError("TARGET_NOT_FOUND", "Change Set not found.", 404);
    }
    changeSetId = cs.id;
    executionId = cs.executionId;
    title = input.title ?? `Recover Change Set: ${cs.title}`;
    isPartialTarget = cs.status === "PARTIALLY_APPLIED" || cs.status === "FAILED";

    const selectedKeys = input.itemKeys?.length ? new Set(input.itemKeys) : null;
    const candidateItems = cs.items.filter(
      (i) =>
        (i.status === "APPLIED" || i.status === "FAILED" || i.status === "CONFLICT") &&
        (!selectedKeys || selectedKeys.has(i.itemKey))
    );

    const fileOpIds = candidateItems
      .map((i) => i.fileOperationId)
      .filter((id): id is string => Boolean(id));
    const fileOps = fileOpIds.length
      ? await prisma.fileOperationRecord.findMany({
          where: { id: { in: fileOpIds }, projectId: input.projectId, userId: input.userId },
        })
      : [];
    const fileOpMap = new Map(fileOps.map((fo) => [fo.id, fo]));

    for (const item of candidateItems) {
      const fo = item.fileOperationId ? fileOpMap.get(item.fileOperationId) : null;
      const snapshotContent = fo?.previousContent ?? item.originalContent ?? null;
      const snapshotTruncated = Boolean(fo?.backupTruncated || item.snapshotTruncated);
      const snapshotAvailable =
        item.operation === "CREATE" ||
        item.operation === "RENAME" ||
        (snapshotContent !== null && !snapshotTruncated);

      planInputs.push({
        itemKey: item.itemKey,
        sourceItemId: item.id,
        fileOperationId: item.fileOperationId,
        operation: mapChangeSetOpToRecoveryOp(item.operation),
        path: item.path,
        newPath: item.newPath,
        dependsOn: Array.isArray(item.dependsOn) ? (item.dependsOn as string[]) : [],
        originalExists: item.originalExists,
        originalFingerprint: fo?.previousFingerprint ?? item.originalHash,
        expectedCurrentFingerprint: fo?.newFingerprint ?? item.appliedHash ?? item.proposedHash,
        snapshotAvailable,
        snapshotTruncated,
        snapshotContent: source === "CREATED" ? snapshotContent : null,
        executionOrder: item.executionOrder,
      });
    }
  } else if (input.targetType === "verification_run") {
    const vr = await prisma.verificationRun.findFirst({
      where: { id: input.targetId, projectId: input.projectId, userId: input.userId },
      select: { id: true, changeSetId: true, title: true },
    });
    if (!vr) {
      throw new RecoveryError("TARGET_NOT_FOUND", "Verification run not found.", 404);
    }
    verificationRunId = vr.id;
    title = input.title ?? `Recover after Verification: ${vr.title}`;
    if (vr.changeSetId) {
      return createRecoveryPlan({
        ...input,
        targetType: "change_set",
        targetId: vr.changeSetId,
        reason: "failed_verification",
        title,
      });
    }
  } else if (input.targetType === "execution") {
    const exec = await prisma.agentExecution.findFirst({
      where: { id: input.targetId, projectId: input.projectId, userId: input.userId },
      select: { id: true, title: true, planId: true },
    });
    if (!exec) {
      throw new RecoveryError("TARGET_NOT_FOUND", "Execution not found.", 404);
    }
    executionId = exec.id;
    title = input.title ?? `Recover Execution: ${exec.title}`;
    const ops = exec.planId
      ? await prisma.fileOperationRecord.findMany({
          where: {
            projectId: input.projectId,
            userId: input.userId,
            planId: exec.planId,
            status: "APPLIED",
            operation: { not: "ROLLBACK" },
          },
          orderBy: { createdAt: "asc" },
        })
      : [];

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const mappedOp = mapFileOpToRecoveryOp(op.operation);
      if (!mappedOp) continue;
      planInputs.push({
        itemKey: `op_${op.id.slice(0, 8)}`,
        sourceItemId: op.id,
        fileOperationId: op.id,
        operation: mappedOp,
        path: op.path,
        newPath: op.newPath,
        dependsOn: [],
        originalExists: op.operation !== "CREATE_FILE" && op.operation !== "CREATE_DIRECTORY",
        originalFingerprint: op.previousFingerprint,
        expectedCurrentFingerprint: op.newFingerprint,
        snapshotAvailable:
          op.operation === "CREATE_FILE" ||
          op.operation === "CREATE_DIRECTORY" ||
          op.operation === "RENAME_FILE" ||
          (op.previousContent !== null && !op.backupTruncated),
        snapshotTruncated: op.backupTruncated,
        snapshotContent: source === "CREATED" ? op.previousContent : null,
        executionOrder: i,
      });
    }
  } else if (input.targetType === "file_operation") {
    const op = await prisma.fileOperationRecord.findFirst({
      where: { id: input.targetId, projectId: input.projectId, userId: input.userId },
    });
    if (!op) {
      throw new RecoveryError("TARGET_NOT_FOUND", "File operation not found.", 404);
    }
    const mappedOp = mapFileOpToRecoveryOp(op.operation);
    if (!mappedOp) {
      throw new RecoveryError(
        "UNSUPPORTED_OPERATION",
        "Cannot create a recovery plan for a rollback record itself.",
        400
      );
    }
    title = input.title ?? `Recover File Operation: ${op.path}`;
    planInputs.push({
      itemKey: `op_${op.id.slice(0, 8)}`,
      sourceItemId: op.id,
      fileOperationId: op.id,
      operation: mappedOp,
      path: op.path,
      newPath: op.newPath,
      dependsOn: [],
      originalExists: op.operation !== "CREATE_FILE" && op.operation !== "CREATE_DIRECTORY",
      originalFingerprint: op.previousFingerprint,
      expectedCurrentFingerprint: op.newFingerprint,
      snapshotAvailable:
        op.operation === "CREATE_FILE" ||
        op.operation === "CREATE_DIRECTORY" ||
        op.operation === "RENAME_FILE" ||
        (op.previousContent !== null && !op.backupTruncated),
      snapshotTruncated: op.backupTruncated,
      snapshotContent: source === "CREATED" ? op.previousContent : null,
      executionOrder: 0,
    });
  }

  // Prevent duplicate active recovery on the same target
  const activeDuplicate = await prisma.recoveryRun.findFirst({
    where: {
      userId: input.userId,
      projectId: input.projectId,
      targetType: toDbTargetType(input.targetType),
      targetId: input.targetId,
      status: { in: ["PENDING", "PLANNING", "AWAITING_APPROVAL", "APPROVED", "RUNNING"] },
    },
    select: { id: true, status: true },
  });
  if (activeDuplicate) {
    throw new RecoveryError(
      "RECOVERY_CONCURRENT_OPERATION",
      `An active recovery (${activeDuplicate.status.toLowerCase()}) already exists for this target.`,
      409,
      { existingRecoveryId: activeDuplicate.id }
    );
  }

  const allPaths = planInputs.flatMap((i) => (i.newPath ? [i.path, i.newPath] : [i.path]));
  const liveStates =
    source === "CREATED"
      ? await inspectCreatedProjectPaths(input.projectId, allPaths)
      : {};

  const baselineExists = Boolean(
    await prisma.verificationRun.findFirst({
      where: {
        projectId: input.projectId,
        status: { in: ["PASSED", "FAILED", "PARTIALLY_PASSED"] },
      },
      select: { id: true },
    })
  );

  const recoveryId = crypto.randomUUID();
  const { plan, plannedItems } = await buildRecoveryPlan({
    recoveryId,
    projectId: input.projectId,
    source,
    targetType: input.targetType,
    targetId: input.targetId,
    changeSetId,
    executionId,
    verificationRunId,
    reason: input.reason,
    items: planInputs,
    liveStates,
    bridgeAvailable: false, // Server never has direct local FS handle
    isPartialRecovery: isPartialTarget,
    hasBaselineVerification: baselineExists,
  });

  const initialStatus: RecoveryRunStatus = !plan.adapterSupported
    ? "conflict"
    : plan.recoverableFiles === 0 && plan.conflictedFiles > 0
      ? "conflict"
      : "awaiting_approval";

  const created = await prisma.recoveryRun.create({
    data: {
      id: recoveryId,
      userId: input.userId,
      projectId: input.projectId,
      source: project.source,
      targetType: toDbTargetType(input.targetType),
      targetId: input.targetId,
      changeSetId,
      executionId,
      verificationRunId,
      reason: toDbReason(input.reason),
      title,
      summaryText: `${plan.recoverableFiles}/${plan.totalFiles} file(s) safely recoverable${plan.conflictedFiles > 0 ? `, ${plan.conflictedFiles} conflicted` : ""}.`,
      status: toDbRunStatus(initialStatus),
      riskLevel: toDbRisk(plan.riskLevel),
      approvalLevel: toDbApproval(plan.approvalLevel),
      idempotencyKey: input.idempotencyKey ?? null,
      isGlobalAtomic: false,
      plan: plan as unknown as Prisma.InputJsonValue,
      conflicts: plan.conflicts as unknown as Prisma.InputJsonValue,
      risks: plan.risks as unknown as Prisma.InputJsonValue,
      expectedVerification: plan.expectedVerification as unknown as Prisma.InputJsonValue,
      items: {
        create: plannedItems.map((item) => ({
          id: crypto.randomUUID(),
          itemKey: item.itemKey,
          sourceItemId: item.sourceItemId,
          fileOperationId: item.fileOperationId,
          operation: toDbOp(item.operation),
          status: toDbItemStatus(item.initialStatus),
          path: item.path,
          newPath: item.newPath,
          recoveryOrder: item.recoveryOrder,
          dependsOn: item.dependsOn as unknown as Prisma.InputJsonValue,
          originalExists: item.originalExists,
          originalFingerprint: item.originalFingerprint,
          expectedCurrentFp: item.expectedCurrentFp,
          currentFingerprint: item.currentFingerprint,
          expectedRestoreFp: item.expectedRestoreFp,
          snapshotAvailable: item.snapshotAvailable,
          snapshotTruncated: item.snapshotTruncated,
          snapshotContent: item.snapshotContent,
          riskLevel: toDbRisk(item.riskLevel),
          conflicts: item.conflicts as unknown as Prisma.InputJsonValue,
        })),
      },
      events: {
        create: {
          id: crypto.randomUUID(),
          seq: 1,
          type: "plan_created",
          payload: {
            totalFiles: plan.totalFiles,
            recoverableFiles: plan.recoverableFiles,
            conflictedFiles: plan.conflictedFiles,
            riskLevel: plan.riskLevel,
            approvalLevel: plan.approvalLevel,
          } as unknown as Prisma.InputJsonValue,
        },
      },
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });

  return toDetailDTO(created);
}

export async function listRecoveryRuns(input: {
  userId: string;
  projectId: string;
  changeSetId?: string;
  executionId?: string;
  status?: RecoveryRunStatus;
  limit?: number;
}): Promise<RecoveryRunSummaryDTO[]> {
  const runs = await prisma.recoveryRun.findMany({
    where: {
      userId: input.userId,
      projectId: input.projectId,
      ...(input.changeSetId ? { changeSetId: input.changeSetId } : {}),
      ...(input.executionId ? { executionId: input.executionId } : {}),
      ...(input.status ? { status: toDbRunStatus(input.status) } : {}),
    },
    include: { items: true },
    orderBy: { createdAt: "desc" },
    take: input.limit ?? 25,
  });
  return runs.map(toSummaryDTO);
}

export async function getRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  return toDetailDTO(run);
}

export async function approveRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  approved: boolean;
  note?: string;
  acknowledgeHighRisk?: boolean;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  const currentStatus = fromDbRunStatus(run.status);

  if (!canApproveRecovery(currentStatus)) {
    throw new RecoveryError(
      "INVALID_RECOVERY_TRANSITION",
      `Recovery run in status "${currentStatus}" cannot be approved or rejected.`,
      409
    );
  }

  if (!input.approved) {
    assertValidRecoveryTransition(currentStatus, "cancelled");
    const updated = await prisma.recoveryRun.update({
      where: { id: run.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledByUserId: input.userId,
        cancellationReason: input.note ?? "Rejected by user during approval.",
      },
      include: {
        items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
        events: { orderBy: [{ seq: "asc" }] },
      },
    });
    await appendRecoveryEvent(run.id, "recovery_rejected", { note: input.note ?? null });
    return toDetailDTO(updated);
  }

  const riskLevel = fromDbRisk(run.riskLevel);
  if (run.source !== "CREATED") {
    throw new RecoveryError(
      "RECOVERY_UNSUPPORTED_ADAPTER",
      run.source === "LOCAL"
        ? "Local project recovery must execute via the browser filesystem bridge."
        : "GitHub projects are read-only and cannot be recovered.",
      403
    );
  }

  if (riskLevel === "high" && !input.acknowledgeHighRisk) {
    throw new RecoveryError(
      "HIGH_RISK_ACK_REQUIRED",
      "High-risk recovery requires explicit acknowledgement before approval.",
      403
    );
  }

  const recoverableItems = run.items.filter(
    (i) => i.status === "PLANNED" || i.status === "READY"
  );
  if (recoverableItems.length === 0) {
    throw new RecoveryError(
      "RECOVERY_CONFLICT_BLOCKED",
      "No safely recoverable items remain. Resolve conflicts before approving.",
      409
    );
  }

  assertValidRecoveryTransition(currentStatus, "approved");

  const updated = await prisma.recoveryRun.update({
    where: { id: run.id },
    data: {
      status: "APPROVED",
      approvedAt: new Date(),
      approvedByUserId: input.userId,
      approvalNote: input.note ?? null,
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });

  await appendRecoveryEvent(run.id, "recovery_approved", {
    riskLevel,
    acknowledgeHighRisk: Boolean(input.acknowledgeHighRisk),
    note: input.note ?? null,
  });

  return toDetailDTO(updated);
}

export async function executeRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  skipConflicted?: boolean;
  retryFailedOnly?: boolean;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  const currentStatus = fromDbRunStatus(run.status);

  if (run.source !== "CREATED") {
    throw new RecoveryError(
      "RECOVERY_UNSUPPORTED_ADAPTER",
      run.source === "LOCAL"
        ? "Local project recovery must execute via the browser filesystem bridge."
        : "GitHub projects are read-only and cannot be recovered.",
      403
    );
  }

  if (!canExecuteRecovery(currentStatus)) {
    throw new RecoveryError(
      "INVALID_RECOVERY_TRANSITION",
      `Recovery run in status "${currentStatus}" must be approved before execution.`,
      409
    );
  }

  // Acquire exclusive recovery lock with expiry
  const now = new Date();
  const lockToken = crypto.randomUUID();
  const lockClaimed = await prisma.recoveryRun.updateMany({
    where: {
      id: run.id,
      OR: [{ lockToken: null }, { lockExpiresAt: { lt: now } }],
    },
    data: {
      status: "RUNNING",
      lockToken,
      lockAcquiredAt: now,
      lockExpiresAt: new Date(now.getTime() + LOCK_TTL_MS),
      startedAt: run.startedAt ?? now,
    },
  });
  if (lockClaimed.count === 0) {
    throw new RecoveryError(
      "RECOVERY_CONCURRENT_OPERATION",
      "Another recovery execution is already holding the lock for this run.",
      409
    );
  }

  getCancelSet().delete(run.id);
  await appendRecoveryEvent(run.id, "recovery_started", {
    skipConflicted: input.skipConflicted !== false,
    retryFailedOnly: Boolean(input.retryFailedOnly),
  });

  const adapter = createCreatedDbRecoveryAdapter(input.projectId, input.userId);
  try {
    const execResult = await executeRecoverySequence({
      items: run.items.map((i) => ({
        id: i.id,
        itemKey: i.itemKey,
        operation: fromDbOp(i.operation),
        path: i.path,
        newPath: i.newPath,
        recoveryOrder: i.recoveryOrder,
        dependsOn: Array.isArray(i.dependsOn) ? (i.dependsOn as string[]) : [],
        originalExists: i.originalExists,
        originalFingerprint: i.originalFingerprint,
        expectedCurrentFp: i.expectedCurrentFp,
        expectedRestoreFp: i.expectedRestoreFp,
        snapshotAvailable: i.snapshotAvailable,
        snapshotTruncated: i.snapshotTruncated,
        snapshotContent: i.snapshotContent,
        status: fromDbItemStatus(i.status),
        resolutionAction: i.resolutionAction,
        conflicts: Array.isArray(i.conflicts)
          ? (i.conflicts as unknown as RecoveryConflictDTO[])
          : [],
        attemptCount: i.attemptCount,
      })),
      adapter,
      skipConflicted: input.skipConflicted,
      retryFailedOnly: input.retryFailedOnly,
      isCancelled: () => getCancelSet().has(run.id),
      onItemUpdate: async (res) => {
        const dbItem = run.items.find((i) => i.itemKey === res.itemKey);
        if (!dbItem) return;

        let revertOpId: string | null = null;
        if (res.status === "recovered") {
          const hist = await recordFileOperation({
            projectId: input.projectId,
            userId: input.userId,
            source: "CREATED",
            operation: "rollback",
            status: "applied",
            path: dbItem.path,
            newPath: dbItem.newPath,
            summary: `[Recovery ${run.id.slice(0, 8)}] ${res.resultAction ?? "Recovered."}`,
            previousFingerprint: dbItem.expectedCurrentFp,
            newFingerprint: res.actualRestoredFp,
            revertsOperationId: dbItem.fileOperationId,
          }).catch(() => null);
          revertOpId = hist?.id ?? null;

          if (run.changeSetId && dbItem.sourceItemId) {
            await prisma.changeSetItem
              .update({
                where: { id: dbItem.sourceItemId },
                data: { status: "ROLLED_BACK", rolledBackAt: new Date() },
              })
              .catch(() => null);
          }
        }

        await prisma.recoveryItem.update({
          where: { id: dbItem.id },
          data: {
            status: toDbItemStatus(res.status),
            currentFingerprint: res.currentFingerprint,
            actualRestoredFp: res.actualRestoredFp,
            resultAction: res.resultAction,
            revertOperationId: revertOpId ?? dbItem.revertOperationId,
            conflicts: res.conflicts as unknown as Prisma.InputJsonValue,
            errorCode: res.errorCode,
            errorMessage: res.errorMessage,
            attemptCount: res.attemptCount,
            completedAt:
              res.status === "recovered" ||
              res.status === "skipped" ||
              res.status === "conflict" ||
              res.status === "failed"
                ? new Date()
                : null,
          },
        });

        await appendRecoveryEvent(
          run.id,
          `item_${res.status}`,
          {
            path: dbItem.path,
            errorCode: res.errorCode,
            action: res.resultAction,
          },
          res.itemKey
        );
      },
    });

    const refreshed = await loadOwnedRecoveryRun(input);
    const report = buildRecoveryReport({
      run: { ...refreshed, status: toDbRunStatus(execResult.finalStatus) },
    });

    const finalized = await prisma.recoveryRun.update({
      where: { id: run.id },
      data: {
        status: toDbRunStatus(execResult.finalStatus),
        lockToken: null,
        lockExpiresAt: null,
        completedAt:
          execResult.finalStatus === "recovered" ||
          execResult.finalStatus === "cancelled"
            ? new Date()
            : null,
        cancelledAt: execResult.cancelled ? new Date() : run.cancelledAt,
        summaryText: report.summary,
        report: report as unknown as Prisma.InputJsonValue,
      },
      include: {
        items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
        events: { orderBy: [{ seq: "asc" }] },
      },
    });

    // If tied to a Change Set and completely recovered, mark Change Set ROLLED_BACK
    if (run.changeSetId && execResult.finalStatus === "recovered") {
      await prisma.changeSet
        .update({
          where: { id: run.changeSetId },
          data: { status: "ROLLED_BACK", rolledBackAt: new Date() },
        })
        .catch(() => null);
    }

    await appendRecoveryEvent(run.id, "recovery_finished", {
      finalStatus: execResult.finalStatus,
      recoveredCount: execResult.recoveredCount,
      conflictCount: execResult.conflictCount,
      failedCount: execResult.failedCount,
      skippedCount: execResult.skippedCount,
    });

    return toDetailDTO(finalized);
  } catch (err) {
    const safeErr = redactRecoverySecrets(
      err instanceof Error ? err.message : "Unexpected recovery execution error."
    );
    await prisma.recoveryRun.update({
      where: { id: run.id },
      data: {
        status: "FAILED",
        lockToken: null,
        lockExpiresAt: null,
        errorCode: "RECOVERY_EXECUTION_ERROR",
        errorMessage: safeErr,
      },
    });
    throw err;
  } finally {
    getCancelSet().delete(run.id);
  }
}

export async function cancelRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  reason?: string;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  const currentStatus = fromDbRunStatus(run.status);

  if (!canCancelRecovery(currentStatus)) {
    throw new RecoveryError(
      "INVALID_RECOVERY_TRANSITION",
      `Recovery run in status "${currentStatus}" cannot be cancelled.`,
      409
    );
  }

  if (currentStatus === "running") {
    getCancelSet().add(run.id);
    await appendRecoveryEvent(run.id, "cancellation_requested", {
      reason: input.reason ?? null,
    });
    return toDetailDTO(run);
  }

  const anyRecovered = run.items.some((i) => i.status === "RECOVERED");
  const nextStatus: RecoveryRunStatus = anyRecovered
    ? "partially_recovered"
    : "cancelled";

  const updated = await prisma.recoveryRun.update({
    where: { id: run.id },
    data: {
      status: toDbRunStatus(nextStatus),
      lockToken: null,
      lockExpiresAt: null,
      cancelledAt: new Date(),
      cancelledByUserId: input.userId,
      cancellationReason: input.reason ?? "Cancelled by user.",
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });
  await appendRecoveryEvent(run.id, "recovery_cancelled", {
    nextStatus,
    reason: input.reason ?? null,
  });
  return toDetailDTO(updated);
}

/**
 * Reconciles interrupted `RUNNING` or `UNCERTAIN` items against actual live state.
 * Never blindly retries ambiguous operations.
 */
export async function reconcileRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  note?: string;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  if (run.source !== "CREATED") {
    throw new RecoveryError(
      "RECOVERY_UNSUPPORTED_ADAPTER",
      "Server-side reconciliation is only available for CREATED projects.",
      403
    );
  }

  const adapter = createCreatedDbRecoveryAdapter(input.projectId, input.userId);
  const candidates = run.items.filter(
    (i) => i.status === "RUNNING" || i.status === "UNCERTAIN" || i.status === "FAILED"
  );

  for (const item of candidates) {
    const rec = await reconcileInterruptedItem({
      item: {
        id: item.id,
        itemKey: item.itemKey,
        operation: fromDbOp(item.operation),
        path: item.path,
        newPath: item.newPath,
        recoveryOrder: item.recoveryOrder,
        dependsOn: Array.isArray(item.dependsOn) ? (item.dependsOn as string[]) : [],
        originalExists: item.originalExists,
        originalFingerprint: item.originalFingerprint,
        expectedCurrentFp: item.expectedCurrentFp,
        expectedRestoreFp: item.expectedRestoreFp,
        snapshotAvailable: item.snapshotAvailable,
        snapshotTruncated: item.snapshotTruncated,
        snapshotContent: item.snapshotContent,
        status: fromDbItemStatus(item.status),
        conflicts: [],
        attemptCount: item.attemptCount,
      },
      adapter,
    });

    await prisma.recoveryItem.update({
      where: { id: item.id },
      data: {
        status: toDbItemStatus(rec.nextStatus),
        currentFingerprint: rec.currentFingerprint,
        resultAction: rec.note,
      },
    });
    await appendRecoveryEvent(
      run.id,
      "item_reconciled",
      { classification: rec.classification, nextStatus: rec.nextStatus, note: rec.note },
      item.itemKey
    );
  }

  const refreshed = await loadOwnedRecoveryRun(input);
  const nextStatus = computeAggregateRecoveryStatus(
    refreshed.items.map((i) => ({ status: fromDbItemStatus(i.status) }))
  );

  const updated = await prisma.recoveryRun.update({
    where: { id: run.id },
    data: {
      status: toDbRunStatus(
        isActiveRecoveryStatus(nextStatus) ? "partially_recovered" : nextStatus
      ),
      lockToken: null,
      lockExpiresAt: null,
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });

  return toDetailDTO(updated);
}

export async function resolveRecoveryConflict(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  itemKey: string;
  action: RecoveryResolutionAction;
  note?: string;
  acknowledgeRisk?: boolean;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  const item = run.items.find((i) => i.itemKey === input.itemKey);
  if (!item) {
    throw new RecoveryError("ITEM_NOT_FOUND", `Recovery item "${input.itemKey}" not found.`, 404);
  }

  if (input.action === "retry_after_ack" && !input.acknowledgeRisk) {
    throw new RecoveryError(
      "RISK_ACK_REQUIRED",
      "Explicit risk acknowledgement is required before retrying a conflicted item.",
      403
    );
  }

  const nextItemStatus: RecoveryItemStatus =
    input.action === "retry_after_ack" ? "ready" : "skipped";

  await prisma.recoveryItem.update({
    where: { id: item.id },
    data: {
      status: toDbItemStatus(nextItemStatus),
      resolutionAction: input.action,
      resolutionNote: input.note ?? null,
      resolvedAt: new Date(),
      resolvedByUserId: input.userId,
    },
  });

  await appendRecoveryEvent(
    run.id,
    "conflict_resolved",
    { action: input.action, note: input.note ?? null, nextItemStatus },
    item.itemKey
  );

  const refreshed = await loadOwnedRecoveryRun(input);
  const hasReady = refreshed.items.some(
    (i) => i.status === "READY" || i.status === "PLANNED"
  );
  const nextRunStatus: RecoveryRunStatus = hasReady
    ? "awaiting_approval"
    : computeAggregateRecoveryStatus(
        refreshed.items.map((i) => ({ status: fromDbItemStatus(i.status) }))
      );

  const updated = await prisma.recoveryRun.update({
    where: { id: run.id },
    data: { status: toDbRunStatus(nextRunStatus) },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });

  return toDetailDTO(updated);
}

/**
 * Integrates with Stage 10.5 Project-Wide Verification after recovery.
 * Never modifies source files automatically to fix verification failures.
 */
export async function verifyRecoveryRun(input: {
  userId: string;
  projectId: string;
  recoveryId: string;
  autoStart?: boolean;
  maxConcurrency?: number;
}): Promise<RecoveryRunDetailDTO> {
  const run = await loadOwnedRecoveryRun(input);
  const status = fromDbRunStatus(run.status);

  if (status === "conflict") {
    throw new RecoveryError(
      "RECOVERY_CONFLICT_BLOCKED",
      "Cannot verify a recovery run that is currently blocked by unresolved conflicts.",
      409
    );
  }

  const affectedFiles = Array.from(
    new Set(
      run.items.flatMap((i) => (i.newPath ? [i.path, i.newPath] : [i.path]))
    )
  );

  let outcome: RecoveryVerificationSummaryDTO;
  try {
    const vRun = await createVerificationRun({
      userId: input.userId,
      projectId: input.projectId,
      title: `Post-Recovery Verification: ${run.title}`,
      changeSetId: run.changeSetId ?? undefined,
      baselineRunId: run.verificationRunId ?? undefined,
      changedFiles: affectedFiles,
      maxConcurrency: input.maxConcurrency,
      autoStart: input.autoStart ?? true,
      planApproved: true,
    });

    const isPassed = vRun.status === "passed";
    const isFailed =
      vRun.status === "failed" ||
      vRun.status === "timed_out" ||
      vRun.status === "partially_passed";

    const vOutcome: RecoveryVerificationOutcomeStatus =
      status === "partially_recovered"
        ? "recovery_partial"
        : isPassed
          ? "recovery_verified_passed"
          : isFailed
            ? "recovery_verified_failed"
            : "verification_unavailable";

    outcome = {
      outcome: vOutcome,
      postVerificationRunId: vRun.id,
      baselineVerificationRunId: run.verificationRunId,
      status: vRun.status,
      passedChecks: vRun.summary.passed,
      failedChecks: vRun.summary.failed,
      totalChecks: vRun.summary.total,
      baselineMatched:
        run.verificationRunId ? vRun.baselineStatus === "available" : null,
      summary:
        vOutcome === "recovery_verified_passed"
          ? "Recovery completed and post-recovery verification passed."
          : vOutcome === "recovery_verified_failed"
            ? "Recovery restored files, but post-recovery verification failed. Manual inspection is required."
            : vOutcome === "recovery_partial"
              ? "Recovery was partial; verification ran against the partially recovered workspace."
              : "Verification checks were unavailable or did not run.",
      limitations: [
        "Stage 10.6 does not automatically modify source files to fix verification failures.",
      ],
      verifiedAt: new Date().toISOString(),
    };
  } catch (err) {
    outcome = {
      outcome:
        status === "partially_recovered"
          ? "recovery_partial"
          : "verification_unavailable",
      postVerificationRunId: null,
      baselineVerificationRunId: run.verificationRunId,
      status: "unavailable",
      passedChecks: 0,
      failedChecks: 0,
      totalChecks: 0,
      baselineMatched: null,
      summary: `Post-recovery verification unavailable: ${redactRecoverySecrets(
        err instanceof Error ? err.message : "unknown error"
      )}`,
      limitations: [
        "Project health cannot be confirmed until verification runs successfully.",
      ],
      verifiedAt: new Date().toISOString(),
    };
  }

  const report = buildRecoveryReport({ run, verification: outcome });
  const updated = await prisma.recoveryRun.update({
    where: { id: run.id },
    data: {
      postVerificationRunId: outcome.postVerificationRunId,
      verificationOutcome: outcome as unknown as Prisma.InputJsonValue,
      report: report as unknown as Prisma.InputJsonValue,
    },
    include: {
      items: { orderBy: [{ recoveryOrder: "asc" }, { itemKey: "asc" }] },
      events: { orderBy: [{ seq: "asc" }] },
    },
  });

  await appendRecoveryEvent(run.id, "verification_completed", {
    outcome: outcome.outcome,
    postVerificationRunId: outcome.postVerificationRunId,
    status: outcome.status,
  });

  return toDetailDTO(updated);
}
