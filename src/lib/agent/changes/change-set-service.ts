import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import type {
  ChangeSetItemOperation,
  ChangeSetItemStatus,
  ChangeSetStatus as DbChangeSetStatus,
  Prisma,
  ProjectSource as DbProjectSource,
} from "@/generated/prisma/client";
import { loadOwnedProject } from "@/lib/projects/adapters/adapter-helpers";
import { fromDbProjectSource } from "@/lib/projects/types";
import { getServerFileOperationAdapter } from "@/lib/agent/tools/adapters/file-operation-registry";
import {
  MAX_BACKUP_CONTENT_BYTES,
  type DiffStatsDTO,
} from "@/lib/agent/tools/types/file-operation-types";
import {
  computeContentFingerprint,
  getUtf8ByteLength,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";
import { generateFileDiff } from "@/lib/agent/tools/diff/diff-generator";
import { recordFileOperation } from "@/lib/agent/tools/history/change-history";
import { rollbackFileOperation } from "@/lib/agent/tools/history/rollback-service";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import { runImpactAnalysis } from "@/lib/agent/intelligence/impact-analyzer";
import {
  ChangeSetError,
  type ChangeSetConflict,
  type ChangeSetDetailDTO,
  type ChangeSetImpactSummary,
  type ChangeSetItemDTO,
  type ChangeSetItemInput,
  type ChangeSetItemStatus as DomainItemStatus,
  type ChangeSetOperation,
  type ChangeSetRevisionDTO,
  type ChangeSetStatus,
  type ChangeSetSummaryDTO,
  type LiveFileState,
} from "@/lib/agent/changes/change-set-types";
import {
  assertValidTransition,
  canApplyChangeSet,
  canApproveChangeSet,
  canEditChangeSet,
  canRollbackChangeSet,
  canSubmitForApproval,
  computeAggregateStatusAfterApply,
  summarizeItemCounts,
} from "@/lib/agent/changes/change-set-lifecycle";
import {
  detectChangeSetConflicts,
  type ValidatedChangeSetItem,
} from "@/lib/agent/changes/change-set-conflicts";

function toDbStatus(status: ChangeSetStatus): DbChangeSetStatus {
  return status.toUpperCase() as DbChangeSetStatus;
}

function fromDbStatus(status: DbChangeSetStatus): ChangeSetStatus {
  return status.toLowerCase() as ChangeSetStatus;
}

function toDbOp(op: ChangeSetOperation): ChangeSetItemOperation {
  return op.toUpperCase() as ChangeSetItemOperation;
}

function fromDbOp(op: ChangeSetItemOperation): ChangeSetOperation {
  return op.toLowerCase() as ChangeSetOperation;
}

function toDbItemStatus(status: DomainItemStatus): ChangeSetItemStatus {
  return status.toUpperCase() as ChangeSetItemStatus;
}

function fromDbItemStatus(status: ChangeSetItemStatus): DomainItemStatus {
  return status.toLowerCase() as DomainItemStatus;
}

function normalizePath(raw: string): string {
  return raw.trim().replace(/\\/g, "/").replace(/^\/+/, "");
}

function computeBaseSnapshotHash(
  items: Array<{ itemKey: string; path: string; newPath: string | null; operation: ChangeSetOperation; originalHash: string | null; proposedHash: string | null }>
): string {
  const canonical = items
    .slice()
    .sort((a, b) => a.itemKey.localeCompare(b.itemKey))
    .map(
      (i) =>
        `${i.itemKey}|${i.operation}|${i.path}|${i.newPath ?? ""}|${i.originalHash ?? ""}|${i.proposedHash ?? ""}`
    )
    .join("\n");
  const digest = crypto.createHash("sha256").update(canonical).digest("hex");
  return `sha256:${digest}`;
}

function mapOperationToDiffOp(
  op: ChangeSetOperation
): "create_file" | "edit_file" | "delete_file" | "rename_file" {
  switch (op) {
    case "create":
      return "create_file";
    case "modify":
      return "edit_file";
    case "delete":
      return "delete_file";
    case "rename":
      return "rename_file";
  }
}

function toItemDTO(row: {
  id: string;
  changeSetId: string;
  itemKey: string;
  operation: ChangeSetItemOperation;
  status: ChangeSetItemStatus;
  path: string;
  newPath: string | null;
  summary: string;
  taskKey: string | null;
  dependsOn: Prisma.JsonValue;
  executionOrder: number;
  originalExists: boolean;
  originalContent: string | null;
  originalHash: string | null;
  originalSize: number | null;
  proposedContent: string | null;
  proposedHash: string | null;
  proposedSize: number | null;
  appliedHash: string | null;
  snapshotTruncated: boolean;
  diffStats: Prisma.JsonValue | null;
  conflictDetails: Prisma.JsonValue | null;
  fileOperationId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  appliedAt: Date | null;
  rolledBackAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): ChangeSetItemDTO {
  return {
    id: row.id,
    changeSetId: row.changeSetId,
    itemKey: row.itemKey,
    operation: fromDbOp(row.operation),
    status: fromDbItemStatus(row.status),
    path: row.path,
    newPath: row.newPath,
    summary: row.summary,
    taskKey: row.taskKey,
    dependsOn: Array.isArray(row.dependsOn) ? (row.dependsOn as string[]) : [],
    executionOrder: row.executionOrder,
    originalExists: row.originalExists,
    originalHash: row.originalHash,
    originalSize: row.originalSize,
    proposedHash: row.proposedHash,
    proposedSize: row.proposedSize,
    appliedHash: row.appliedHash,
    originalContent: row.originalContent,
    proposedContent: row.proposedContent,
    snapshotTruncated: row.snapshotTruncated,
    diffStats: (row.diffStats as DiffStatsDTO | null) ?? null,
    conflictDetails: (row.conflictDetails as ChangeSetConflict[] | null) ?? null,
    fileOperationId: row.fileOperationId,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRevisionDTO(row: {
  id: string;
  changeSetId: string;
  version: number;
  actorType: "SYSTEM" | "USER";
  actorUserId: string | null;
  action: string;
  summary: string;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}): ChangeSetRevisionDTO {
  return {
    id: row.id,
    changeSetId: row.changeSetId,
    version: row.version,
    actorType: row.actorType === "SYSTEM" ? "system" : "user",
    actorUserId: row.actorUserId,
    action: row.action,
    summary: row.summary,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

type ChangeSetRowWithItems = Prisma.ChangeSetGetPayload<{
  include: {
    items: true;
    plan: { select: { title: true; version: true } };
  };
}>;

type ChangeSetRowFull = Prisma.ChangeSetGetPayload<{
  include: {
    items: true;
    revisions: true;
    plan: { select: { title: true; version: true } };
  };
}>;

function toSummaryDTO(row: ChangeSetRowWithItems): ChangeSetSummaryDTO {
  const conflicts = Array.isArray(row.conflicts)
    ? (row.conflicts as unknown as ChangeSetConflict[])
    : [];
  const itemCounts = summarizeItemCounts(
    row.items.map((i) => ({
      operation: fromDbOp(i.operation),
      status: fromDbItemStatus(i.status),
    }))
  );

  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    planId: row.planId,
    planTitle: row.plan?.title ?? null,
    planVersion: row.plan?.version ?? null,
    conversationId: row.conversationId,
    executionId: row.executionId,
    source: fromDbProjectSource(row.source),
    title: row.title,
    description: row.description,
    status: fromDbStatus(row.status),
    version: row.version,
    idempotencyKey: row.idempotencyKey,
    baseSnapshotHash: row.baseSnapshotHash,
    impactSummary: (row.impactSummary as ChangeSetImpactSummary | null) ?? null,
    conflictCount: conflicts.length,
    blockingConflictCount: conflicts.filter((c) => c.severity === "blocking").length,
    itemCounts,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    approvedByUserId: row.approvedByUserId,
    rejectedAt: row.rejectedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    cancellationReason: row.cancellationReason,
    appliedAt: row.appliedAt?.toISOString() ?? null,
    rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDetailDTO(row: ChangeSetRowFull): ChangeSetDetailDTO {
  const conflicts = Array.isArray(row.conflicts)
    ? (row.conflicts as unknown as ChangeSetConflict[])
    : [];
  return {
    ...toSummaryDTO(row),
    conflicts,
    items: row.items
      .slice()
      .sort((a, b) => a.executionOrder - b.executionOrder || a.itemKey.localeCompare(b.itemKey))
      .map(toItemDTO),
    revisions: row.revisions
      .slice()
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map(toRevisionDTO),
  };
}

async function computeImpactForPaths(input: {
  userId: string;
  projectId: string;
  paths: string[];
}): Promise<{
  impactSummary: ChangeSetImpactSummary | null;
  importersByPath: Record<string, string[]>;
}> {
  const latest = await getLatestProjectIntelligence(input.userId, input.projectId).catch(
    () => null
  );
  if (!latest?.intelligence) {
    return { impactSummary: null, importersByPath: {} };
  }

  const report = runImpactAnalysis({
    intelligence: latest.intelligence,
    targetFiles: input.paths,
  });

  const graph = createRelationshipGraph(latest.intelligence);
  const importersByPath: Record<string, string[]> = {};
  for (const p of input.paths) {
    importersByPath[p] = graph.getImportersOf(p);
  }

  const impactSummary: ChangeSetImpactSummary = {
    riskLevel:
      report.riskLevel === "high"
        ? "high"
        : report.riskLevel === "medium"
          ? "medium"
          : "low",
    riskExplanation: report.riskExplanation ?? "",
    targetFiles: report.targetFiles,
    directImporters: report.directImporters.slice(0, 25),
    transitiveDependentCount: report.transitiveDependents.length,
    affectedApiRoutes: report.affectedApiRoutes
      .slice(0, 15)
      .map((r) => `${r.methods.join(",") || "ALL"} ${r.routePath}`),
    affectedDatabaseSchemas: report.affectedDatabaseSchemas.map(
      (s) => `${s.path} (${s.kind})`
    ),
    affectedTests: report.affectedTests.slice(0, 20),
    potentialBreakingChanges: report.potentialBreakingChanges.slice(0, 15),
    verificationStrategy: report.verificationStrategy.slice(0, 15),
    scanFreshness: latest.status,
    analyzedAt: new Date().toISOString(),
  };

  return { impactSummary, importersByPath };
}

async function readLiveStatesFromServerAdapter(input: {
  project: Awaited<ReturnType<typeof loadOwnedProject>>;
  paths: string[];
}): Promise<Record<string, LiveFileState>> {
  const liveStates: Record<string, LiveFileState> = {};
  if (input.project.source === "LOCAL") {
    return liveStates;
  }

  const adapter = getServerFileOperationAdapter(input.project);
  const uniquePaths = Array.from(new Set(input.paths));

  for (const filePath of uniquePaths) {
    const res = await adapter.readFile(filePath);
    if (res.success && res.data) {
      liveStates[filePath] = {
        exists: true,
        hash: res.data.fingerprint,
        size: res.data.size,
        content: res.data.content,
      };
    } else if (res.error?.code === "FILE_NOT_FOUND") {
      liveStates[filePath] = { exists: false, hash: null, size: null, content: null };
    }
  }

  return liveStates;
}

interface PreparedItemData {
  itemKey: string;
  operation: ChangeSetOperation;
  status: DomainItemStatus;
  path: string;
  newPath: string | null;
  summary: string;
  taskKey: string | null;
  dependsOn: string[];
  executionOrder: number;
  originalExists: boolean;
  originalContent: string | null;
  originalHash: string | null;
  originalSize: number | null;
  proposedContent: string | null;
  proposedHash: string | null;
  proposedSize: number | null;
  snapshotTruncated: boolean;
  diffStats: DiffStatsDTO | null;
  conflictDetails: ChangeSetConflict[] | null;
}

async function prepareItemsForPersistence(input: {
  source: DbProjectSource;
  items: ChangeSetItemInput[];
  liveStates: Record<string, LiveFileState>;
  importersByPath: Record<string, string[]>;
}): Promise<{
  prepared: PreparedItemData[];
  conflicts: ChangeSetConflict[];
  blockingCount: number;
  baseSnapshotHash: string;
}> {
  const normalizedInputs: Array<{
    item: ChangeSetItemInput;
    itemKey: string;
    path: string;
    newPath: string | null;
    dependsOn: string[];
  }> = input.items.map((item, idx) => ({
    item,
    itemKey: item.itemKey?.trim() || `chg-${idx + 1}`,
    path: normalizePath(item.path),
    newPath: item.newPath ? normalizePath(item.newPath) : null,
    dependsOn: Array.from(new Set(item.dependsOn ?? [])),
  }));

  // Capture original hashes & contents safely
  const validatedForConflicts: ValidatedChangeSetItem[] = [];
  const snapshotMap = new Map<
    string,
    {
      originalExists: boolean;
      originalContent: string | null;
      originalHash: string | null;
      originalSize: number | null;
      proposedContent: string | null;
      proposedHash: string | null;
      proposedSize: number | null;
      snapshotTruncated: boolean;
      diffStats: DiffStatsDTO | null;
    }
  >();

  for (const entry of normalizedInputs) {
    const { item, itemKey, path: filePath, newPath } = entry;
    const isSensitive =
      isBlockedSensitivePath(filePath) ||
      (newPath ? isBlockedSensitivePath(newPath) : false);
    const live = input.liveStates[filePath];
    const allowStoreContent = input.source === "CREATED" && !isSensitive;

    let originalExists = item.originalExists ?? live?.exists ?? false;
    let originalHash = item.originalHash ?? live?.hash ?? null;
    let originalSize = item.originalSize ?? live?.size ?? null;
    let originalContent: string | null = null;
    let snapshotTruncated = false;

    const candidateOriginal =
      live?.content !== undefined && live.content !== null
        ? live.content
        : item.originalContent ?? null;

    if (candidateOriginal !== null) {
      if (!originalHash) {
        originalHash = await computeContentFingerprint(candidateOriginal);
      }
      if (originalSize === null) {
        originalSize = getUtf8ByteLength(candidateOriginal);
      }
      if (allowStoreContent) {
        if (getUtf8ByteLength(candidateOriginal) <= MAX_BACKUP_CONTENT_BYTES) {
          originalContent = candidateOriginal;
        } else {
          snapshotTruncated = true;
        }
      }
    }

    // For GitHub read-only, never persist remote file content in change_set_items
    if (input.source === "GITHUB") {
      originalContent = null;
    }
    if (live) {
      originalExists = live.exists;
    }

    let proposedContent: string | null = null;
    let proposedHash: string | null = null;
    let proposedSize: number | null = null;

    if (
      (item.operation === "create" || item.operation === "modify") &&
      item.proposedContent !== undefined &&
      item.proposedContent !== null
    ) {
      proposedSize = getUtf8ByteLength(item.proposedContent);
      proposedHash = await computeContentFingerprint(item.proposedContent);
      // Never permanently store LOCAL file contents in Neon
      if (input.source === "CREATED" && !isSensitive) {
        proposedContent = item.proposedContent;
      }
    }

    const diffStats =
      !isSensitive &&
      (item.operation === "rename" ||
        candidateOriginal !== null ||
        item.proposedContent !== undefined)
        ? generateFileDiff({
            path: filePath,
            newPath: newPath ?? undefined,
            operation: mapOperationToDiffOp(item.operation),
            originalContent: candidateOriginal ?? "",
            proposedContent: item.proposedContent ?? "",
          }).stats
        : null;

    snapshotMap.set(itemKey, {
      originalExists,
      originalContent,
      originalHash,
      originalSize,
      proposedContent,
      proposedHash,
      proposedSize,
      snapshotTruncated,
      diffStats,
    });

    validatedForConflicts.push({
      itemKey,
      operation: item.operation,
      path: filePath,
      newPath,
      dependsOn: entry.dependsOn,
      originalExists,
      originalHash: item.originalHash ?? live?.hash ?? originalHash,
      expectedHash: item.expectedHash ?? null,
    });
  }

  const conflictResult = detectChangeSetConflicts({
    items: validatedForConflicts,
    liveFiles: input.liveStates,
    importersByPath: input.importersByPath,
  });

  const orderIndex = new Map(
    conflictResult.orderedItemKeys.map((k, idx) => [k, idx])
  );

  const prepared: PreparedItemData[] = normalizedInputs.map((entry, idx) => {
    const snap = snapshotMap.get(entry.itemKey)!;
    const itemConflicts = conflictResult.conflictsByItemKey[entry.itemKey] ?? [];
    const hasBlocking = itemConflicts.some((c) => c.severity === "blocking");
    return {
      itemKey: entry.itemKey,
      operation: entry.item.operation,
      status: hasBlocking ? "conflict" : "ready",
      path: entry.path,
      newPath: entry.newPath,
      summary: entry.item.summary?.trim() || `${entry.item.operation} ${entry.path}`,
      taskKey: entry.item.taskKey ?? null,
      dependsOn: entry.dependsOn,
      executionOrder: orderIndex.get(entry.itemKey) ?? idx,
      ...snap,
      conflictDetails: itemConflicts.length > 0 ? itemConflicts : null,
    };
  });

  prepared.sort((a, b) => a.executionOrder - b.executionOrder);

  const baseSnapshotHash = computeBaseSnapshotHash(
    prepared.map((p) => ({
      itemKey: p.itemKey,
      path: p.path,
      newPath: p.newPath,
      operation: p.operation,
      originalHash: p.originalHash,
      proposedHash: p.proposedHash,
    }))
  );

  return {
    prepared,
    conflicts: conflictResult.conflicts,
    blockingCount: conflictResult.blockingCount,
    baseSnapshotHash,
  };
}

async function loadOwnedChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
}): Promise<ChangeSetRowFull> {
  const row = await prisma.changeSet.findFirst({
    where: {
      id: input.changeSetId,
      userId: input.userId,
      projectId: input.projectId,
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  if (!row) {
    throw new ChangeSetError(
      "CHANGE_SET_NOT_FOUND",
      "Change Set not found.",
      404
    );
  }
  return row;
}

export async function listChangeSets(input: {
  userId: string;
  projectId: string;
  planId?: string;
  status?: ChangeSetStatus;
}): Promise<ChangeSetSummaryDTO[]> {
  await loadOwnedProject(input.projectId, input.userId);
  const rows = await prisma.changeSet.findMany({
    where: {
      userId: input.userId,
      projectId: input.projectId,
      ...(input.planId ? { planId: input.planId } : {}),
      ...(input.status ? { status: toDbStatus(input.status) } : {}),
    },
    include: {
      items: true,
      plan: { select: { title: true, version: true } },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 50,
  });

  return rows.map(toSummaryDTO);
}

export async function getChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
}): Promise<ChangeSetDetailDTO> {
  await loadOwnedProject(input.projectId, input.userId);
  const row = await loadOwnedChangeSet(input);
  return toDetailDTO(row);
}

export async function createChangeSet(input: {
  userId: string;
  projectId: string;
  title: string;
  description?: string;
  planId?: string;
  conversationId?: string;
  executionId?: string;
  idempotencyKey?: string;
  items: ChangeSetItemInput[];
  runImpactAnalysis?: boolean;
}): Promise<{ changeSet: ChangeSetDetailDTO; deduplicated: boolean }> {
  const project = await loadOwnedProject(input.projectId, input.userId);

  // Idempotent preparation check
  if (input.idempotencyKey) {
    const existing = await prisma.changeSet.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        userId: input.userId,
        projectId: input.projectId,
      },
      include: {
        items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
        revisions: { orderBy: [{ createdAt: "desc" }] },
        plan: { select: { title: true, version: true } },
      },
    });
    if (existing) {
      return { changeSet: toDetailDTO(existing), deduplicated: true };
    }
  }

  // Optional plan ownership check (Stage 10.2 / Stage 4 integration)
  if (input.planId) {
    const plan = await prisma.agentTaskPlan.findFirst({
      where: {
        id: input.planId,
        userId: input.userId,
        projectId: input.projectId,
      },
      select: { id: true },
    });
    if (!plan) {
      throw new ChangeSetError(
        "INVALID_PLAN_CONTEXT",
        "Referenced plan was not found for this project.",
        404
      );
    }
  }

  const allPaths = Array.from(
    new Set(
      input.items.flatMap((i) =>
        i.newPath ? [normalizePath(i.path), normalizePath(i.newPath)] : [normalizePath(i.path)]
      )
    )
  );

  const [liveStates, impact] = await Promise.all([
    readLiveStatesFromServerAdapter({ project, paths: allPaths }),
    input.runImpactAnalysis !== false
      ? computeImpactForPaths({
          userId: input.userId,
          projectId: input.projectId,
          paths: allPaths,
        })
      : Promise.resolve({ impactSummary: null, importersByPath: {} }),
  ]);

  const { prepared, conflicts, blockingCount, baseSnapshotHash } =
    await prepareItemsForPersistence({
      source: project.source,
      items: input.items,
      liveStates,
      importersByPath: impact.importersByPath,
    });

  const initialStatus: ChangeSetStatus =
    blockingCount > 0 ? "conflict" : "ready";

  const created = await prisma.$transaction(async (tx) => {
    const cs = await tx.changeSet.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        planId: input.planId ?? null,
        conversationId: input.conversationId ?? null,
        executionId: input.executionId ?? null,
        source: project.source,
        title: input.title,
        description: input.description ?? "",
        status: toDbStatus(initialStatus),
        version: 1,
        idempotencyKey: input.idempotencyKey ?? null,
        baseSnapshotHash,
        impactSummary: (impact.impactSummary ?? undefined) as Prisma.InputJsonValue | undefined,
        conflicts: conflicts as unknown as Prisma.InputJsonValue,
        items: {
          create: prepared.map((p) => ({
            itemKey: p.itemKey,
            operation: toDbOp(p.operation),
            status: toDbItemStatus(p.status),
            path: p.path,
            newPath: p.newPath,
            summary: p.summary,
            taskKey: p.taskKey,
            dependsOn: p.dependsOn as unknown as Prisma.InputJsonValue,
            executionOrder: p.executionOrder,
            originalExists: p.originalExists,
            originalContent: p.originalContent,
            originalHash: p.originalHash,
            originalSize: p.originalSize,
            proposedContent: p.proposedContent,
            proposedHash: p.proposedHash,
            proposedSize: p.proposedSize,
            snapshotTruncated: p.snapshotTruncated,
            diffStats: (p.diffStats ?? undefined) as Prisma.InputJsonValue | undefined,
            conflictDetails: (p.conflictDetails ?? undefined) as Prisma.InputJsonValue | undefined,
          })),
        },
        revisions: {
          create: {
            version: 1,
            actorType: "USER",
            actorUserId: input.userId,
            action: "created",
            summary: `Prepared Change Set with ${prepared.length} operation(s)${blockingCount > 0 ? ` (${blockingCount} blocking conflict(s) detected)` : ""}.`,
            metadata: {
              itemCount: prepared.length,
              blockingConflicts: blockingCount,
              source: fromDbProjectSource(project.source),
            } as Prisma.InputJsonValue,
          },
        },
      },
      include: {
        items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
        revisions: { orderBy: [{ createdAt: "desc" }] },
        plan: { select: { title: true, version: true } },
      },
    });
    return cs;
  });

  return { changeSet: toDetailDTO(created), deduplicated: false };
}

/**
 * Integrates with Stage 10.2 Engineering Plans: prepares a Change Set linked
 * to the referenced plan using its affected/referenced files.
 * Strictly planning/preparation only — never applies changes or bypasses approval.
 */
export async function prepareChangeSetFromPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  title?: string;
  description?: string;
  idempotencyKey?: string;
}): Promise<{ changeSet: ChangeSetDetailDTO; deduplicated: boolean }> {
  await loadOwnedProject(input.projectId, input.userId);
  const plan = await prisma.agentTaskPlan.findFirst({
    where: {
      id: input.planId,
      userId: input.userId,
      projectId: input.projectId,
    },
    include: {
      tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
    },
  });

  if (!plan) {
    throw new ChangeSetError(
      "INVALID_PLAN_CONTEXT",
      "Engineering plan not found for this project.",
      404
    );
  }

  const seenPaths = new Set<string>();
  const items: ChangeSetItemInput[] = [];

  for (const task of plan.tasks) {
    const refs = Array.isArray(task.fileReferences)
      ? (task.fileReferences as Array<{ path?: string; status?: string; reason?: string }>)
      : [];
    for (const ref of refs) {
      const cleanPath = ref.path ? normalizePath(ref.path) : "";
      if (!cleanPath || seenPaths.has(cleanPath)) continue;
      seenPaths.add(cleanPath);

      const op: ChangeSetOperation =
        ref.status === "newly_proposed" ? "create" : "modify";
      items.push({
        itemKey: `plan-${items.length + 1}`,
        operation: op,
        path: cleanPath,
        summary: ref.reason?.trim() || `${task.taskKey}: ${task.title}`.slice(0, 280),
        taskKey: task.taskKey,
        proposedContent: null,
      });
    }
  }

  if (items.length === 0) {
    throw new ChangeSetError(
      "INVALID_PLAN_CONTEXT",
      "The selected plan does not contain any file references to prepare a Change Set.",
      400
    );
  }

  return createChangeSet({
    userId: input.userId,
    projectId: input.projectId,
    planId: plan.id,
    conversationId: plan.conversationId ?? undefined,
    title: input.title ?? `Changes for: ${plan.title}`.slice(0, 180),
    description:
      input.description ??
      `Prepared from plan "${plan.title}" (v${plan.version}). Review operations and add proposed contents before approval.`,
    idempotencyKey: input.idempotencyKey ?? `plan:${plan.id}:v${plan.version}`,
    items,
    runImpactAnalysis: true,
  });
}

