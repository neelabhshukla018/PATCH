import "server-only";
import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import type {
  ChangeSetDiffSide as DbDiffSide,
  ChangeSetItemOperation,
  ChangeSetItemStatus,
  ChangeSetReviewDecisionType as DbReviewDecision,
  ChangeSetStatus as DbChangeSetStatus,
  Prisma,
} from "@/generated/prisma/client";
import { loadOwnedProject } from "@/lib/projects/adapters/adapter-helpers";
import { fromDbProjectSource } from "@/lib/projects/types";
import {
  isBinaryContent,
  isBinaryExtension,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";
import {
  buildSideBySideHunks,
  DEFAULT_CONTEXT_LINES,
  generateFileDiff,
} from "@/lib/agent/tools/diff/diff-generator";
import { detectLanguageFromPath } from "@/lib/agent/changes/diff-syntax";
import { assessFileRisk } from "@/lib/agent/changes/review-risk";
import {
  type ChangeSetConflict,
  type ChangeSetImpactSummary,
  type ChangeSetItemStatus as DomainItemStatus,
  type ChangeSetOperation,
  type ChangeSetStatus,
} from "@/lib/agent/changes/change-set-types";
import {
  approveChangeSet,
  rejectChangeSet,
  submitChangeSetForApproval,
} from "@/lib/agent/changes/change-set-service";
import {
  ReviewError,
  type ChangeSetDiffPayload,
  type ChangeSetDiffSide,
  type ChangeSetDiffStats,
  type ChangeSetFileDiffDTO,
  type ChangeSetReviewDecision,
  type ChangeSetReviewRecordDTO,
  type ChangeSetReviewSummaryPayload,
  type ReviewCommentDTO,
  type ReviewItemStateDTO,
} from "@/lib/agent/changes/review-types";

function fromDbStatus(status: DbChangeSetStatus): ChangeSetStatus {
  return status.toLowerCase() as ChangeSetStatus;
}

function fromDbOp(op: ChangeSetItemOperation): ChangeSetOperation {
  return op.toLowerCase() as ChangeSetOperation;
}

function fromDbItemStatus(status: ChangeSetItemStatus): DomainItemStatus {
  return status.toLowerCase() as DomainItemStatus;
}

function toDbDiffSide(side: ChangeSetDiffSide): DbDiffSide {
  return side.toUpperCase() as DbDiffSide;
}

function fromDbDiffSide(side: DbDiffSide): ChangeSetDiffSide {
  return side.toLowerCase() as ChangeSetDiffSide;
}

function toDbDecision(decision: ChangeSetReviewDecision): DbReviewDecision {
  return decision.toUpperCase() as DbReviewDecision;
}

function fromDbDecision(decision: DbReviewDecision): ChangeSetReviewDecision {
  return decision.toLowerCase() as ChangeSetReviewDecision;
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

export function hashLineContent(line: string): string {
  return crypto
    .createHash("sha256")
    .update(line.replace(/\r\n/g, "\n"))
    .digest("hex")
    .slice(0, 16);
}

function getLineAt(content: string | null, lineNumber: number | null): string | null {
  if (content === null || lineNumber === null || lineNumber < 1) return null;
  const lines = content.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  if (lineNumber > lines.length) return null;
  return lines[lineNumber - 1];
}

function isUnsupportedPreviewExtension(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return /\.(wasm|sqlite|sqlite3|db|parquet|avro|proto\.bin|class|pyc|o|so|dll|dylib|exe|bin|dmg|iso|tar|gz|zip|7z|rar|pdf|doc|docx|xls|xlsx|ppt|pptx|woff|woff2|ttf|otf|eot|mp3|mp4|mov|avi|webm|wav|flac|ogg|png|jpe?g|gif|webp|ico|bmp|tiff|psd|ai|sketch|fig)$/.test(
    lower
  );
}

async function loadOwnedChangeSetForReview(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
}) {
  await loadOwnedProject(input.projectId, input.userId);
  const changeSet = await prisma.changeSet.findFirst({
    where: {
      id: input.changeSetId,
      userId: input.userId,
      projectId: input.projectId,
    },
    include: {
      items: { orderBy: [{ executionOrder: "asc" }, { itemKey: "asc" }] },
      plan: { select: { title: true, version: true } },
    },
  });

  if (!changeSet) {
    throw new ReviewError(
      "CHANGE_SET_NOT_FOUND",
      "Change Set not found.",
      404
    );
  }
  return changeSet;
}

type CommentRowWithAuthor = Prisma.ChangeSetReviewCommentGetPayload<{
  include: { author: { select: { name: true; email: true } } };
}>;

function evaluateCommentOutdated(input: {
  comment: {
    diffSide: DbDiffSide;
    lineNumber: number | null;
    lineContentHash: string | null;
    changeSetVersion: number;
    filePath: string;
  };
  item: {
    path: string;
    newPath: string | null;
    originalContent: string | null;
    proposedContent: string | null;
  } | null;
}): { isOutdated: boolean; outdatedReason: string | null } {
  if (!input.item) {
    return {
      isOutdated: true,
      outdatedReason: "The referenced Change Set item no longer exists.",
    };
  }
  if (input.comment.diffSide === "FILE" || input.comment.lineNumber === null) {
    return { isOutdated: false, outdatedReason: null };
  }

  const content =
    input.comment.diffSide === "ORIGINAL"
      ? input.item.originalContent
      : input.item.proposedContent;

  // For LOCAL/GITHUB projects where content is not stored server-side, do not falsely mark outdated.
  if (content === null) {
    return { isOutdated: false, outdatedReason: null };
  }

  const currentLine = getLineAt(content, input.comment.lineNumber);
  if (currentLine === null) {
    return {
      isOutdated: true,
      outdatedReason: `Line ${input.comment.lineNumber} no longer exists on the ${input.comment.diffSide.toLowerCase()} side.`,
    };
  }

  if (
    input.comment.lineContentHash &&
    hashLineContent(currentLine) !== input.comment.lineContentHash
  ) {
    return {
      isOutdated: true,
      outdatedReason: `Line ${input.comment.lineNumber} changed since this comment was created.`,
    };
  }

  return { isOutdated: false, outdatedReason: null };
}

function buildCommentThreads(
  rows: CommentRowWithAuthor[],
  itemById: Map<
    string,
    {
      itemKey: string;
      path: string;
      newPath: string | null;
      originalContent: string | null;
      proposedContent: string | null;
    }
  >
): {
  threads: ReviewCommentDTO[];
  totalComments: number;
  unresolvedComments: number;
  outdatedComments: number;
} {
  const dtoMap = new Map<string, ReviewCommentDTO>();
  let unresolvedComments = 0;
  let outdatedComments = 0;

  for (const row of rows) {
    const item = itemById.get(row.itemId) ?? null;
    const outdatedCheck = evaluateCommentOutdated({ comment: row, item });
    const isOutdated = row.isOutdated || outdatedCheck.isOutdated;
    const outdatedReason = row.outdatedReason ?? outdatedCheck.outdatedReason;

    if (!row.isResolved && !row.parentCommentId) unresolvedComments += 1;
    if (isOutdated && !row.parentCommentId) outdatedComments += 1;

    dtoMap.set(row.id, {
      id: row.id,
      projectId: row.projectId,
      changeSetId: row.changeSetId,
      itemId: row.itemId,
      itemKey: item?.itemKey ?? "",
      authorUserId: row.authorUserId,
      authorName: row.author?.name || null,
      authorEmail: row.author?.email || null,
      parentCommentId: row.parentCommentId,
      filePath: row.filePath,
      diffSide: fromDbDiffSide(row.diffSide),
      lineNumber: row.lineNumber,
      lineContentHash: row.lineContentHash,
      changeSetVersion: row.changeSetVersion,
      body: row.body,
      isResolved: row.isResolved,
      resolvedByUserId: row.resolvedByUserId,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      isOutdated,
      outdatedReason,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      replies: [],
    });
  }

  const threads: ReviewCommentDTO[] = [];
  for (const dto of dtoMap.values()) {
    if (dto.parentCommentId && dtoMap.has(dto.parentCommentId)) {
      dtoMap.get(dto.parentCommentId)!.replies.push(dto);
    } else {
      threads.push(dto);
    }
  }

  return {
    threads,
    totalComments: rows.length,
    unresolvedComments,
    outdatedComments,
  };
}

function toReviewRecordDTO(
  row: Prisma.ChangeSetReviewGetPayload<{
    include: { reviewer: { select: { name: true; email: true } } };
  }>,
  currentVersion: number,
  currentSnapshotHash: string | null
): ChangeSetReviewRecordDTO {
  const versionMismatch = row.changeSetVersion !== currentVersion;
  const hashMismatch =
    Boolean(row.snapshotHash) &&
    Boolean(currentSnapshotHash) &&
    row.snapshotHash !== currentSnapshotHash;
  const isStale = row.isStale || versionMismatch || hashMismatch;
  const staleReason =
    row.staleReason ??
    (hashMismatch
      ? "Change Set snapshot changed after this review was submitted."
      : versionMismatch
        ? `Review was recorded for v${row.changeSetVersion}; current version is v${currentVersion}.`
        : null);

  return {
    id: row.id,
    projectId: row.projectId,
    changeSetId: row.changeSetId,
    reviewerUserId: row.reviewerUserId,
    reviewerName: row.reviewer?.name || null,
    reviewerEmail: row.reviewer?.email || null,
    decision: fromDbDecision(row.decision),
    summary: row.summary,
    changeSetVersion: row.changeSetVersion,
    snapshotHash: row.snapshotHash,
    isStale,
    staleReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Generates authoritative server-side diff payloads for a Change Set (or a
 * single item within it), enriched with risk assessments, review states, and
 * comment counts.
 */
export async function getChangeSetDiff(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  itemKey?: string;
  contextLines?: number;
}): Promise<ChangeSetDiffPayload> {
  const cs = await loadOwnedChangeSetForReview(input);
  const impactSummary = (cs.impactSummary as ChangeSetImpactSummary | null) ?? null;
  const conflicts = Array.isArray(cs.conflicts)
    ? (cs.conflicts as unknown as ChangeSetConflict[])
    : [];

  const [reviewRows, commentRows, itemStateRows] = await Promise.all([
    prisma.changeSetReview.findMany({
      where: { changeSetId: cs.id, projectId: cs.projectId },
      include: { reviewer: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 25,
    }),
    prisma.changeSetReviewComment.findMany({
      where: { changeSetId: cs.id, projectId: cs.projectId },
      include: { author: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: "asc" }],
    }),
    prisma.changeSetReviewItemState.findMany({
      where: { changeSetId: cs.id, reviewerUserId: input.userId },
    }),
  ]);

  const stateByItemId = new Map(itemStateRows.map((s) => [s.itemId, s]));
  const itemById = new Map(
    cs.items.map((it) => [
      it.id,
      {
        itemKey: it.itemKey,
        path: it.path,
        newPath: it.newPath,
        originalContent: it.originalContent,
        proposedContent: it.proposedContent,
      },
    ])
  );

  const commentStats = buildCommentThreads(commentRows, itemById);
  const commentsByItemId = new Map<
    string,
    { total: number; unresolved: number }
  >();
  for (const row of commentRows) {
    const entry = commentsByItemId.get(row.itemId) ?? {
      total: 0,
      unresolved: 0,
    };
    entry.total += 1;
    if (!row.isResolved && !row.parentCommentId) entry.unresolved += 1;
    commentsByItemId.set(row.itemId, entry);
  }

  const targetItems = input.itemKey
    ? cs.items.filter((i) => i.itemKey === input.itemKey)
    : cs.items;

  if (input.itemKey && targetItems.length === 0) {
    throw new ReviewError(
      "ITEM_NOT_FOUND",
      `Change Set item "${input.itemKey}" was not found.`,
      404
    );
  }

  const stats: ChangeSetDiffStats = {
    totalFiles: cs.items.length,
    filesCreated: 0,
    filesModified: 0,
    filesDeleted: 0,
    filesRenamed: 0,
    totalAddedLines: 0,
    totalRemovedLines: 0,
    totalModifiedLines: 0,
    binaryFiles: 0,
    truncatedFiles: 0,
    sensitiveFiles: 0,
    reviewedFiles: 0,
    unresolvedComments: commentStats.unresolvedComments,
    outdatedComments: commentStats.outdatedComments,
    blockingConflicts: conflicts.filter((c) => c.severity === "blocking").length,
  };

  for (const it of cs.items) {
    if (it.operation === "CREATE") stats.filesCreated += 1;
    else if (it.operation === "MODIFY") stats.filesModified += 1;
    else if (it.operation === "DELETE") stats.filesDeleted += 1;
    else if (it.operation === "RENAME") stats.filesRenamed += 1;
  }

  const contextLines = input.contextLines ?? DEFAULT_CONTEXT_LINES;
  const files: ChangeSetFileDiffDTO[] = targetItems.map((item) => {
    const op = fromDbOp(item.operation);
    const isSensitive =
      isBlockedSensitivePath(item.path) ||
      (item.newPath ? isBlockedSensitivePath(item.newPath) : false);
    const pathBinary =
      isBinaryExtension(item.path) ||
      (item.newPath ? isBinaryExtension(item.newPath) : false);
    const contentBinary =
      (item.originalContent !== null && isBinaryContent(item.originalContent)) ||
      (item.proposedContent !== null && isBinaryContent(item.proposedContent));
    const isBinary = pathBinary || contentBinary;
    const isUnsupported =
      !isBinary &&
      (isUnsupportedPreviewExtension(item.path) ||
        (item.newPath ? isUnsupportedPreviewExtension(item.newPath) : false));

    const itemConflicts = Array.isArray(item.conflictDetails)
      ? (item.conflictDetails as unknown as ChangeSetConflict[])
      : [];

    const hasInlineContent =
      item.originalContent !== null ||
      item.proposedContent !== null ||
      op === "rename";

    let diffAvailable = true;
    let unavailableReason: string | null = null;
    let diffResult = null;
    let sideBySideHunks: ChangeSetFileDiffDTO["sideBySideHunks"] = [];

    if (isSensitive) {
      diffAvailable = false;
      unavailableReason =
        "Sensitive file content is protected and never displayed in diff previews.";
      stats.sensitiveFiles += 1;
    } else if (isBinary) {
      diffAvailable = false;
      unavailableReason =
        "Binary file cannot be rendered as text. Inspect file metadata, sizes, and content hashes below.";
      stats.binaryFiles += 1;
      diffResult = generateFileDiff({
        path: item.path,
        newPath: item.newPath ?? undefined,
        operation: mapOperationToDiffOp(op),
        isBinary: true,
      });
    } else if (isUnsupported) {
      diffAvailable = false;
      unavailableReason =
        "This file format is not supported for inline text diff preview.";
    } else if (cs.source !== "CREATED" && !hasInlineContent) {
      diffAvailable = false;
      unavailableReason =
        cs.source === "LOCAL"
          ? "Local workspace file contents are not persisted on the server to protect your privacy. Re-open the local folder in the browser to preview inline lines."
          : "GitHub repository contents are read-only and not persisted in Change Set snapshots.";
    } else if (op === "modify" && item.proposedContent === null && item.originalContent === null) {
      diffAvailable = false;
      unavailableReason =
        "Proposed content has not been attached to this Change Set item yet.";
    } else {
      diffResult = generateFileDiff({
        path: item.path,
        newPath: item.newPath ?? undefined,
        operation: mapOperationToDiffOp(op),
        originalContent: item.originalContent ?? "",
        proposedContent: item.proposedContent ?? "",
        contextLines,
      });
      sideBySideHunks = buildSideBySideHunks(diffResult.hunks);
      if (diffResult.truncated || item.snapshotTruncated) {
        stats.truncatedFiles += 1;
      }
    }

    const addedLines = diffResult?.stats.addedLines ?? 0;
    const removedLines = diffResult?.stats.removedLines ?? 0;
    const modifiedLines = diffResult?.stats.modifiedLines ?? 0;
    stats.totalAddedLines += addedLines;
    stats.totalRemovedLines += removedLines;
    stats.totalModifiedLines += modifiedLines;

    const state = stateByItemId.get(item.id);
    const isStateStale = state
      ? state.changeSetVersion !== cs.version ||
        (Boolean(state.snapshotHash) &&
          Boolean(cs.baseSnapshotHash) &&
          state.snapshotHash !== cs.baseSnapshotHash)
      : false;
    const reviewed = Boolean(state?.reviewed && !isStateStale);
    const approved = Boolean(state?.approved && !isStateStale);
    if (reviewed) stats.reviewedFiles += 1;

    const itemComments = commentsByItemId.get(item.id) ?? {
      total: 0,
      unresolved: 0,
    };

    const risk = assessFileRisk({
      path: item.path,
      newPath: item.newPath,
      operation: op,
      addedLines,
      removedLines,
      taskKey: item.taskKey,
      planTitle: cs.plan?.title ?? null,
      isSensitive,
      isBinary,
      impactSummary,
      conflicts: itemConflicts,
    });

    return {
      itemId: item.id,
      itemKey: item.itemKey,
      operation: op,
      status: fromDbItemStatus(item.status),
      path: item.path,
      newPath: item.newPath,
      summary: item.summary,
      taskKey: item.taskKey,
      language: detectLanguageFromPath(item.newPath ?? item.path),
      originalExists: item.originalExists,
      originalHash: item.originalHash,
      originalSize: item.originalSize,
      proposedHash: item.proposedHash,
      proposedSize: item.proposedSize,
      snapshotTruncated: item.snapshotTruncated || Boolean(diffResult?.truncated),
      isSensitive,
      isBinary,
      isUnsupported,
      diffAvailable,
      unavailableReason,
      diff: diffResult,
      sideBySideHunks,
      risk,
      reviewState: {
        reviewed,
        approved,
        isStale: isStateStale,
      },
      conflicts: itemConflicts,
      commentCount: itemComments.total,
      unresolvedCommentCount: itemComments.unresolved,
    };
  });

  const latestReview = reviewRows[0]
    ? toReviewRecordDTO(reviewRows[0], cs.version, cs.baseSnapshotHash)
    : null;

  return {
    changeSetId: cs.id,
    projectId: cs.projectId,
    title: cs.title,
    description: cs.description,
    source: fromDbProjectSource(cs.source),
    status: fromDbStatus(cs.status),
    version: cs.version,
    baseSnapshotHash: cs.baseSnapshotHash,
    planId: cs.planId,
    planTitle: cs.plan?.title ?? null,
    planVersion: cs.plan?.version ?? null,
    impactSummary,
    isReadOnlySource: cs.source === "GITHUB",
    stats,
    files,
    latestReview,
    hasStaleReview: Boolean(latestReview?.isStale),
    generatedAt: new Date().toISOString(),
  };
}

export async function getChangeSetReviewSummary(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
}): Promise<ChangeSetReviewSummaryPayload> {
  const cs = await loadOwnedChangeSetForReview(input);

  const [reviewRows, commentRows, itemStateRows] = await Promise.all([
    prisma.changeSetReview.findMany({
      where: { changeSetId: cs.id, projectId: cs.projectId },
      include: { reviewer: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    }),
    prisma.changeSetReviewComment.findMany({
      where: { changeSetId: cs.id, projectId: cs.projectId },
      include: { author: { select: { name: true, email: true } } },
      orderBy: [{ createdAt: "asc" }],
    }),
    prisma.changeSetReviewItemState.findMany({
      where: { changeSetId: cs.id, reviewerUserId: input.userId },
    }),
  ]);

  const itemById = new Map(
    cs.items.map((it) => [
      it.id,
      {
        itemKey: it.itemKey,
        path: it.path,
        newPath: it.newPath,
        originalContent: it.originalContent,
        proposedContent: it.proposedContent,
      },
    ])
  );

  const reviews = reviewRows.map((r) =>
    toReviewRecordDTO(r, cs.version, cs.baseSnapshotHash)
  );
  const { threads, totalComments, unresolvedComments, outdatedComments } =
    buildCommentThreads(commentRows, itemById);

  const itemStates: ReviewItemStateDTO[] = itemStateRows.map((s) => {
    const isStale =
      s.changeSetVersion !== cs.version ||
      (Boolean(s.snapshotHash) &&
        Boolean(cs.baseSnapshotHash) &&
        s.snapshotHash !== cs.baseSnapshotHash);
    return {
      itemId: s.itemId,
      itemKey: itemById.get(s.itemId)?.itemKey ?? "",
      reviewed: s.reviewed,
      approved: s.approved,
      reviewerUserId: s.reviewerUserId,
      changeSetVersion: s.changeSetVersion,
      isStale,
      updatedAt: s.updatedAt.toISOString(),
    };
  });

  const latestReview = reviews[0] ?? null;

  return {
    changeSetId: cs.id,
    projectId: cs.projectId,
    changeSetStatus: fromDbStatus(cs.status),
    changeSetVersion: cs.version,
    baseSnapshotHash: cs.baseSnapshotHash,
    latestReview,
    hasStaleReview: Boolean(latestReview?.isStale),
    reviews,
    comments: threads,
    itemStates,
    totalComments,
    unresolvedComments,
    outdatedComments,
  };
}

export async function addReviewComment(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  itemId?: string;
  itemKey?: string;
  parentCommentId?: string | null;
  diffSide: ChangeSetDiffSide;
  lineNumber?: number | null;
  body: string;
}): Promise<ReviewCommentDTO> {
  const cs = await loadOwnedChangeSetForReview(input);

  const targetItem = input.itemId
    ? cs.items.find((i) => i.id === input.itemId)
    : input.itemKey
      ? cs.items.find((i) => i.itemKey === input.itemKey)
      : undefined;

  if (!targetItem) {
    throw new ReviewError(
      "ITEM_NOT_FOUND",
      "Referenced Change Set item was not found.",
      404
    );
  }

  let effectiveSide = input.diffSide;
  let effectiveLine = input.lineNumber ?? null;
  let parentCommentId: string | null = null;

  if (input.parentCommentId) {
    const parent = await prisma.changeSetReviewComment.findFirst({
      where: {
        id: input.parentCommentId,
        changeSetId: cs.id,
        projectId: cs.projectId,
      },
      select: { id: true, itemId: true, diffSide: true, lineNumber: true },
    });
    if (!parent) {
      throw new ReviewError(
        "COMMENT_NOT_FOUND",
        "Parent review comment was not found in this Change Set.",
        404
      );
    }
    parentCommentId = parent.id;
    effectiveSide = fromDbDiffSide(parent.diffSide);
    effectiveLine = parent.lineNumber;
  }

  if (effectiveSide === "file") {
    effectiveLine = null;
  } else if (effectiveLine === null) {
    throw new ReviewError(
      "INVALID_PAYLOAD",
      "Line-level comments must specify a valid lineNumber.",
      400
    );
  }

  const lineContent =
    effectiveSide === "original"
      ? getLineAt(targetItem.originalContent, effectiveLine)
      : effectiveSide === "proposed"
        ? getLineAt(targetItem.proposedContent, effectiveLine)
        : null;
  const lineContentHash =
    lineContent !== null ? hashLineContent(lineContent) : null;

  const created = await prisma.changeSetReviewComment.create({
    data: {
      projectId: cs.projectId,
      changeSetId: cs.id,
      itemId: targetItem.id,
      authorUserId: input.userId,
      parentCommentId,
      filePath:
        effectiveSide === "proposed" && targetItem.newPath
          ? targetItem.newPath
          : targetItem.path,
      diffSide: toDbDiffSide(effectiveSide),
      lineNumber: effectiveLine,
      lineContentHash,
      changeSetVersion: cs.version,
      body: input.body.trim(),
    },
    include: { author: { select: { name: true, email: true } } },
  });

  return {
    id: created.id,
    projectId: created.projectId,
    changeSetId: created.changeSetId,
    itemId: created.itemId,
    itemKey: targetItem.itemKey,
    authorUserId: created.authorUserId,
    authorName: created.author?.name || null,
    authorEmail: created.author?.email || null,
    parentCommentId: created.parentCommentId,
    filePath: created.filePath,
    diffSide: fromDbDiffSide(created.diffSide),
    lineNumber: created.lineNumber,
    lineContentHash: created.lineContentHash,
    changeSetVersion: created.changeSetVersion,
    body: created.body,
    isResolved: created.isResolved,
    resolvedByUserId: created.resolvedByUserId,
    resolvedAt: created.resolvedAt?.toISOString() ?? null,
    isOutdated: created.isOutdated,
    outdatedReason: created.outdatedReason,
    createdAt: created.createdAt.toISOString(),
    updatedAt: created.updatedAt.toISOString(),
    replies: [],
  };
}

export async function resolveReviewComment(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  commentId: string;
  resolved: boolean;
}): Promise<ReviewCommentDTO> {
  const cs = await loadOwnedChangeSetForReview(input);

  const existing = await prisma.changeSetReviewComment.findFirst({
    where: {
      id: input.commentId,
      changeSetId: cs.id,
      projectId: cs.projectId,
    },
  });
  if (!existing) {
    throw new ReviewError(
      "COMMENT_NOT_FOUND",
      "Review comment not found.",
      404
    );
  }

  const updated = await prisma.changeSetReviewComment.update({
    where: { id: existing.id },
    data: {
      isResolved: input.resolved,
      resolvedByUserId: input.resolved ? input.userId : null,
      resolvedAt: input.resolved ? new Date() : null,
    },
    include: { author: { select: { name: true, email: true } } },
  });

  const item = cs.items.find((i) => i.id === updated.itemId);
  return {
    id: updated.id,
    projectId: updated.projectId,
    changeSetId: updated.changeSetId,
    itemId: updated.itemId,
    itemKey: item?.itemKey ?? "",
    authorUserId: updated.authorUserId,
    authorName: updated.author?.name || null,
    authorEmail: updated.author?.email || null,
    parentCommentId: updated.parentCommentId,
    filePath: updated.filePath,
    diffSide: fromDbDiffSide(updated.diffSide),
    lineNumber: updated.lineNumber,
    lineContentHash: updated.lineContentHash,
    changeSetVersion: updated.changeSetVersion,
    body: updated.body,
    isResolved: updated.isResolved,
    resolvedByUserId: updated.resolvedByUserId,
    resolvedAt: updated.resolvedAt?.toISOString() ?? null,
    isOutdated: updated.isOutdated,
    outdatedReason: updated.outdatedReason,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
    replies: [],
  };
}

