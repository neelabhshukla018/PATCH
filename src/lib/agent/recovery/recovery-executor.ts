import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { computeContentFingerprint } from "@/lib/agent/tools/security/file-security";
import { validateRelativeProjectPath } from "@/lib/agent/tools/security/path-validator";
import {
  computeAggregateRecoveryStatus,
} from "@/lib/agent/recovery/recovery-lifecycle";
import {
  createRecoveryConflict,
  detectRecoveryItemConflicts,
  redactRecoverySecrets,
} from "@/lib/agent/recovery/recovery-conflicts";
import type {
  ProjectSourceMode,
  RecoveryConflictDTO,
  RecoveryItemStatus,
  RecoveryLiveFileState,
  RecoveryOperationType,
  RecoveryRunStatus,
} from "@/lib/agent/recovery/recovery-types";

export interface ExecutableRecoveryItem {
  id?: string;
  itemKey: string;
  operation: RecoveryOperationType;
  path: string;
  newPath: string | null;
  recoveryOrder: number;
  dependsOn: string[];
  originalExists: boolean;
  originalFingerprint: string | null;
  expectedCurrentFp: string | null;
  expectedRestoreFp: string | null;
  snapshotAvailable: boolean;
  snapshotTruncated: boolean;
  snapshotContent: string | null;
  status: RecoveryItemStatus;
  resolutionAction?: string | null;
  conflicts: RecoveryConflictDTO[];
  attemptCount: number;
}

export interface RecoveryMutationAdapter {
  source: ProjectSourceMode;
  inspectPath(relativePath: string): Promise<RecoveryLiveFileState>;
  removeFile(relativePath: string): Promise<{ action: string; restoredFp: string | null }>;
  writeFile(relativePath: string, content: string): Promise<{ action: string; restoredFp: string | null }>;
  renamePath(fromPath: string, toPath: string): Promise<{ action: string; restoredFp: string | null }>;
  removeEmptyDirectory(relativePath: string): Promise<{ action: string; restoredFp: string | null }>;
}

export interface ItemExecutionResult {
  itemKey: string;
  status: RecoveryItemStatus;
  currentFingerprint: string | null;
  actualRestoredFp: string | null;
  resultAction: string | null;
  conflicts: RecoveryConflictDTO[];
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
}

export interface ExecuteRecoverySequenceResult {
  finalStatus: RecoveryRunStatus;
  results: ItemExecutionResult[];
  recoveredCount: number;
  skippedCount: number;
  conflictCount: number;
  failedCount: number;
  uncertainCount: number;
  cancelled: boolean;
}

/**
 * Executes a recovery sequence safely with:
 * - Immediate fingerprint revalidation BEFORE every single mutation
 * - Reverse dependency blocking (if a prerequisite fails/conflicts, dependents wait)
 * - Skip-on-conflict with safe independent continuation (reporting partially_recovered)
 * - Idempotency (already recovered items are skipped without re-mutating)
 * - Cancellation checks between items
 * - Per-item result persistence callback
 */
