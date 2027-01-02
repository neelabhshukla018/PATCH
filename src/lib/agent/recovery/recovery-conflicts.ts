import crypto from "node:crypto";
import {
  checkFileOperationSecurity,
  computeContentFingerprint,
} from "@/lib/agent/tools/security/file-security";
import type {
  ProjectSourceMode,
  RecoveryConflictCode,
  RecoveryConflictDTO,
  RecoveryItemPlanInput,
  RecoveryLiveFileState,
} from "@/lib/agent/recovery/recovery-types";

function makeConflictId(
  code: RecoveryConflictCode,
  itemKey: string,
  path: string
): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${code}:${itemKey}:${path}`)
    .digest("hex")
    .slice(0, 10);
  return `rcf_${digest}`;
}

export function createRecoveryConflict(
  input: Omit<RecoveryConflictDTO, "id">
): RecoveryConflictDTO {
  return {
    id: makeConflictId(input.code, input.itemKey, input.path),
    ...input,
  };
}

/**
 * Redacts common secret patterns from recovery error messages, logs, and reports.
 */
export function redactRecoverySecrets(text: string): string {
  if (!text) return "";
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, "$1[REDACTED]")
    .replace(/(sk-[A-Za-z0-9_-]{12,})/g, "[REDACTED_KEY]")
    .replace(/(ghp_[A-Za-z0-9]{20,})/g, "[REDACTED_TOKEN]")
    .replace(/(AIza[0-9A-Za-z\-_]{20,})/g, "[REDACTED_KEY]")
    .replace(
      /((?:password|secret|token|api[_-]?key|database_url)\s*[:=]\s*["']?)[^\s"',;]+/gi,
      "$1[REDACTED]"
    );
}

/**
 * Resolves safe reverse recovery order using Kahn's topological sort.
 * If forward execution ran A -> B (B depends on A), recovery must run B -> A.
 */
export function resolveRecoveryOrder(
  items: Array<{ itemKey: string; dependsOn: string[]; executionOrder?: number }>
): {
  orderedItemKeys: string[];
  cycleKeys: string[];
  missingDependencies: Array<{ itemKey: string; missingDep: string }>;
} {
  const knownKeys = new Set(items.map((i) => i.itemKey));
  const missingDependencies: Array<{ itemKey: string; missingDep: string }> = [];
  const inDegree = new Map<string, number>();
  const reverseAdj = new Map<string, string[]>();

  const sortedItems = items
    .slice()
    .sort(
      (a, b) =>
        (b.executionOrder ?? 0) - (a.executionOrder ?? 0) ||
        b.itemKey.localeCompare(a.itemKey)
    );

  for (const item of sortedItems) {
    inDegree.set(item.itemKey, 0);
    reverseAdj.set(item.itemKey, []);
  }

  // Forward edge: dep -> item. Recovery edge: item -> dep (undo dependent first).
  for (const item of sortedItems) {
    for (const dep of new Set(item.dependsOn)) {
      if (dep === item.itemKey || !knownKeys.has(dep)) {
        missingDependencies.push({ itemKey: item.itemKey, missingDep: dep });
        continue;
      }
      reverseAdj.get(item.itemKey)!.push(dep);
      inDegree.set(dep, (inDegree.get(dep) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const item of sortedItems) {
    if ((inDegree.get(item.itemKey) ?? 0) === 0) {
      queue.push(item.itemKey);
    }
  }

  const orderedItemKeys: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    orderedItemKeys.push(current);
    for (const next of reverseAdj.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  const cycleKeys = sortedItems
    .map((i) => i.itemKey)
    .filter((k) => !orderedItemKeys.includes(k));

  return { orderedItemKeys, cycleKeys, missingDependencies };
}

/**
 * Pure conflict intelligence detector for a single recovery item.
 * Never mutates files and never auto-resolves ambiguous conflicts.
 */
export async function detectRecoveryItemConflicts(input: {
  item: RecoveryItemPlanInput;
  source: ProjectSourceMode;
  livePrimary: RecoveryLiveFileState;
  liveSecondary?: RecoveryLiveFileState | null; // destination for rename operations
  bridgeAvailable?: boolean;
}): Promise<{
  conflicts: RecoveryConflictDTO[];
  expectedRestoreFingerprint: string | null;
}> {
  const { item, source, livePrimary, liveSecondary } = input;
  const conflicts: RecoveryConflictDTO[] = [];

  // 1. Adapter boundary check
  if (source === "GITHUB") {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_UNSUPPORTED_ADAPTER",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        message: "GitHub projects are strictly read-only. Remote rollback is not supported.",
        safeNextAction: "Perform rollback manually in Git or your local clone.",
      })
    );
    return { conflicts, expectedRestoreFingerprint: item.originalFingerprint };
  }

  if (source === "LOCAL" && input.bridgeAvailable === false) {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_UNSUPPORTED_ADAPTER",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        message: "Local workspace filesystem bridge is unavailable. Server-side recovery cannot modify local files.",
        safeNextAction: "Reconnect your local folder in the browser and re-run recovery planning.",
      })
    );
    return { conflicts, expectedRestoreFingerprint: item.originalFingerprint };
  }

  // 2. Path traversal & sensitive path security check
  const isDirOp =
    item.operation === "create_directory" || item.operation === "rename_directory";
  const primaryCheck = checkFileOperationSecurity(item.path, {
    entryType: isDirOp ? "dir" : "file",
  });
  if (!primaryCheck.allowed) {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_PATH_BLOCKED",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        message: primaryCheck.reason ?? `Path "${item.path}" is blocked by security policy.`,
        safeNextAction: "Skip this item; sensitive or invalid paths cannot be automatically recovered.",
      })
    );
  }

  if (item.newPath) {
    const secondaryCheck = checkFileOperationSecurity(item.newPath, {
      entryType: isDirOp ? "dir" : "file",
    });
    if (!secondaryCheck.allowed) {
      conflicts.push(
        createRecoveryConflict({
          code: "RECOVERY_PATH_BLOCKED",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.newPath,
          relatedPath: item.path,
          message:
            secondaryCheck.reason ??
            `Destination path "${item.newPath}" is blocked by security policy.`,
          safeNextAction: "Skip this item; sensitive or invalid destination paths cannot be automatically recovered.",
        })
      );
    }
  }

  // 3. Symlink escape protection
  if (livePrimary.isSymlink && livePrimary.symlinkEscapesRoot) {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_PATH_BLOCKED",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        message: `Path "${item.path}" is a symlink pointing outside the project root.`,
        safeNextAction: "Inspect and remove or fix the symlink manually before retrying.",
      })
    );
  }
  if (liveSecondary?.isSymlink && liveSecondary.symlinkEscapesRoot && item.newPath) {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_PATH_BLOCKED",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.newPath,
        relatedPath: item.path,
        message: `Destination "${item.newPath}" is a symlink pointing outside the project root.`,
        safeNextAction: "Inspect and remove or fix the symlink manually before retrying.",
      })
    );
  }

  // 4. Snapshot integrity check (when snapshot content is provided)
  if (item.snapshotCorrupted) {
    conflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_SNAPSHOT_CORRUPTED",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        expectedFingerprint: item.originalFingerprint,
        message: `Pre-change snapshot for "${item.path}" is marked corrupted.`,
        safeNextAction: "Skip automatic restore and recover manually from version control.",
      })
    );
  } else if (
    item.snapshotAvailable &&
    typeof item.snapshotContent === "string" &&
    item.originalFingerprint
  ) {
    const computed = await computeContentFingerprint(item.snapshotContent);
    if (computed !== item.originalFingerprint) {
      conflicts.push(
        createRecoveryConflict({
          code: "RECOVERY_SNAPSHOT_CORRUPTED",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.path,
          expectedFingerprint: item.originalFingerprint,
          currentFingerprint: computed,
          message: `Snapshot content hash for "${item.path}" does not match recorded original fingerprint.`,
          safeNextAction: "Do not restore corrupted snapshot. Inspect file history manually.",
        })
      );
    }
  }

  // 5. Operation-specific conflict checks
  let expectedRestoreFingerprint: string | null = item.originalFingerprint;

  switch (item.operation) {
    case "create": {
      expectedRestoreFingerprint = null; // File should not exist after undo
      if (livePrimary.exists) {
        if (
          item.expectedCurrentFingerprint &&
          livePrimary.fingerprint &&
          livePrimary.fingerprint !== item.expectedCurrentFingerprint
        ) {
          conflicts.push(
            createRecoveryConflict({
              code: "RECOVERY_CONTENT_CHANGED",
              severity: "blocking",
              itemKey: item.itemKey,
              path: item.path,
              expectedFingerprint: item.expectedCurrentFingerprint,
              currentFingerprint: livePrimary.fingerprint,
              message: `Created file "${item.path}" was modified after the original operation. Removing it could lose newer user changes.`,
              safeNextAction: "Review the diff and choose keep_current or skip before proceeding.",
            })
          );
        } else if (
          item.expectedCurrentFingerprint &&
          !livePrimary.fingerprint
        ) {
          conflicts.push(
            createRecoveryConflict({
              code: "RECOVERY_FINGERPRINT_MISMATCH",
              severity: "blocking",
              itemKey: item.itemKey,
              path: item.path,
              expectedFingerprint: item.expectedCurrentFingerprint,
              currentFingerprint: null,
              message: `Unable to verify current fingerprint of created file "${item.path}".`,
              safeNextAction: "Re-scan the file before attempting deletion.",
            })
          );
        }
      } else {
        // Already deleted — not blocking, warn that file is already absent
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_FILE_DELETED",
            severity: "warning",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: item.expectedCurrentFingerprint,
            currentFingerprint: null,
            message: `Created file "${item.path}" is already absent.`,
            safeNextAction: "Safe to skip; target state already matches pre-change state.",
          })
        );
      }
      break;
    }

    case "update": {
      if (!item.snapshotAvailable || item.snapshotTruncated) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_SNAPSHOT_MISSING",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: item.originalFingerprint,
            currentFingerprint: livePrimary.fingerprint,
            message: item.snapshotTruncated
              ? `Snapshot for "${item.path}" was truncated and cannot be safely restored.`
              : `Authoritative pre-change snapshot for "${item.path}" is missing.`,
            safeNextAction: "Skip this item and restore manually from git or local backup.",
          })
        );
      }

      if (!livePrimary.exists) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_FILE_DELETED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: item.expectedCurrentFingerprint,
            currentFingerprint: null,
            message: `File "${item.path}" was deleted after the original update.`,
            safeNextAction: "Confirm whether you want to keep it deleted (skip) or restore from snapshot manually.",
          })
        );
      } else if (
        item.expectedCurrentFingerprint &&
        livePrimary.fingerprint !== item.expectedCurrentFingerprint
      ) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_CONTENT_CHANGED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: item.expectedCurrentFingerprint,
            currentFingerprint: livePrimary.fingerprint,
            message: `File "${item.path}" has been modified since the original update. Restoring it would overwrite newer changes.`,
            safeNextAction: "Review the current file content and explicitly skip or keep current changes.",
          })
        );
      }

      if (livePrimary.parentExists === false) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_PARENT_MISSING",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            message: `Parent directory for "${item.path}" is missing.`,
            safeNextAction: "Restore or recreate the parent directory before recovering this file.",
          })
        );
      }
      break;
    }

    case "delete": {
      if (!item.snapshotAvailable || item.snapshotTruncated) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_SNAPSHOT_MISSING",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: item.originalFingerprint,
            currentFingerprint: livePrimary.fingerprint,
            message: item.snapshotTruncated
              ? `Deleted file snapshot for "${item.path}" was truncated and cannot be restored.`
              : `Deleted file snapshot for "${item.path}" is missing.`,
            safeNextAction: "Recover this file from Git or backup storage manually.",
          })
        );
      }

      if (livePrimary.exists) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_TARGET_EXISTS",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedFingerprint: null,
            currentFingerprint: livePrimary.fingerprint,
            message: `Cannot restore deleted file "${item.path}" because a file already exists at that path.`,
            safeNextAction: "Inspect the existing file and choose keep_current or rename it before restoring.",
          })
        );
      }

      if (livePrimary.parentExists === false) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_PARENT_MISSING",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            message: `Parent directory for "${item.path}" no longer exists.`,
            safeNextAction: "Restore the parent directory before restoring this deleted file.",
          })
        );
      }
      break;
    }

    case "rename":
    case "rename_directory": {
      if (!item.newPath) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_PATH_BLOCKED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            message: `Rename operation for "${item.path}" is missing its destination path.`,
            safeNextAction: "Skip this item; insufficient metadata to reverse rename.",
          })
        );
        break;
      }

      // Check destination exists (where the file currently lives)
      if (!liveSecondary || !liveSecondary.exists) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_FILE_DELETED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.newPath,
            relatedPath: item.path,
            expectedFingerprint: item.expectedCurrentFingerprint,
            currentFingerprint: null,
            message: `Cannot reverse rename: "${item.newPath}" no longer exists.`,
            safeNextAction: "Verify whether the file was moved or deleted manually.",
          })
        );
      } else if (
        item.operation === "rename" &&
        item.expectedCurrentFingerprint &&
        liveSecondary.fingerprint !== item.expectedCurrentFingerprint
      ) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_CONTENT_CHANGED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.newPath,
            relatedPath: item.path,
            expectedFingerprint: item.expectedCurrentFingerprint,
            currentFingerprint: liveSecondary.fingerprint,
            message: `Renamed file "${item.newPath}" was modified after the rename.`,
            safeNextAction: "Review the newer content before reversing the rename.",
          })
        );
      }

      // Check original path is not occupied
      if (livePrimary.exists) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_ORIGIN_OCCUPIED",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            relatedPath: item.newPath,
            currentFingerprint: livePrimary.fingerprint,
            message: `Cannot restore "${item.newPath}" back to "${item.path}" because the original path is already occupied.`,
            safeNextAction: "Move or remove the conflicting file at the original path first.",
          })
        );
      }
      break;
    }

    case "create_directory": {
      expectedRestoreFingerprint = null;
      if (livePrimary.exists && livePrimary.isEmptyDir === false) {
        conflicts.push(
          createRecoveryConflict({
            code: "RECOVERY_DIRECTORY_NOT_EMPTY",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            message: `Cannot remove created directory "${item.path}" because it contains child files or subdirectories.`,
            safeNextAction: "Recover or remove child files first before removing this directory.",
          })
        );
      }
      break;
    }
  }

  return { conflicts, expectedRestoreFingerprint };
}