export async function markItemReviewed(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  itemId?: string;
  itemKey?: string;
  reviewed: boolean;
  approved?: boolean;
}): Promise<ReviewItemStateDTO> {
  const cs = await loadOwnedChangeSetForReview(input);
  const item = input.itemId
    ? cs.items.find((i) => i.id === input.itemId)
    : input.itemKey
      ? cs.items.find((i) => i.itemKey === input.itemKey)
      : undefined;

  if (!item) {
    throw new ReviewError(
      "ITEM_NOT_FOUND",
      "Referenced Change Set item was not found.",
      404
    );
  }

  const saved = await prisma.changeSetReviewItemState.upsert({
    where: {
      itemId_reviewerUserId: {
        itemId: item.id,
        reviewerUserId: input.userId,
      },
    },
    create: {
      changeSetId: cs.id,
      itemId: item.id,
      reviewerUserId: input.userId,
      reviewed: input.reviewed,
      approved: input.approved ?? false,
      changeSetVersion: cs.version,
      snapshotHash: cs.baseSnapshotHash,
    },
    update: {
      reviewed: input.reviewed,
      ...(input.approved !== undefined ? { approved: input.approved } : {}),
      changeSetVersion: cs.version,
      snapshotHash: cs.baseSnapshotHash,
    },
  });

  return {
    itemId: saved.itemId,
    itemKey: item.itemKey,
    reviewed: saved.reviewed,
    approved: saved.approved,
    reviewerUserId: saved.reviewerUserId,
    changeSetVersion: saved.changeSetVersion,
    isStale: false,
    updatedAt: saved.updatedAt.toISOString(),
  };
}

