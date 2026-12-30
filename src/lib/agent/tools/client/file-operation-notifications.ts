"use client";

import {
  deleteLocalProjectEntry,
  isLocalDirectoryEmpty,
  readLocalProjectFile,
} from "@/lib/local-file-store";
import { LocalFileOperationAdapter } from "@/lib/agent/tools/adapters/local-file-operations";
import {
  computeContentFingerprint,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";
import type {
  FileOperationErrorCode,
  FileOperationName,
} from "@/lib/agent/tools/types/file-operation-types";

export type NotificationProjectSource = "LOCAL" | "CREATED" | "GITHUB";

export type ReversibleFileOperation =
  | "create_file"
  | "edit_file"
  | "delete_file"
  | "rename_file"
  | "create_directory";

export function getDisplayName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) return filePath;
  const parts = normalized.split("/");
  return parts[parts.length - 1] || normalized;
}

export function formatFileOpSuccessMessage(
  operation: FileOperationName | "delete_directory" | "rollback",
  path: string,
  newPath?: string
): string {
  const name = getDisplayName(path);
  switch (operation) {
    case "create_file":
      return `New file created — ${name}`;
    case "edit_file":
      return `File saved — ${name}`;
    case "delete_file":
      return `File deleted — ${name}`;
    case "delete_directory":
      return `Folder deleted — ${name}`;
    case "rename_file": {
      const nextName = newPath ? getDisplayName(newPath) : name;
      return `File renamed — ${name} → ${nextName}`;
    }
    case "create_directory":
      return `Folder created — ${name}`;
    case "revert_change":
    case "rollback":
      return `Changes reverted — ${name}`;
    default:
      return `Operation completed — ${name}`;
  }
}

export function formatFileOpErrorMessage(
  operation: FileOperationName | "delete_directory" | "rollback",
  code?: FileOperationErrorCode | string | null,
  detail?: string | null
): { title: string; message: string; type: "error" | "warning" } {
  if (code === "VERSION_CONFLICT") {
    return {
      title: "Conflict detected",
      message:
        detail?.trim() ||
        "File has changed since your last version. Refresh before retrying.",
      type: "warning",
    };
  }

  const defaultTitle = (() => {
    switch (operation) {
      case "create_file":
        return "Unable to create file";
      case "edit_file":
        return "File could not be saved";
      case "delete_file":
      case "delete_directory":
        return "Deletion failed";
      case "rename_file":
        return "Unable to rename file";
      case "create_directory":
        return "Unable to create folder";
      case "revert_change":
      case "rollback":
        return "Undo failed";
      default:
        return "Operation failed";
    }
  })();

  return {
    title: defaultTitle,
    message: detail?.trim() || defaultTitle,
    type: "error",
  };
}

export function canExposeUndo(input: {
  source: NotificationProjectSource;
  operation: FileOperationName | "delete_directory";
  operationId?: string | null;
  reversible?: boolean;
}): boolean {
  // GitHub projects are strictly read-only.
  if (input.source === "GITHUB") return false;
  if (input.reversible === false) return false;
  if (input.operation === "delete_directory") return false;

  const isReversibleOp =
    input.operation === "create_file" ||
    input.operation === "edit_file" ||
    input.operation === "delete_file" ||
    input.operation === "rename_file" ||
    input.operation === "create_directory";

  if (!isReversibleOp) return false;

  // CREATED projects must always bind Undo to a persisted FileOperationRecord ID.
  if (input.source === "CREATED" && !input.operationId) {
    return false;
  }

  return true;
}

export function buildFileOpDedupeKey(
  operation: string,
  path: string,
  status: "success" | "error" | "warning" | "rolled_back"
): string {
  return `file-op:${status}:${operation}:${path}`;
}

export interface LocalUndoTarget {
  operationId?: string;
  operation: ReversibleFileOperation;
  path: string;
  newPath?: string;
  previousContent?: string;
  previousFingerprint?: string | null;
  expectedCurrentFingerprint?: string | null;
}

export interface LocalUndoResult {
  success: boolean;
  code?: FileOperationErrorCode;
  message: string;
  removedPath?: string;
  removedType?: "file" | "dir";
  restoredPath?: string;
  restoredContent?: string;
  currentFingerprint?: string | null;
  renameRestore?: { from: string; to: string };
  needsReconnect?: boolean;
}

