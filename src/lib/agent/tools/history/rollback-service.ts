import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { FileTreeNode } from "@/lib/project-types";
import {
  FileOperationError,
  type FileOperationResult,
} from "@/lib/agent/tools/types/file-operation-types";
import {
  computeContentFingerprint,
  getUtf8ByteLength,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";
import {
  assertExpectedFingerprint,
  assertMutationApproval,
} from "@/lib/agent/tools/security/operation-guard";
import {
  ensurePathInTree,
  removePathFromTree,
  renamePathInTree,
} from "@/lib/agent/tools/adapters/tree-utils";
import { recordFileOperation } from "@/lib/agent/tools/history/change-history";

function asTree(value: unknown): FileTreeNode[] {
  return Array.isArray(value) ? (value as FileTreeNode[]) : [];
}

/**
 * Safe rollback engine for database-backed CREATED project operations.
 * Verifies current file version fingerprint before reverting so newer
 * user edits are never silently overwritten.
 */
export async function rollbackFileOperation(input: {
  userId: string;
  projectId: string;
  operationId: string;
  confirmRollback: boolean;
  expectedCurrentFingerprint?: string | null;
}): Promise<FileOperationResult<{ revertedOperationId: string; action: string }>> {
  assertMutationApproval({
    operation: "revert_change",
    confirmMutation: input.confirmRollback,
    confirmDestructive: input.confirmRollback,
  });

  const record = await prisma.fileOperationRecord.findFirst({
    where: {
      id: input.operationId,
      projectId: input.projectId,
      userId: input.userId,
    },
  });

  if (!record) {
    throw new FileOperationError(
      "FILE_NOT_FOUND",
      "File operation record not found.",
      404
    );
  }

  if (record.source !== "CREATED") {
    throw new FileOperationError(
      "ROLLBACK_UNAVAILABLE",
      record.source === "LOCAL"
        ? "Local project rollback must run in the browser using your active directory handle."
        : "GitHub project operations are read-only and cannot be rolled back.",
      400
    );
  }

  if (record.status === "ROLLED_BACK" || record.rolledBackAt) {
    throw new FileOperationError(
      "ROLLBACK_UNAVAILABLE",
      "This operation has already been rolled back.",
      409
    );
  }

  if (!record.canRollback || record.backupTruncated) {
    throw new FileOperationError(
      "ROLLBACK_UNAVAILABLE",
      "Rollback backup is unavailable for this operation (oversized or non-reversible).",
      400
    );
  }

  if (
    isBlockedSensitivePath(record.path) ||
    (record.newPath ? isBlockedSensitivePath(record.newPath) : false)
  ) {
    throw new FileOperationError(
      "SENSITIVE_FILE_BLOCKED",
      "Rolling back sensitive files is blocked for security.",
      403
    );
  }

  const now = new Date();
  let rollbackAction = "";
  let nextTree: FileTreeNode[] = [];

  await prisma.$transaction(async (tx) => {
    const project = await tx.project.findFirst({
      where: { id: input.projectId, userId: input.userId },
      select: { fileTree: true },
    });
    if (!project) {
      throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
    }

    const currentTree = asTree(project.fileTree);

    if (record.operation === "CREATE_FILE") {
      const existing = await tx.projectFile.findUnique({
        where: { projectId_path: { projectId: input.projectId, path: record.path } },
      });
      if (existing) {
        const currentFp = await computeContentFingerprint(existing.content);
        assertExpectedFingerprint({
          path: record.path,
          actualFingerprint: currentFp,
          expectedFingerprint: input.expectedCurrentFingerprint ?? record.newFingerprint,
        });
        await tx.projectFile.delete({ where: { id: existing.id } });
      }
      nextTree = removePathFromTree(currentTree, record.path, "file");
      rollbackAction = `Removed created file "${record.path}".`;
    } else if (record.operation === "EDIT_FILE") {
      if (record.previousContent === null && record.previousFingerprint !== null) {
        throw new FileOperationError(
          "ROLLBACK_UNAVAILABLE",
          "Original file backup content is missing for this edit.",
          400
        );
      }

      const existing = await tx.projectFile.findUnique({
        where: { projectId_path: { projectId: input.projectId, path: record.path } },
      });
      const currentFp = existing
        ? await computeContentFingerprint(existing.content)
        : null;

      assertExpectedFingerprint({
        path: record.path,
        actualFingerprint: currentFp,
        expectedFingerprint: input.expectedCurrentFingerprint ?? record.newFingerprint,
      });

      if (record.previousContent === null) {
        // File did not exist before edit
        if (existing) {
          await tx.projectFile.delete({ where: { id: existing.id } });
        }
        nextTree = removePathFromTree(currentTree, record.path, "file");
        rollbackAction = `Removed "${record.path}" (did not exist before edit).`;
      } else {
        const size = getUtf8ByteLength(record.previousContent);
        await tx.projectFile.upsert({
          where: { projectId_path: { projectId: input.projectId, path: record.path } },
          create: {
            projectId: input.projectId,
            path: record.path,
            content: record.previousContent,
            size,
          },
          update: {
            content: record.previousContent,
            size,
          },
        });
        nextTree = ensurePathInTree(currentTree, record.path, "file", size);
        rollbackAction = `Restored previous content of "${record.path}".`;
      }
    } else if (record.operation === "DELETE_FILE") {
      if (record.previousContent === null) {
        throw new FileOperationError(
          "ROLLBACK_UNAVAILABLE",
          "Deleted file backup content is unavailable.",
          400
        );
      }
      const existing = await tx.projectFile.findUnique({
        where: { projectId_path: { projectId: input.projectId, path: record.path } },
      });
      if (existing) {
        throw new FileOperationError(
          "VERSION_CONFLICT",
          `Cannot restore "${record.path}" because a new file already exists at that path.`,
          409
        );
      }
      const size = getUtf8ByteLength(record.previousContent);
      await tx.projectFile.create({
        data: {
          projectId: input.projectId,
          path: record.path,
          content: record.previousContent,
          size,
        },
      });
      nextTree = ensurePathInTree(currentTree, record.path, "file", size);
      rollbackAction = `Restored deleted file "${record.path}".`;
    } else if (record.operation === "RENAME_FILE" && record.newPath) {
      const moved = await tx.projectFile.findUnique({
        where: { projectId_path: { projectId: input.projectId, path: record.newPath } },
      });
      if (!moved) {
        throw new FileOperationError(
          "VERSION_CONFLICT",
          `Cannot reverse rename: "${record.newPath}" no longer exists.`,
          409
        );
      }
      const currentFp = await computeContentFingerprint(moved.content);
      assertExpectedFingerprint({
        path: record.newPath,
        actualFingerprint: currentFp,
        expectedFingerprint: input.expectedCurrentFingerprint ?? record.newFingerprint,
      });

      const originalTaken = await tx.projectFile.findUnique({
        where: { projectId_path: { projectId: input.projectId, path: record.path } },
      });
      if (originalTaken) {
        throw new FileOperationError(
          "VERSION_CONFLICT",
          `Cannot reverse rename because "${record.path}" already exists again.`,
          409
        );
      }

      await tx.projectFile.update({
        where: { id: moved.id },
        data: { path: record.path },
      });
      nextTree = renamePathInTree(currentTree, record.newPath, record.path, "file");
      rollbackAction = `Renamed "${record.newPath}" back to "${record.path}".`;
    } else if (record.operation === "CREATE_DIRECTORY") {
      const prefix = `${record.path}/`;
      const hasTreeChildren = currentTree.some((node) =>
        node.path.startsWith(prefix)
      );
      const childFiles = await tx.projectFile.findMany({
        where: {
          projectId: input.projectId,
          path: { startsWith: prefix },
        },
        select: { id: true },
      });

      if (hasTreeChildren || childFiles.length > 0) {
        throw new FileOperationError(
          "VERSION_CONFLICT",
          `Cannot undo folder creation: "${record.path}" is not empty.`,
          409
        );
      }

      nextTree = removePathFromTree(currentTree, record.path, "dir");
      const dirStillPresent = nextTree.some((node) => node.path === record.path);
      if (dirStillPresent) {
        throw new FileOperationError(
          "INTERNAL_ERROR",
          `Rollback verification failed: folder "${record.path}" still present.`,
          500
        );
      }
      rollbackAction = `Removed empty folder "${record.path}".`;
    } else {
      throw new FileOperationError(
        "ROLLBACK_UNAVAILABLE",
        `Rollback is not implemented for operation type "${record.operation}".`,
        400
      );
    }

    await tx.project.update({
      where: { id: input.projectId },
      data: {
        fileTree: nextTree as unknown as Prisma.InputJsonValue,
        lastOpenedAt: now,
      },
    });

    await tx.fileOperationRecord.update({
      where: { id: record.id },
      data: {
        status: "ROLLED_BACK",
        canRollback: false,
        rolledBackAt: now,
        rolledBackById: input.userId,
      },
    });
  });

  const rollbackEntry = await recordFileOperation({
    projectId: input.projectId,
    userId: input.userId,
    source: record.source,
    planId: record.planId,
    taskId: record.taskId,
    operation: "rollback",
    status: "applied",
    path: record.path,
    newPath: record.newPath,
    summary: rollbackAction,
    previousFingerprint: record.newFingerprint,
    newFingerprint: record.previousFingerprint,
    revertsOperationId: record.id,
  });

  return {
    success: true,
    operation: "revert_change",
    source: "created",
    path: record.path,
    ...(record.newPath ? { newPath: record.newPath } : {}),
    previousVersion: record.newFingerprint,
    currentVersion: record.previousFingerprint,
    changed: true,
    verified: true,
    timestamp: now.toISOString(),
    operationId: rollbackEntry.id,
    fileTree: nextTree,
    data: {
      revertedOperationId: record.id,
      action: rollbackAction,
    },
  };
}