export async function executeRecoverySequence(input: {
  items: ExecutableRecoveryItem[];
  adapter: RecoveryMutationAdapter;
  skipConflicted?: boolean;
  retryFailedOnly?: boolean;
  isCancelled?: () => boolean;
  onItemUpdate?: (result: ItemExecutionResult) => Promise<void> | void;
}): Promise<ExecuteRecoverySequenceResult> {
  const skipConflicted = input.skipConflicted !== false;
  const sorted = input.items
    .slice()
    .sort((a, b) => a.recoveryOrder - b.recoveryOrder || a.itemKey.localeCompare(b.itemKey));

  const statusByKey = new Map<string, RecoveryItemStatus>(
    sorted.map((i) => [i.itemKey, i.status])
  );
  const results: ItemExecutionResult[] = [];
  let cancelled = false;

  for (const item of sorted) {
    // Already recovered or explicitly skipped/kept — idempotent no-op
    if (item.status === "recovered") {
      results.push({
        itemKey: item.itemKey,
        status: "recovered",
        currentFingerprint: null,
        actualRestoredFp: item.expectedRestoreFp,
        resultAction: "Already recovered (idempotent skip).",
        conflicts: [],
        errorCode: null,
        errorMessage: null,
        attemptCount: item.attemptCount,
      });
      continue;
    }

    if (item.resolutionAction === "skip" || item.resolutionAction === "keep_current") {
      statusByKey.set(item.itemKey, "skipped");
      const res: ItemExecutionResult = {
        itemKey: item.itemKey,
        status: "skipped",
        currentFingerprint: null,
        actualRestoredFp: null,
        resultAction: `Skipped by explicit user decision (${item.resolutionAction}).`,
        conflicts: item.conflicts,
        errorCode: null,
        errorMessage: null,
        attemptCount: item.attemptCount,
      };
      results.push(res);
      await input.onItemUpdate?.(res);
      continue;
    }

    if (input.retryFailedOnly && item.status !== "failed" && item.status !== "uncertain") {
      results.push({
        itemKey: item.itemKey,
        status: item.status,
        currentFingerprint: null,
        actualRestoredFp: null,
        resultAction: null,
        conflicts: item.conflicts,
        errorCode: null,
        errorMessage: null,
        attemptCount: item.attemptCount,
      });
      continue;
    }

    if (input.isCancelled?.()) {
      cancelled = true;
      break;
    }

    // Dependency guard: in recovery order, forward dependents run BEFORE their dependencies.
    // Check if any item that depends on this item failed/conflicted/is uncertain in recovery.
    const blockedByKey = sorted.find(
      (other) =>
        other.dependsOn.includes(item.itemKey) &&
        (statusByKey.get(other.itemKey) === "conflict" ||
          statusByKey.get(other.itemKey) === "failed" ||
          statusByKey.get(other.itemKey) === "uncertain")
    );
    if (blockedByKey) {
      const depConflict = createRecoveryConflict({
        code: "RECOVERY_DEPENDENCY_BLOCKED",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        relatedItemKey: blockedByKey.itemKey,
        relatedPath: blockedByKey.path,
        message: `Skipped recovering "${item.path}" because dependent recovery "${blockedByKey.itemKey}" (${blockedByKey.path}) did not complete cleanly.`,
        safeNextAction: `Resolve "${blockedByKey.itemKey}" first before recovering "${item.itemKey}".`,
      });
      statusByKey.set(item.itemKey, "conflict");
      const res: ItemExecutionResult = {
        itemKey: item.itemKey,
        status: "conflict",
        currentFingerprint: null,
        actualRestoredFp: null,
        resultAction: null,
        conflicts: [depConflict],
        errorCode: "RECOVERY_DEPENDENCY_BLOCKED",
        errorMessage: depConflict.message,
        attemptCount: item.attemptCount,
      };
      results.push(res);
      await input.onItemUpdate?.(res);
      continue;
    }

    // Re-inspect live state IMMEDIATELY before mutation (never trust stale plan hashes!)
    const livePrimary = await input.adapter.inspectPath(item.path);
    const liveSecondary = item.newPath
      ? await input.adapter.inspectPath(item.newPath)
      : null;

    const detected = await detectRecoveryItemConflicts({
      item: {
        itemKey: item.itemKey,
        operation: item.operation,
        path: item.path,
        newPath: item.newPath,
        dependsOn: item.dependsOn,
        originalExists: item.originalExists,
        originalFingerprint: item.originalFingerprint,
        expectedCurrentFingerprint: item.expectedCurrentFp,
        snapshotAvailable: item.snapshotAvailable,
        snapshotTruncated: item.snapshotTruncated,
        snapshotContent: item.snapshotContent,
      },
      source: input.adapter.source,
      livePrimary,
      liveSecondary,
      bridgeAvailable: input.adapter.source === "LOCAL",
    });

    const blocking = detected.conflicts.filter((c) => c.severity === "blocking");
    const currentFp =
      (item.operation === "rename" || item.operation === "rename_directory") &&
      liveSecondary
        ? liveSecondary.fingerprint
        : livePrimary.fingerprint;

    if (blocking.length > 0) {
      statusByKey.set(item.itemKey, "conflict");
      const res: ItemExecutionResult = {
        itemKey: item.itemKey,
        status: "conflict",
        currentFingerprint: currentFp,
        actualRestoredFp: null,
        resultAction: null,
        conflicts: detected.conflicts,
        errorCode: blocking[0].code,
        errorMessage: redactRecoverySecrets(blocking[0].message),
        attemptCount: item.attemptCount,
      };
      results.push(res);
      await input.onItemUpdate?.(res);
      if (!skipConflicted) {
        break;
      }
      continue;
    }

    // Perform safe mutation
    const nextAttempt = item.attemptCount + 1;
    try {
      let mutation: { action: string; restoredFp: string | null };

      if (item.operation === "create") {
        if (!livePrimary.exists) {
          mutation = {
            action: `Created file "${item.path}" was already absent; verified clean state.`,
            restoredFp: null,
          };
        } else {
          mutation = await input.adapter.removeFile(item.path);
        }
      } else if (item.operation === "update") {
        if (item.snapshotContent === null || item.snapshotContent === undefined) {
          throw new Error("Authoritative snapshot content is missing.");
        }
        mutation = await input.adapter.writeFile(item.path, item.snapshotContent);
      } else if (item.operation === "delete") {
        if (item.snapshotContent === null || item.snapshotContent === undefined) {
          throw new Error("Deleted file snapshot content is missing.");
        }
        mutation = await input.adapter.writeFile(item.path, item.snapshotContent);
      } else if (item.operation === "rename" || item.operation === "rename_directory") {
        if (!item.newPath) {
          throw new Error("Rename destination path is missing.");
        }
        mutation = await input.adapter.renamePath(item.newPath, item.path);
      } else if (item.operation === "create_directory") {
        if (!livePrimary.exists) {
          mutation = {
            action: `Directory "${item.path}" was already absent.`,
            restoredFp: null,
          };
        } else {
          mutation = await input.adapter.removeEmptyDirectory(item.path);
        }
      } else {
        throw new Error(`Unsupported recovery operation "${item.operation}".`);
      }

      statusByKey.set(item.itemKey, "recovered");
      const res: ItemExecutionResult = {
        itemKey: item.itemKey,
        status: "recovered",
        currentFingerprint: currentFp,
        actualRestoredFp: mutation.restoredFp,
        resultAction: mutation.action,
        conflicts: detected.conflicts.filter((c) => c.severity === "warning"),
        errorCode: null,
        errorMessage: null,
        attemptCount: nextAttempt,
      };
      results.push(res);
      await input.onItemUpdate?.(res);
    } catch (err) {
      const msg = redactRecoverySecrets(
        err instanceof Error ? err.message : "Recovery mutation failed."
      );
      statusByKey.set(item.itemKey, "failed");
      const res: ItemExecutionResult = {
        itemKey: item.itemKey,
        status: "failed",
        currentFingerprint: currentFp,
        actualRestoredFp: null,
        resultAction: null,
        conflicts: detected.conflicts,
        errorCode: "RECOVERY_MUTATION_FAILED",
        errorMessage: msg,
        attemptCount: nextAttempt,
      };
      results.push(res);
      await input.onItemUpdate?.(res);
    }
  }

  const finalStatus = computeAggregateRecoveryStatus(
    Array.from(statusByKey.values()).map((status) => ({ status })),
    cancelled
  );

  return {
    finalStatus,
    results,
    recoveredCount: results.filter((r) => r.status === "recovered").length,
    skippedCount: results.filter((r) => r.status === "skipped").length,
    conflictCount: results.filter((r) => r.status === "conflict").length,
    failedCount: results.filter((r) => r.status === "failed").length,
    uncertainCount: results.filter((r) => r.status === "uncertain").length,
    cancelled,
  };
}