export async function updateChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  title?: string;
  description?: string;
  items?: ChangeSetItemInput[];
}): Promise<ChangeSetDetailDTO> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  if (!canEditChangeSet(currentStatus)) {
    throw new ChangeSetError(
      "INVALID_TRANSITION",
      `Change Set in status "${currentStatus}" cannot be edited. Cancel or duplicate it instead.`,
      409
    );
  }

  const nextVersion = existing.version + 1;
  let updatedItemsPayload: {
    prepared: PreparedItemData[];
    conflicts: ChangeSetConflict[];
    blockingCount: number;
    baseSnapshotHash: string;
    impactSummary: ChangeSetImpactSummary | null;
  } | null = null;

  if (input.items) {
    const allPaths = Array.from(
      new Set(
        input.items.flatMap((i) =>
          i.newPath
            ? [normalizePath(i.path), normalizePath(i.newPath)]
            : [normalizePath(i.path)]
        )
      )
    );
    const [liveStates, impact] = await Promise.all([
      readLiveStatesFromServerAdapter({ project, paths: allPaths }),
      computeImpactForPaths({
        userId: input.userId,
        projectId: input.projectId,
        paths: allPaths,
      }),
    ]);
    const prep = await prepareItemsForPersistence({
      source: project.source,
      items: input.items,
      liveStates,
      importersByPath: impact.importersByPath,
    });
    updatedItemsPayload = {
      ...prep,
      impactSummary: impact.impactSummary,
    };
  }

  const nextStatus: ChangeSetStatus = updatedItemsPayload
    ? updatedItemsPayload.blockingCount > 0
      ? "conflict"
      : "ready"
    : currentStatus;

  const updated = await prisma.$transaction(async (tx) => {
    if (updatedItemsPayload) {
      await tx.changeSetItem.deleteMany({ where: { changeSetId: existing.id } });
    }

    return tx.changeSet.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        version: nextVersion,
        status: toDbStatus(nextStatus),
        ...(updatedItemsPayload
          ? {
              baseSnapshotHash: updatedItemsPayload.baseSnapshotHash,
              impactSummary: (updatedItemsPayload.impactSummary ?? undefined) as
                | Prisma.InputJsonValue
                | undefined,
              conflicts: updatedItemsPayload.conflicts as unknown as Prisma.InputJsonValue,
              items: {
                create: updatedItemsPayload.prepared.map((p) => ({
                  itemKey: p.itemKey,
                  operation: toDbOp(p.operation),
                  status: toDbItemStatus(p.status),
                  path: p.path,
                  newPath: p.newPath,
                  summary: p.summary,
                  taskKey: p.taskKey,
                  dependsOn: p.dependsOn as unknown as Prisma.InputJsonValue,
                  executionOrder: p.executionOrder,
                  originalExists: p.originalExists,
                  originalContent: p.originalContent,
                  originalHash: p.originalHash,
                  originalSize: p.originalSize,
                  proposedContent: p.proposedContent,
                  proposedHash: p.proposedHash,
                  proposedSize: p.proposedSize,
                  snapshotTruncated: p.snapshotTruncated,
                  diffStats: (p.diffStats ?? undefined) as Prisma.InputJsonValue | undefined,
                  conflictDetails: (p.conflictDetails ?? undefined) as
                    | Prisma.InputJsonValue
                    | undefined,
                })),
              },
            }
          : {}),
        revisions: {
          create: {
            version: nextVersion,
            actorType: "USER",
            actorUserId: input.userId,
            action: "updated",
            summary: updatedItemsPayload
              ? `Updated Change Set (${updatedItemsPayload.prepared.length} operation(s), ${updatedItemsPayload.blockingCount} blocking conflict(s)).`
              : "Updated Change Set metadata.",
          },
        },
      },
      include: {
        items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
        revisions: { orderBy: [{ createdAt: "desc" }] },
        plan: { select: { title: true, version: true } },
      },
    });
  });

  return toDetailDTO(updated);
}