/**
 * Submits a review decision (`approved`, `changes_requested`, or `rejected`).
 *
 * Guarantees:
 * - Never automatically applies changes.
 * - Cannot approve a conflicted Change Set.
 * - Cannot approve a stale revision without revalidation.
 * - Reuses Stage 10.3 lifecycle transitions (`submitChangeSetForApproval`,
 *   `approveChangeSet`, `rejectChangeSet`) instead of creating a competing
 *   approval system.
 */
export async function submitChangeSetReviewDecision(input: {
  userId: string;
  projectId: string;
  changeSetId: string;
  decision: ChangeSetReviewDecision;
  summary?: string;
  confirmApproval?: boolean;
  expectedVersion?: number;
  expectedSnapshotHash?: string | null;
}): Promise<{
  review: ChangeSetReviewRecordDTO;
  changeSetStatus: ChangeSetStatus;
  changeSetVersion: number;
}> {
  const cs = await loadOwnedChangeSetForReview(input);
  const currentStatus = fromDbStatus(cs.status);

  // Stale revision detection
  if (
    input.expectedVersion !== undefined &&
    input.expectedVersion !== cs.version
  ) {
    throw new ReviewError(
      "STALE_REVIEW",
      `This Change Set has moved from v${input.expectedVersion} to v${cs.version}. Reload and re-review before submitting a decision.`,
      409,
      { expectedVersion: input.expectedVersion, actualVersion: cs.version }
    );
  }
  if (
    input.expectedSnapshotHash !== undefined &&
    input.expectedSnapshotHash !== null &&
    cs.baseSnapshotHash !== null &&
    input.expectedSnapshotHash !== cs.baseSnapshotHash
  ) {
    throw new ReviewError(
      "STALE_REVIEW",
      "The Change Set snapshot changed since you opened this diff. Revalidate and re-review before submitting.",
      409
    );
  }

  const conflicts = Array.isArray(cs.conflicts)
    ? (cs.conflicts as unknown as ChangeSetConflict[])
    : [];
  const blockingCount = conflicts.filter((c) => c.severity === "blocking").length;

  let nextStatus: ChangeSetStatus = currentStatus;
  let nextVersion = cs.version;
  const cleanSummary = input.summary?.trim() ?? "";

  if (input.decision === "approved") {
    if (!input.confirmApproval) {
      throw new ReviewError(
        "PERMISSION_DENIED",
        "Explicit approval confirmation is required to approve a Change Set.",
        403
      );
    }
    if (blockingCount > 0 || currentStatus === "conflict") {
      throw new ReviewError(
        "CONFLICT_DETECTED",
        `Cannot approve a conflicted Change Set (${blockingCount} blocking conflict(s)). Resolve conflicts and revalidate first.`,
        409,
        { blockingCount }
      );
    }
    if (currentStatus === "rejected" || currentStatus === "cancelled" || currentStatus === "rolled_back") {
      throw new ReviewError(
        "INVALID_TRANSITION",
        `Cannot approve a Change Set in status "${currentStatus}".`,
        409
      );
    }

    // Reuse Stage 10.3 lifecycle transitions — never apply automatically!
    if (currentStatus === "draft" || currentStatus === "ready") {
      await submitChangeSetForApproval({
        userId: input.userId,
        projectId: input.projectId,
        changeSetId: cs.id,
      });
    }
    if (
      currentStatus === "draft" ||
      currentStatus === "ready" ||
      currentStatus === "awaiting_approval"
    ) {
      const approved = await approveChangeSet({
        userId: input.userId,
        projectId: input.projectId,
        changeSetId: cs.id,
        confirmApproval: true,
        note: cleanSummary || "Approved via Stage 10.4 Code Review.",
      });
      nextStatus = approved.status;
      nextVersion = approved.version;
    }
  } else if (input.decision === "rejected") {
    if (
      currentStatus === "applied" ||
      currentStatus === "cancelled" ||
      currentStatus === "rolled_back"
    ) {
      throw new ReviewError(
        "INVALID_TRANSITION",
        `Cannot reject a Change Set in status "${currentStatus}".`,
        409
      );
    }
    const rejected = await rejectChangeSet({
      userId: input.userId,
      projectId: input.projectId,
      changeSetId: cs.id,
      reason: cleanSummary || "Rejected via Stage 10.4 Code Review.",
    });
    nextStatus = rejected.status;
    nextVersion = rejected.version;
  } else {
    // changes_requested: keep comments intact and record audit revision.
    // If Change Set was awaiting_approval or approved, move back to ready so
    // it cannot be applied until updated and re-approved.
    const moveBackToReady =
      currentStatus === "awaiting_approval" || currentStatus === "approved";
    nextStatus = moveBackToReady ? "ready" : currentStatus;
    nextVersion = cs.version + 1;

    await prisma.changeSet.update({
      where: { id: cs.id },
      data: {
        ...(moveBackToReady ? { status: "READY", approvedAt: null, approvedByUserId: null } : {}),
        version: nextVersion,
        revisions: {
          create: {
            version: nextVersion,
            actorType: "USER",
            actorUserId: input.userId,
            action: "changes_requested",
            summary: cleanSummary
              ? `Changes requested in review: ${cleanSummary}`
              : "Changes requested during code review.",
          },
        },
      },
    });
  }

  // Mark prior reviews for this change set as stale once a newer review arrives
  await prisma.changeSetReview.updateMany({
    where: { changeSetId: cs.id, isStale: false },
    data: {
      isStale: true,
      staleReason: "Superseded by a newer review decision.",
    },
  });

  const saved = await prisma.changeSetReview.create({
    data: {
      projectId: cs.projectId,
      changeSetId: cs.id,
      reviewerUserId: input.userId,
      decision: toDbDecision(input.decision),
      summary: cleanSummary,
      changeSetVersion: nextVersion,
      snapshotHash: cs.baseSnapshotHash,
      metadata: {
        previousStatus: currentStatus,
        nextStatus,
        blockingConflicts: blockingCount,
      } as Prisma.InputJsonValue,
    },
    include: { reviewer: { select: { name: true, email: true } } },
  });

  return {
    review: toReviewRecordDTO(saved, nextVersion, cs.baseSnapshotHash),
    changeSetStatus: nextStatus,
    changeSetVersion: nextVersion,
  };
}