/**
 * Reconciles an interrupted recovery item against actual live file state.
 * Never blindly retries; classifies into `recovered` (already in restored state),
 * `ready` (still safely in post-change state), or `uncertain` (needs user review).
 */
export async function reconcileInterruptedItem(input: {
  item: ExecutableRecoveryItem;
  adapter: RecoveryMutationAdapter;
}): Promise<{
  classification: "completed" | "not_started" | "uncertain";
  nextStatus: RecoveryItemStatus;
  currentFingerprint: string | null;
  note: string;
}> {
  const { item, adapter } = input;
  const livePrimary = await adapter.inspectPath(item.path);
  const liveSecondary = item.newPath
    ? await adapter.inspectPath(item.newPath)
    : null;

  if (item.operation === "create" || item.operation === "create_directory") {
    if (!livePrimary.exists) {
      return {
        classification: "completed",
        nextStatus: "recovered",
        currentFingerprint: null,
        note: `"${item.path}" is absent; creation rollback appears completed.`,
      };
    }
    if (
      item.expectedCurrentFp &&
      livePrimary.fingerprint === item.expectedCurrentFp
    ) {
      return {
        classification: "not_started",
        nextStatus: "ready",
        currentFingerprint: livePrimary.fingerprint,
        note: `"${item.path}" still matches post-change fingerprint; safe to retry.`,
      };
    }
    return {
      classification: "uncertain",
      nextStatus: "uncertain",
      currentFingerprint: livePrimary.fingerprint,
      note: `"${item.path}" exists with an unexpected fingerprint; manual review required.`,
    };
  }

  if (item.operation === "update") {
    if (
      item.expectedRestoreFp &&
      livePrimary.fingerprint === item.expectedRestoreFp
    ) {
      return {
        classification: "completed",
        nextStatus: "recovered",
        currentFingerprint: livePrimary.fingerprint,
        note: `"${item.path}" already matches expected pre-change snapshot fingerprint.`,
      };
    }
    if (
      item.expectedCurrentFp &&
      livePrimary.fingerprint === item.expectedCurrentFp
    ) {
      return {
        classification: "not_started",
        nextStatus: "ready",
        currentFingerprint: livePrimary.fingerprint,
        note: `"${item.path}" still matches post-change fingerprint; safe to retry.`,
      };
    }
    return {
      classification: "uncertain",
      nextStatus: "uncertain",
      currentFingerprint: livePrimary.fingerprint,
      note: `"${item.path}" matches neither pre-change nor post-change fingerprint; manual inspection required.`,
    };
  }

  if (item.operation === "delete") {
    if (
      livePrimary.exists &&
      item.expectedRestoreFp &&
      livePrimary.fingerprint === item.expectedRestoreFp
    ) {
      return {
        classification: "completed",
        nextStatus: "recovered",
        currentFingerprint: livePrimary.fingerprint,
        note: `Deleted file "${item.path}" is already restored with matching snapshot hash.`,
      };
    }
    if (!livePrimary.exists) {
      return {
        classification: "not_started",
        nextStatus: "ready",
        currentFingerprint: null,
        note: `"${item.path}" is still absent; safe to retry restore.`,
      };
    }
    return {
      classification: "uncertain",
      nextStatus: "uncertain",
      currentFingerprint: livePrimary.fingerprint,
      note: `"${item.path}" exists with a different fingerprint than the snapshot.`,
    };
  }

  // rename / rename_directory
  if (
    livePrimary.exists &&
    (!liveSecondary || !liveSecondary.exists) &&
    (item.operation === "rename_directory" ||
      !item.expectedRestoreFp ||
      livePrimary.fingerprint === item.expectedRestoreFp)
  ) {
    return {
      classification: "completed",
      nextStatus: "recovered",
      currentFingerprint: livePrimary.fingerprint,
      note: `"${item.path}" is back at its original path.`,
    };
  }
  if (
    !livePrimary.exists &&
    liveSecondary?.exists &&
    (item.operation === "rename_directory" ||
      !item.expectedCurrentFp ||
      liveSecondary.fingerprint === item.expectedCurrentFp)
  ) {
    return {
      classification: "not_started",
      nextStatus: "ready",
      currentFingerprint: liveSecondary.fingerprint,
      note: `"${item.newPath}" is still at destination path; safe to retry rename reversal.`,
    };
  }

  return {
    classification: "uncertain",
    nextStatus: "uncertain",
    currentFingerprint: liveSecondary?.fingerprint ?? livePrimary.fingerprint,
    note: `Rename state for "${item.path}" <-> "${item.newPath}" is ambiguous; manual review required.`,
  };
}