export async function validateChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  localLiveStates?: Record<string, { exists: boolean; hash: string | null; size?: number | null }>;
}): Promise<ChangeSetDetailDTO> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  const allPaths = Array.from(
    new Set(
      existing.items.flatMap((i) => (i.newPath ? [i.path, i.newPath] : [i.path]))
    )
  );

  const [serverLiveStates, impact] = await Promise.all([
    project.source === "LOCAL"
      ? Promise.resolve({})
      : readLiveStatesFromServerAdapter({ project, paths: allPaths }),
    computeImpactForPaths({
      userId: input.userId,
      projectId: input.projectId,
      paths: allPaths,
    }),
  ]);

  const liveStates: Record<string, LiveFileState> =
    project.source === "LOCAL" && input.localLiveStates
      ? Object.fromEntries(
          Object.entries(input.localLiveStates).map(([k, v]) => [
            normalizePath(k),
            { exists: v.exists, hash: v.hash, size: v.size ?? null },
          ])
        )
      : serverLiveStates;

  const conflictResult = detectChangeSetConflicts({
    items: existing.items.map((item) => ({
      itemKey: item.itemKey,
      operation: fromDbOp(item.operation),
      path: item.path,
      newPath: item.newPath,
      dependsOn: Array.isArray(item.dependsOn) ? (item.dependsOn as string[]) : [],
      originalExists: item.originalExists,
      originalHash: item.originalHash,
      expectedHash: null,
    })),
    liveFiles: liveStates,
    importersByPath: impact.importersByPath,
  });

  const hasBlocking = conflictResult.blockingCount > 0;
  let nextStatus: ChangeSetStatus = currentStatus;
  if (hasBlocking && !["applied", "cancelled", "rolled_back"].includes(currentStatus)) {
    nextStatus = "conflict";
  } else if (!hasBlocking && (currentStatus === "draft" || currentStatus === "conflict")) {
    nextStatus = "ready";
  }

  const nextVersion = existing.version + 1;
  const updated = await prisma.$transaction(async (tx) => {
    for (const item of existing.items) {
      const itemConflicts = conflictResult.conflictsByItemKey[item.itemKey] ?? [];
      const itemHasBlocking = itemConflicts.some((c) => c.severity === "blocking");
      const currentItemStatus = fromDbItemStatus(item.status);
      const nextItemStatus: DomainItemStatus =
        currentItemStatus === "applied" || currentItemStatus === "rolled_back"
          ? currentItemStatus
          : itemHasBlocking
            ? "conflict"
            : "ready";

      await tx.changeSetItem.update({
        where: { id: item.id },
        data: {
          status: toDbItemStatus(nextItemStatus),
          conflictDetails: (itemConflicts.length > 0
            ? itemConflicts
            : null) as unknown as Prisma.InputJsonValue,
        },
      });
    }

    return tx.changeSet.update({
      where: { id: existing.id },
      data: {
        status: toDbStatus(nextStatus),
        version: nextVersion,
        conflicts: conflictResult.conflicts as unknown as Prisma.InputJsonValue,
        impactSummary: (impact.impactSummary ?? undefined) as Prisma.InputJsonValue | undefined,
        revisions: {
          create: {
            version: nextVersion,
            actorType: "SYSTEM",
            actorUserId: input.userId,
            action: "validated",
            summary: hasBlocking
              ? `Validation found ${conflictResult.blockingCount} blocking conflict(s) and ${conflictResult.warningCount} warning(s).`
              : `Validation passed (${conflictResult.warningCount} warning(s)).`,
            metadata: {
              blockingCount: conflictResult.blockingCount,
              warningCount: conflictResult.warningCount,
            } as Prisma.InputJsonValue,
          },
        },
      },
      include: {
        items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
        revisions: { orderBy: [{ createdAt: "desc" }] },
        plan: { select: { title: true, version: true } },
      },
    });
  });

  return toDetailDTO(updated);
}