/**
 * Executes a real, verified rollback directly against the browser's active
 * FileSystemDirectoryHandle via LocalFileOperationAdapter and local-file-store.
 * Verifies current fingerprints and sensitive-file restrictions before mutating.
 */
export async function executeLocalUndo(
  projectId: string,
  target: LocalUndoTarget
): Promise<LocalUndoResult> {
  if (
    isBlockedSensitivePath(target.path) ||
    (target.newPath ? isBlockedSensitivePath(target.newPath) : false)
  ) {
    return {
      success: false,
      code: "SENSITIVE_FILE_BLOCKED",
      message: "Rolling back sensitive files is blocked for security.",
    };
  }

  const adapter = new LocalFileOperationAdapter(projectId);

  if (target.operation === "create_file") {
    const existing = await readLocalProjectFile(projectId, target.path);
    if (existing.status === "needs_reconnect") {
      return {
        success: false,
        code: "SOURCE_DISCONNECTED",
        needsReconnect: true,
        message: "Local folder handle is disconnected. Reconnect to undo.",
      };
    }

    if (existing.status === "ok" && !existing.file.isBinary && !existing.file.truncated) {
      const actualFp = await computeContentFingerprint(existing.file.content);
      if (
        target.expectedCurrentFingerprint &&
        actualFp !== target.expectedCurrentFingerprint
      ) {
        return {
          success: false,
          code: "VERSION_CONFLICT",
          message:
            "File has changed since your last version. Refresh before retrying.",
        };
      }
    }

    const delRes = await adapter.deleteFile(target.path, {
      type: "file",
      expectedFingerprint: target.expectedCurrentFingerprint ?? undefined,
    });
    if (!delRes.success) {
      return {
        success: false,
        code: delRes.error?.code,
        needsReconnect: delRes.error?.code === "SOURCE_DISCONNECTED",
        message: delRes.error?.message || "Unable to remove created file.",
      };
    }

    // Read-back verification
    const verify = await readLocalProjectFile(projectId, target.path);
    if (verify.status === "ok") {
      return {
        success: false,
        code: "INTERNAL_ERROR",
        message: `Undo verification failed: "${getDisplayName(target.path)}" still exists on disk.`,
      };
    }

    return {
      success: true,
      removedPath: target.path,
      removedType: "file",
      message: formatFileOpSuccessMessage("revert_change", target.path),
    };
  }

  if (target.operation === "edit_file") {
    if (target.previousContent === undefined) {
      return {
        success: false,
        code: "ROLLBACK_UNAVAILABLE",
        message: "Previous file content is unavailable to undo this edit.",
      };
    }

    const editRes = await adapter.editFile(target.path, target.previousContent, {
      expectedFingerprint: target.expectedCurrentFingerprint ?? undefined,
    });
    if (!editRes.success) {
      return {
        success: false,
        code: editRes.error?.code,
        needsReconnect: editRes.error?.code === "SOURCE_DISCONNECTED",
        message:
          editRes.error?.code === "VERSION_CONFLICT"
            ? "File has changed since your last version. Refresh before retrying."
            : editRes.error?.message || "Unable to restore previous content.",
      };
    }

    const verifyFp = editRes.currentVersion ?? null;
    if (
      target.previousFingerprint &&
      verifyFp &&
      verifyFp !== target.previousFingerprint
    ) {
      return {
        success: false,
        code: "INTERNAL_ERROR",
        message: `Undo verification failed for "${getDisplayName(target.path)}".`,
      };
    }

    return {
      success: true,
      restoredPath: target.path,
      restoredContent: target.previousContent,
      currentFingerprint: verifyFp,
      message: formatFileOpSuccessMessage("revert_change", target.path),
    };
  }

  if (target.operation === "delete_file") {
    if (target.previousContent === undefined) {
      return {
        success: false,
        code: "ROLLBACK_UNAVAILABLE",
        message: "Deleted file backup content is unavailable for restoration.",
      };
    }

    const existing = await readLocalProjectFile(projectId, target.path);
    if (existing.status === "needs_reconnect") {
      return {
        success: false,
        code: "SOURCE_DISCONNECTED",
        needsReconnect: true,
        message: "Local folder handle is disconnected. Reconnect to undo.",
      };
    }
    if (existing.status === "ok") {
      return {
        success: false,
        code: "VERSION_CONFLICT",
        message: `Cannot restore "${getDisplayName(target.path)}" because a newer file already exists at that path.`,
      };
    }

    const createRes = await adapter.createFile(target.path, target.previousContent, {
      expectedAbsent: true,
    });
    if (!createRes.success) {
      return {
        success: false,
        code: createRes.error?.code,
        needsReconnect: createRes.error?.code === "SOURCE_DISCONNECTED",
        message: createRes.error?.message || "Unable to restore deleted file.",
      };
    }

    if (!createRes.verified) {
      return {
        success: false,
        code: "INTERNAL_ERROR",
        message: `Undo verification failed while restoring "${getDisplayName(target.path)}".`,
      };
    }

    return {
      success: true,
      restoredPath: target.path,
      restoredContent: target.previousContent,
      currentFingerprint: createRes.currentVersion ?? null,
      message: formatFileOpSuccessMessage("revert_change", target.path),
    };
  }

  if (target.operation === "rename_file" && target.newPath) {
    const targetCheck = await readLocalProjectFile(projectId, target.path);
    if (targetCheck.status === "needs_reconnect") {
      return {
        success: false,
        code: "SOURCE_DISCONNECTED",
        needsReconnect: true,
        message: "Local folder handle is disconnected. Reconnect to undo.",
      };
    }
    if (targetCheck.status === "ok") {
      return {
        success: false,
        code: "VERSION_CONFLICT",
        message: `Cannot undo rename because "${getDisplayName(target.path)}" already exists again.`,
      };
    }

    const renameRes = await adapter.renameFile(target.newPath, target.path, {
      type: "file",
      expectedFingerprint: target.expectedCurrentFingerprint ?? undefined,
    });
    if (!renameRes.success) {
      return {
        success: false,
        code: renameRes.error?.code,
        needsReconnect: renameRes.error?.code === "SOURCE_DISCONNECTED",
        message:
          renameRes.error?.code === "VERSION_CONFLICT"
            ? "File has changed since your last version. Refresh before retrying."
            : renameRes.error?.message || "Unable to restore original filename.",
      };
    }

    return {
      success: true,
      renameRestore: { from: target.newPath, to: target.path },
      restoredPath: target.path,
      currentFingerprint: renameRes.currentVersion ?? null,
      message: formatFileOpSuccessMessage("revert_change", target.path),
    };
  }

  if (target.operation === "create_directory") {
    const emptyCheck = await isLocalDirectoryEmpty(projectId, target.path);
    if (emptyCheck.status === "needs_reconnect") {
      return {
        success: false,
        code: "SOURCE_DISCONNECTED",
        needsReconnect: true,
        message: "Local folder handle is disconnected. Reconnect to undo.",
      };
    }
    if (emptyCheck.status !== "ok") {
      return {
        success: false,
        code: "PERMISSION_DENIED",
        message: emptyCheck.error,
      };
    }
    if (!emptyCheck.data.empty) {
      return {
        success: false,
        code: "VERSION_CONFLICT",
        message: `Cannot undo folder creation: "${getDisplayName(target.path)}" is no longer empty.`,
      };
    }

    const removeRes = await deleteLocalProjectEntry(projectId, target.path, "dir", {
      recursive: false,
    });
    if (removeRes.status === "needs_reconnect") {
      return {
        success: false,
        code: "SOURCE_DISCONNECTED",
        needsReconnect: true,
        message: "Local folder handle is disconnected. Reconnect to undo.",
      };
    }
    if (removeRes.status !== "ok") {
      return {
        success: false,
        code: "VERSION_CONFLICT",
        message: removeRes.error,
      };
    }

    return {
      success: true,
      removedPath: target.path,
      removedType: "dir",
      message: formatFileOpSuccessMessage("revert_change", target.path),
    };
  }

  return {
    success: false,
    code: "ROLLBACK_UNAVAILABLE",
    message: "Undo is not supported for this operation.",
  };
}