/**
 * Creates a safe isolated filesystem RecoveryMutationAdapter rooted at `rootDir`.
 * Enforces path traversal protection and symlink escape detection.
 * Used for real filesystem integration testing and isolated workspace execution.
 */
export function createLocalFsRecoveryAdapter(
  rootDir: string,
  source: ProjectSourceMode = "CREATED"
): RecoveryMutationAdapter {
  const realRoot = fs.realpathSync(rootDir);

  function resolveSafePath(relativePath: string): {
    absPath: string;
    isSymlink: boolean;
    symlinkEscapesRoot: boolean;
  } {
    const check = validateRelativeProjectPath(relativePath);
    if (!check.valid || !check.normalizedPath) {
      throw new Error(check.error ?? `Invalid relative path "${relativePath}".`);
    }
    const candidate = path.resolve(realRoot, check.normalizedPath);
    const rootWithSep = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
    if (candidate !== realRoot && !candidate.startsWith(rootWithSep)) {
      throw new Error(`Path "${relativePath}" escapes workspace root.`);
    }

    let isSymlink = false;
    let symlinkEscapesRoot = false;
    try {
      const lstat = fs.lstatSync(candidate);
      if (lstat.isSymbolicLink()) {
        isSymlink = true;
        try {
          const targetReal = fs.realpathSync(candidate);
          if (targetReal !== realRoot && !targetReal.startsWith(rootWithSep)) {
            symlinkEscapesRoot = true;
          }
        } catch {
          // Broken symlink — inspect raw target
          const rawTarget = fs.readlinkSync(candidate);
          const resolvedTarget = path.resolve(path.dirname(candidate), rawTarget);
          if (resolvedTarget !== realRoot && !resolvedTarget.startsWith(rootWithSep)) {
            symlinkEscapesRoot = true;
          }
        }
      }
    } catch {
      // File doesn't exist yet
    }

    return { absPath: candidate, isSymlink, symlinkEscapesRoot };
  }

  return {
    source,
    async inspectPath(relativePath: string): Promise<RecoveryLiveFileState> {
      const check = validateRelativeProjectPath(relativePath);
      if (!check.valid) {
        return { exists: false, fingerprint: null };
      }
      const { absPath, isSymlink, symlinkEscapesRoot } = resolveSafePath(relativePath);
      const parentDir = path.dirname(absPath);
      const parentExists = fs.existsSync(parentDir);

      if (isSymlink && symlinkEscapesRoot) {
        return {
          exists: true,
          kind: "file",
          fingerprint: null,
          parentExists,
          isSymlink: true,
          symlinkEscapesRoot: true,
        };
      }

      if (!fs.existsSync(absPath)) {
        return { exists: false, fingerprint: null, parentExists, isSymlink, symlinkEscapesRoot };
      }

      const stat = fs.statSync(absPath);
      if (stat.isDirectory()) {
        const children = fs.readdirSync(absPath);
        return {
          exists: true,
          kind: "dir",
          fingerprint: null,
          parentExists,
          isEmptyDir: children.length === 0,
          isSymlink,
          symlinkEscapesRoot,
        };
      }

      const content = fs.readFileSync(absPath, "utf8");
      const fingerprint = await computeContentFingerprint(content);
      return {
        exists: true,
        kind: "file",
        fingerprint,
        size: stat.size,
        parentExists,
        isSymlink,
        symlinkEscapesRoot,
      };
    },

    async removeFile(relativePath: string) {
      const { absPath, symlinkEscapesRoot } = resolveSafePath(relativePath);
      if (symlinkEscapesRoot) {
        throw new Error(`Refusing to remove symlink escaping workspace root: "${relativePath}".`);
      }
      fs.unlinkSync(absPath);
      return {
        action: `Removed created file "${relativePath}".`,
        restoredFp: null,
      };
    },

    async writeFile(relativePath: string, content: string) {
      const { absPath, symlinkEscapesRoot } = resolveSafePath(relativePath);
      if (symlinkEscapesRoot) {
        throw new Error(`Refusing to write symlink escaping workspace root: "${relativePath}".`);
      }
      const dir = path.dirname(absPath);
      if (!fs.existsSync(dir)) {
        throw new Error(`Parent directory for "${relativePath}" does not exist.`);
      }
      // Atomic same-directory temp write + rename
      const tmpPath = path.join(dir, `.patch-recovery-${crypto.randomBytes(6).toString("hex")}.tmp`);
      fs.writeFileSync(tmpPath, content, "utf8");
      fs.renameSync(tmpPath, absPath);
      const restoredFp = await computeContentFingerprint(content);
      return {
        action: `Restored "${relativePath}" from authoritative snapshot.`,
        restoredFp,
      };
    },

    async renamePath(fromPath: string, toPath: string) {
      const from = resolveSafePath(fromPath);
      const to = resolveSafePath(toPath);
      if (from.symlinkEscapesRoot || to.symlinkEscapesRoot) {
        throw new Error("Refusing to rename symlink escaping workspace root.");
      }
      const targetParent = path.dirname(to.absPath);
      if (!fs.existsSync(targetParent)) {
        throw new Error(`Parent directory for "${toPath}" does not exist.`);
      }
      fs.renameSync(from.absPath, to.absPath);
      let restoredFp: string | null = null;
      if (fs.existsSync(to.absPath) && fs.statSync(to.absPath).isFile()) {
        restoredFp = await computeContentFingerprint(fs.readFileSync(to.absPath, "utf8"));
      }
      return {
        action: `Renamed "${fromPath}" back to "${toPath}".`,
        restoredFp,
      };
    },

    async removeEmptyDirectory(relativePath: string) {
      const { absPath, symlinkEscapesRoot } = resolveSafePath(relativePath);
      if (symlinkEscapesRoot) {
        throw new Error(`Refusing to remove symlink escaping workspace root: "${relativePath}".`);
      }
      fs.rmdirSync(absPath);
      return {
        action: `Removed empty directory "${relativePath}".`,
        restoredFp: null,
      };
    },
  };
}