export async function submitChangeSetForApproval(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
}): Promise<ChangeSetDetailDTO> {
  await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  if (!canSubmitForApproval(currentStatus)) {
    throw new ChangeSetError(
      "INVALID_TRANSITION",
      `Cannot submit Change Set in status "${currentStatus}" for approval.`,
      409
    );
  }

  const conflicts = Array.isArray(existing.conflicts)
    ? (existing.conflicts as unknown as ChangeSetConflict[])
    : [];
  const blockingCount = conflicts.filter((c) => c.severity === "blocking").length;
  if (blockingCount > 0) {
    throw new ChangeSetError(
      "CONFLICT_DETECTED",
      `Cannot submit for approval while ${blockingCount} blocking conflict(s) remain unresolved.`,
      409,
      { blockingCount }
    );
  }

  assertValidTransition(currentStatus, "awaiting_approval");
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: "AWAITING_APPROVAL",
      version: nextVersion,
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: "submitted_for_approval",
          summary: "Submitted Change Set for user approval.",
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

export async function approveChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  confirmApproval: boolean;
  note?: string;
}): Promise<ChangeSetDetailDTO> {
  if (!input.confirmApproval) {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      "Explicit user approval is required to approve a Change Set.",
      403
    );
  }

  await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  if (!canApproveChangeSet(currentStatus)) {
    throw new ChangeSetError(
      "INVALID_TRANSITION",
      `Change Set must be in "awaiting_approval" status before approval (current: "${currentStatus}").`,
      409
    );
  }

  const conflicts = Array.isArray(existing.conflicts)
    ? (existing.conflicts as unknown as ChangeSetConflict[])
    : [];
  const blockingCount = conflicts.filter((c) => c.severity === "blocking").length;
  if (blockingCount > 0) {
    throw new ChangeSetError(
      "CONFLICT_DETECTED",
      `Cannot approve Change Set while ${blockingCount} blocking conflict(s) remain.`,
      409,
      { blockingCount }
    );
  }

  const now = new Date();
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: "APPROVED",
      version: nextVersion,
      approvedAt: now,
      approvedByUserId: input.userId,
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: "approved",
          summary: input.note?.trim()
            ? `Approved Change Set: ${input.note.trim()}`
            : "Approved Change Set for application.",
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

