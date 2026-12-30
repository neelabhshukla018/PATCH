import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  FileOperationStatus,
  FileOperationType,
  Prisma,
  ProjectSource as DbProjectSource,
} from "@/generated/prisma/client";
import { fromDbProjectSource } from "@/lib/projects/types";
import {
  MAX_BACKUP_CONTENT_BYTES,
  type DiffStatsDTO,
  type FileOperationHistoryItem,
  type FileOperationHistoryStatus,
} from "@/lib/agent/tools/types/file-operation-types";
import {
  getUtf8ByteLength,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";

export function toDbOperationType(
  op: FileOperationHistoryItem["operation"]
): FileOperationType {
  switch (op) {
    case "create_file":
      return "CREATE_FILE";
    case "edit_file":
      return "EDIT_FILE";
    case "delete_file":
      return "DELETE_FILE";
    case "rename_file":
      return "RENAME_FILE";
    case "create_directory":
      return "CREATE_DIRECTORY";
    case "rename_directory":
      return "RENAME_DIRECTORY";
    case "rollback":
      return "ROLLBACK";
  }
}

export function fromDbOperationType(
  op: FileOperationType
): FileOperationHistoryItem["operation"] {
  switch (op) {
    case "CREATE_FILE":
      return "create_file";
    case "EDIT_FILE":
      return "edit_file";
    case "DELETE_FILE":
      return "delete_file";
    case "RENAME_FILE":
      return "rename_file";
    case "CREATE_DIRECTORY":
      return "create_directory";
    case "RENAME_DIRECTORY":
      return "rename_directory";
    case "ROLLBACK":
      return "rollback";
  }
}

export function toDbOperationStatus(
  status: FileOperationHistoryStatus
): FileOperationStatus {
  switch (status) {
    case "applied":
      return "APPLIED";
    case "failed":
      return "FAILED";
    case "conflict":
      return "CONFLICT";
    case "rejected":
      return "REJECTED";
    case "rolled_back":
      return "ROLLED_BACK";
  }
}

export function fromDbOperationStatus(
  status: FileOperationStatus
): FileOperationHistoryStatus {
  switch (status) {
    case "APPLIED":
      return "applied";
    case "FAILED":
      return "failed";
    case "CONFLICT":
      return "conflict";
    case "REJECTED":
      return "rejected";
    case "ROLLED_BACK":
      return "rolled_back";
  }
}

function toHistoryDTO(row: {
  id: string;
  projectId: string;
  userId: string;
  source: DbProjectSource;
  planId: string | null;
  taskId: string | null;
  operation: FileOperationType;
  status: FileOperationStatus;
  path: string;
  newPath: string | null;
  summary: string | null;
  previousFingerprint: string | null;
  newFingerprint: string | null;
  previousSize: number | null;
  newSize: number | null;
  backupTruncated: boolean;
  canRollback: boolean;
  diffStats: Prisma.JsonValue | null;
  revertsOperationId: string | null;
  rolledBackAt: Date | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
}): FileOperationHistoryItem {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    source: fromDbProjectSource(row.source),
    planId: row.planId,
    taskId: row.taskId,
    operation: fromDbOperationType(row.operation),
    status: fromDbOperationStatus(row.status),
    path: row.path,
    newPath: row.newPath,
    summary: row.summary,
    previousFingerprint: row.previousFingerprint,
    newFingerprint: row.newFingerprint,
    previousSize: row.previousSize,
    newSize: row.newSize,
    backupTruncated: row.backupTruncated,
    canRollback: row.canRollback && row.status === "APPLIED",
    diffStats: (row.diffStats as DiffStatsDTO | null) ?? null,
    revertsOperationId: row.revertsOperationId,
    rolledBackAt: row.rolledBackAt?.toISOString() ?? null,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface RecordFileOperationInput {
  projectId: string;
  userId: string;
  source: DbProjectSource;
  planId?: string | null;
  taskId?: string | null;
  operation: FileOperationHistoryItem["operation"];
  status: FileOperationHistoryStatus;
  path: string;
  newPath?: string | null;
  summary?: string | null;
  previousFingerprint?: string | null;
  newFingerprint?: string | null;
  previousSize?: number | null;
  newSize?: number | null;
  previousContent?: string | null;
  newContent?: string | null;
  diffStats?: DiffStatsDTO | null;
  revertsOperationId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Records a file operation audit entry.
 * Security rules:
 * - Never persists content for sensitive paths.
 * - Never persists file content for LOCAL projects (files stay in the user's browser).
 * - Enforces MAX_BACKUP_CONTENT_BYTES for CREATED project rollback backups.
 */
export async function recordFileOperation(
  input: RecordFileOperationInput
): Promise<FileOperationHistoryItem> {
  const isSensitive =
    isBlockedSensitivePath(input.path) ||
    (input.newPath ? isBlockedSensitivePath(input.newPath) : false);
  const allowBackup = input.source === "CREATED" && !isSensitive;

  let storedPreviousContent: string | null = null;
  let storedNewContent: string | null = null;
  let backupTruncated = false;

  if (allowBackup && input.previousContent !== undefined && input.previousContent !== null) {
    if (getUtf8ByteLength(input.previousContent) <= MAX_BACKUP_CONTENT_BYTES) {
      storedPreviousContent = input.previousContent;
    } else {
      backupTruncated = true;
    }
  }

  if (allowBackup && input.newContent !== undefined && input.newContent !== null) {
    if (getUtf8ByteLength(input.newContent) <= MAX_BACKUP_CONTENT_BYTES) {
      storedNewContent = input.newContent;
    } else {
      backupTruncated = true;
    }
  }

  const canRollback =
    input.source === "CREATED" &&
    input.status === "applied" &&
    !isSensitive &&
    !backupTruncated &&
    (input.operation === "create_file" ||
      input.operation === "edit_file" ||
      input.operation === "rename_file" ||
      input.operation === "rename_directory" ||
      input.operation === "create_directory" ||
      (input.operation === "delete_file" && storedPreviousContent !== null));

  const row = await prisma.fileOperationRecord.create({
    data: {
      projectId: input.projectId,
      userId: input.userId,
      source: input.source,
      planId: input.planId ?? null,
      taskId: input.taskId ?? null,
      operation: toDbOperationType(input.operation),
      status: toDbOperationStatus(input.status),
      path: input.path,
      newPath: input.newPath ?? null,
      summary: input.summary ?? null,
      previousFingerprint: input.previousFingerprint ?? null,
      newFingerprint: input.newFingerprint ?? null,
      previousSize: input.previousSize ?? null,
      newSize: input.newSize ?? null,
      previousContent: storedPreviousContent,
      newContent: storedNewContent,
      backupTruncated,
      canRollback,
      diffStats: (input.diffStats ?? undefined) as Prisma.InputJsonValue | undefined,
      revertsOperationId: input.revertsOperationId ?? null,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });

  return toHistoryDTO(row);
}

export async function listProjectFileOperationHistory(input: {
  userId: string;
  projectId: string;
  limit?: number;
  planId?: string;
}): Promise<FileOperationHistoryItem[]> {
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const rows = await prisma.fileOperationRecord.findMany({
    where: {
      projectId: input.projectId,
      userId: input.userId,
      ...(input.planId ? { planId: input.planId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.map(toHistoryDTO);
}