export async function rejectChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  reason?: string;
}): Promise<ChangeSetDetailDTO> {
  await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  assertValidTransition(currentStatus, "rejected");
  const now = new Date();
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: "REJECTED",
      version: nextVersion,
      rejectedAt: now,
      rejectionReason: input.reason?.trim() || null,
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: "rejected",
          summary: input.reason?.trim()
            ? `Rejected Change Set: ${input.reason.trim()}`
            : "Rejected Change Set.",
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

export async function cancelChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  reason?: string;
}): Promise<ChangeSetDetailDTO> {
  await loadOwnedProject(input.projectId, input.userId);
  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  assertValidTransition(currentStatus, "cancelled");
  const now = new Date();
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: "CANCELLED",
      version: nextVersion,
      cancelledAt: now,
      cancellationReason: input.reason?.trim() || null,
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: "cancelled",
          summary: input.reason?.trim()
            ? `Cancelled Change Set: ${input.reason.trim()}`
            : "Cancelled Change Set.",
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

/**
 * Applies an APPROVED Change Set on the server for CREATED (database-backed) projects.
 * Strictly blocks:
 * - Unapproved Change Sets (APPROVAL_REQUIRED / INVALID_TRANSITION)
 * - GitHub projects (read-only: WRITE_NOT_SUPPORTED)
 * - Local projects (browser-handle only: WRITE_NOT_SUPPORTED)
 * - Destructive delete operations without confirmDestructive: true
 * - Concurrent modifications detected via live SHA-256 hash check before applying
 */
export async function applyChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  confirmApply: boolean;
  confirmDestructive?: boolean;
  stopOnError?: boolean;
}): Promise<ChangeSetDetailDTO> {
  if (!input.confirmApply) {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      "Explicit confirmation is required to apply a Change Set.",
      403
    );
  }

  const project = await loadOwnedProject(input.projectId, input.userId);

  if (project.source === "GITHUB") {
    throw new ChangeSetError(
      "WRITE_NOT_SUPPORTED",
      "GitHub projects are strictly read-only in PATCH. Change Sets cannot modify remote GitHub repositories.",
      403
    );
  }

  if (project.source === "LOCAL") {
    throw new ChangeSetError(
      "WRITE_NOT_SUPPORTED",
      "Local projects must be applied in the browser using your active FileSystemDirectoryHandle.",
      403
    );
  }

  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);

  if (!canApplyChangeSet(currentStatus) && currentStatus !== "partially_applied") {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      `Only APPROVED Change Sets can be applied (current status: "${currentStatus}").`,
      403
    );
  }

  const hasDeleteOp = existing.items.some((i) => i.operation === "DELETE");
  if (hasDeleteOp && !input.confirmDestructive) {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      "This Change Set contains DELETE operations and requires explicit confirmDestructive approval.",
      403
    );
  }

  const adapter = getServerFileOperationAdapter(project);
  const stopOnError = input.stopOnError !== false;

  // Transition to APPLYING
  await prisma.changeSet.update({
    where: { id: existing.id },
    data: { status: "APPLYING" },
  });

  const orderedItems = existing.items
    .slice()
    .sort((a, b) => a.executionOrder - b.executionOrder || a.itemKey.localeCompare(b.itemKey));

  const itemStatuses = new Map<string, DomainItemStatus>();
  for (const item of orderedItems) {
    itemStatuses.set(item.itemKey, fromDbItemStatus(item.status));
  }

  let halted = false;
  let appliedNowCount = 0;

  for (const item of orderedItems) {
    const currentItemStatus = fromDbItemStatus(item.status);
    if (currentItemStatus === "applied") {
      continue;
    }

    const op = fromDbOp(item.operation);
    const deps = Array.isArray(item.dependsOn) ? (item.dependsOn as string[]) : [];
    const failedDep = deps.find((d) => {
      const s = itemStatuses.get(d);
      return s === "failed" || s === "conflict" || s === "skipped";
    });

    if (halted || failedDep) {
      itemStatuses.set(item.itemKey, "skipped");
      await prisma.changeSetItem.update({
        where: { id: item.id },
        data: {
          status: "SKIPPED",
          errorCode: failedDep ? "DEPENDENCY_BLOCKED" : "HALTED_ON_ERROR",
          errorMessage: failedDep
            ? `Skipped because dependency "${failedDep}" did not apply cleanly.`
            : "Skipped because an earlier operation failed.",
        },
      });
      continue;
    }

    // Re-check live SHA-256 hash immediately before mutating (no silent overwrites)
    if (op === "modify" || op === "delete" || op === "rename") {
      const liveCheck = await adapter.readFile(item.path);
      if (!liveCheck.success || !liveCheck.data) {
        itemStatuses.set(item.itemKey, "conflict");
        await prisma.changeSetItem.update({
          where: { id: item.id },
          data: {
            status: "CONFLICT",
            errorCode: "FILE_NOT_FOUND",
            errorMessage: `Source file "${item.path}" no longer exists.`,
          },
        });
        if (stopOnError) halted = true;
        continue;
      }

      if (item.originalHash && liveCheck.data.fingerprint !== item.originalHash) {
        itemStatuses.set(item.itemKey, "conflict");
        await prisma.changeSetItem.update({
          where: { id: item.id },
          data: {
            status: "CONFLICT",
            errorCode: "VERSION_CONFLICT",
            errorMessage: `File "${item.path}" changed concurrently since the Change Set snapshot was captured.`,
          },
        });
        if (stopOnError) halted = true;
        continue;
      }
    }

    // Execute via existing file operation adapter
    let opResult:
      | Awaited<ReturnType<typeof adapter.createFile>>
      | Awaited<ReturnType<typeof adapter.editFile>>
      | Awaited<ReturnType<typeof adapter.deleteFile>>
      | Awaited<ReturnType<typeof adapter.renameFile>>;

    if (op === "create") {
      opResult = await adapter.createFile(item.path, item.proposedContent ?? "", {
        expectedAbsent: true,
      });
    } else if (op === "modify") {
      if (item.proposedContent === null) {
        itemStatuses.set(item.itemKey, "failed");
        await prisma.changeSetItem.update({
          where: { id: item.id },
          data: {
            status: "FAILED",
            errorCode: "MISSING_PROPOSED_CONTENT",
            errorMessage: `No proposed content provided for modify operation on "${item.path}".`,
          },
        });
        if (stopOnError) halted = true;
        continue;
      }
      opResult = await adapter.editFile(item.path, item.proposedContent, {
        expectedFingerprint: item.originalHash,
      });
    } else if (op === "delete") {
      opResult = await adapter.deleteFile(item.path, {
        type: "file",
        expectedFingerprint: item.originalHash,
      });
    } else {
      if (!item.newPath) {
        itemStatuses.set(item.itemKey, "failed");
        await prisma.changeSetItem.update({
          where: { id: item.id },
          data: {
            status: "FAILED",
            errorCode: "INVALID_PATH",
            errorMessage: `Missing destination path for rename of "${item.path}".`,
          },
        });
        if (stopOnError) halted = true;
        continue;
      }
      opResult = await adapter.renameFile(item.path, item.newPath, {
        type: "file",
        expectedFingerprint: item.originalHash,
      });
    }

    // Record into existing FileOperationRecord audit history for unified rollback
    const historyOp =
      op === "create"
        ? "create_file"
        : op === "modify"
          ? "edit_file"
          : op === "delete"
            ? "delete_file"
            : "rename_file";
    const historyStatus = opResult.success
      ? "applied"
      : opResult.error?.code === "VERSION_CONFLICT" ||
          opResult.error?.code === "FILE_ALREADY_EXISTS"
        ? "conflict"
        : "failed";

    const historyRecord = await recordFileOperation({
      projectId: project.id,
      userId: input.userId,
      source: project.source,
      planId: existing.planId,
      operation: historyOp,
      status: historyStatus,
      path: item.path,
      newPath: item.newPath,
      summary: `[ChangeSet ${existing.id.slice(0, 8)}] ${item.summary}`,
      previousFingerprint: item.originalHash,
      newFingerprint: opResult.currentVersion ?? null,
      previousSize: item.originalSize,
      newSize: item.proposedSize,
      previousContent: item.originalContent,
      newContent: item.proposedContent,
      diffStats: (item.diffStats as DiffStatsDTO | null) ?? null,
      errorCode: opResult.error?.code ?? null,
      errorMessage: opResult.error?.message ?? null,
      metadata: {
        changeSetId: existing.id,
        changeSetItemKey: item.itemKey,
      },
    });

    if (opResult.success) {
      appliedNowCount += 1;
      itemStatuses.set(item.itemKey, "applied");
      await prisma.changeSetItem.update({
        where: { id: item.id },
        data: {
          status: "APPLIED",
          appliedHash: opResult.currentVersion ?? null,
          fileOperationId: historyRecord.id,
          errorCode: null,
          errorMessage: null,
          appliedAt: new Date(),
        },
      });
    } else {
      const failStatus: DomainItemStatus =
        historyStatus === "conflict" ? "conflict" : "failed";
      itemStatuses.set(item.itemKey, failStatus);
      await prisma.changeSetItem.update({
        where: { id: item.id },
        data: {
          status: toDbItemStatus(failStatus),
          fileOperationId: historyRecord.id,
          errorCode: opResult.error?.code ?? "INTERNAL_ERROR",
          errorMessage: opResult.error?.message ?? "Operation failed.",
        },
      });
      if (stopOnError) halted = true;
    }
  }

  const finalStatus = computeAggregateStatusAfterApply(
    orderedItems.map((i) => ({ status: itemStatuses.get(i.itemKey) ?? "failed" }))
  );
  const now = new Date();
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: toDbStatus(finalStatus),
      version: nextVersion,
      ...(finalStatus === "applied" || finalStatus === "partially_applied"
        ? { appliedAt: now }
        : {}),
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: finalStatus === "applied" ? "applied" : `apply_${finalStatus}`,
          summary:
            finalStatus === "applied"
              ? `Applied ${appliedNowCount} operation(s) successfully.`
              : `Application finished with status "${finalStatus}" (${appliedNowCount} applied in this run).`,
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

/**
 * Rolls back applied items in a Change Set in reverse execution order, reusing
 * Stage 5's safe rollbackFileOperation engine (with fingerprint checks).
 */
export async function rollbackChangeSet(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  confirmRollback: boolean;
}): Promise<ChangeSetDetailDTO> {
  if (!input.confirmRollback) {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      "Explicit confirmation is required to roll back a Change Set.",
      403
    );
  }

  const project = await loadOwnedProject(input.projectId, input.userId);
  if (project.source !== "CREATED") {
    throw new ChangeSetError(
      "ROLLBACK_UNAVAILABLE",
      project.source === "LOCAL"
        ? "Local project rollback must run in the browser using your active directory handle."
        : "GitHub projects are read-only and cannot be rolled back.",
      403
    );
  }

  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);
  if (!canRollbackChangeSet(currentStatus)) {
    throw new ChangeSetError(
      "ROLLBACK_UNAVAILABLE",
      `Cannot roll back Change Set in status "${currentStatus}".`,
      409
    );
  }

  const appliedItems = existing.items
    .filter((i) => i.status === "APPLIED" && i.fileOperationId)
    .slice()
    .sort((a, b) => b.executionOrder - a.executionOrder);

  let rolledBackCount = 0;
  let failedCount = 0;

  for (const item of appliedItems) {
    try {
      await rollbackFileOperation({
        userId: input.userId,
        projectId: input.projectId,
        operationId: item.fileOperationId!,
        confirmRollback: true,
        expectedCurrentFingerprint: item.appliedHash,
      });
      rolledBackCount += 1;
      await prisma.changeSetItem.update({
        where: { id: item.id },
        data: {
          status: "ROLLED_BACK",
          rolledBackAt: new Date(),
        },
      });
    } catch (err) {
      failedCount += 1;
      await prisma.changeSetItem.update({
        where: { id: item.id },
        data: {
          errorCode: "ROLLBACK_FAILED",
          errorMessage: err instanceof Error ? err.message : "Rollback failed.",
        },
      });
    }
  }

  const nextStatus: ChangeSetStatus =
    failedCount === 0 ? "rolled_back" : "partially_applied";
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: toDbStatus(nextStatus),
      version: nextVersion,
      ...(failedCount === 0 ? { rolledBackAt: new Date() } : {}),
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: failedCount === 0 ? "rolled_back" : "rollback_partial",
          summary: `Rolled back ${rolledBackCount} item(s)${failedCount > 0 ? ` (${failedCount} failed)` : ""}.`,
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}

/**
 * Records metadata-only outcomes after a browser-executed LOCAL Change Set.
 * Never persists local file contents in the database.
 */
export async function recordLocalChangeSetResult(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  results: Array<{
    itemKey: string;
    status: "applied" | "skipped" | "conflict" | "failed";
    appliedHash?: string | null;
    errorCode?: string | null;
    errorMessage?: string | null;
    conflictDetails?: unknown[] | null;
  }>;
}): Promise<ChangeSetDetailDTO> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  if (project.source !== "LOCAL") {
    throw new ChangeSetError(
      "INVALID_PAYLOAD",
      "Local execution results can only be recorded for LOCAL projects.",
      400
    );
  }

  const existing = await loadOwnedChangeSet(input);
  const currentStatus = fromDbStatus(existing.status);
  if (!canApplyChangeSet(currentStatus) && currentStatus !== "partially_applied") {
    throw new ChangeSetError(
      "APPROVAL_REQUIRED",
      `Cannot record apply results for unapproved Change Set (status: "${currentStatus}").`,
      403
    );
  }

  const resultMap = new Map(input.results.map((r) => [r.itemKey, r]));
  const finalStatuses: Array<{ status: DomainItemStatus }> = [];

  for (const item of existing.items) {
    const res = resultMap.get(item.itemKey);
    if (!res) {
      finalStatuses.push({ status: fromDbItemStatus(item.status) });
      continue;
    }
    finalStatuses.push({ status: res.status });
    await prisma.changeSetItem.update({
      where: { id: item.id },
      data: {
        status: toDbItemStatus(res.status),
        appliedHash: res.appliedHash ?? null,
        errorCode: res.errorCode ?? null,
        errorMessage: res.errorMessage ?? null,
        ...(res.conflictDetails
          ? { conflictDetails: res.conflictDetails as unknown as Prisma.InputJsonValue }
          : {}),
        ...(res.status === "applied" ? { appliedAt: new Date() } : {}),
      },
    });
  }

  const nextStatus = computeAggregateStatusAfterApply(finalStatuses);
  const nextVersion = existing.version + 1;

  const updated = await prisma.changeSet.update({
    where: { id: existing.id },
    data: {
      status: toDbStatus(nextStatus),
      version: nextVersion,
      ...(nextStatus === "applied" || nextStatus === "partially_applied"
        ? { appliedAt: new Date() }
        : {}),
      revisions: {
        create: {
          version: nextVersion,
          actorType: "USER",
          actorUserId: input.userId,
          action: "local_apply_recorded",
          summary: `Recorded local workspace apply results (status: "${nextStatus}").`,
        },
      },
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      revisions: { orderBy: [{ createdAt: "desc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  return toDetailDTO(updated);
}
