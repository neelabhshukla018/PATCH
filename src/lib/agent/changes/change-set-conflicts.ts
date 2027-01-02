import crypto from "node:crypto";
import { checkFileOperationSecurity } from "@/lib/agent/tools/security/file-security";
import type {
  ChangeSetConflict,
  ChangeSetItemInput,
  LiveFileState,
} from "@/lib/agent/changes/change-set-types";

export interface ValidatedChangeSetItem {
  itemKey: string;
  operation: ChangeSetItemInput["operation"];
  path: string;
  newPath: string | null;
  dependsOn: string[];
  originalExists: boolean;
  originalHash: string | null;
  expectedHash: string | null;
}

export interface ConflictDetectionResult {
  conflicts: ChangeSetConflict[];
  blockingCount: number;
  warningCount: number;
  conflictsByItemKey: Record<string, ChangeSetConflict[]>;
  orderedItemKeys: string[];
  hasCycle: boolean;
}

function makeConflictId(
  type: ChangeSetConflict["type"],
  itemKey: string,
  path: string
): string {
  const digest = crypto
    .createHash("sha256")
    .update(`${type}:${itemKey}:${path}`)
    .digest("hex")
    .slice(0, 10);
  return `cnf_${digest}`;
}

function pushConflict(
  list: ChangeSetConflict[],
  byItem: Record<string, ChangeSetConflict[]>,
  conflict: Omit<ChangeSetConflict, "id">
): void {
  const full: ChangeSetConflict = {
    id: makeConflictId(conflict.type, conflict.itemKey, conflict.path),
    ...conflict,
  };
  list.push(full);
  if (!byItem[conflict.itemKey]) byItem[conflict.itemKey] = [];
  byItem[conflict.itemKey].push(full);
}

/**
 * Resolves topological execution order across Change Set items while safely
 * detecting missing dependencies and circular dependency cycles.
 */
export function resolveChangeSetOrder(
  items: Array<{ itemKey: string; dependsOn: string[] }>
): {
  orderedItemKeys: string[];
  missingDependencies: Array<{ itemKey: string; missingDep: string }>;
  cycleKeys: string[];
} {
  const knownKeys = new Set(items.map((i) => i.itemKey));
  const missingDependencies: Array<{ itemKey: string; missingDep: string }> = [];
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const item of items) {
    inDegree.set(item.itemKey, 0);
    adjacency.set(item.itemKey, []);
  }

  for (const item of items) {
    const uniqueDeps = Array.from(new Set(item.dependsOn));
    for (const dep of uniqueDeps) {
      if (dep === item.itemKey) {
        missingDependencies.push({ itemKey: item.itemKey, missingDep: dep });
        continue;
      }
      if (!knownKeys.has(dep)) {
        missingDependencies.push({ itemKey: item.itemKey, missingDep: dep });
        continue;
      }
      adjacency.get(dep)!.push(item.itemKey);
      inDegree.set(item.itemKey, (inDegree.get(item.itemKey) ?? 0) + 1);
    }
  }

  const queue: string[] = [];
  for (const item of items) {
    if ((inDegree.get(item.itemKey) ?? 0) === 0) {
      queue.push(item.itemKey);
    }
  }

  const orderedItemKeys: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    orderedItemKeys.push(current);
    for (const next of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) queue.push(next);
    }
  }

  const cycleKeys = items
    .map((i) => i.itemKey)
    .filter((k) => !orderedItemKeys.includes(k));

  return { orderedItemKeys, missingDependencies, cycleKeys };
}

/**
 * Pure conflict detection engine for Stage 10.3 Change Sets.
 * Detects:
 * - Path traversal / sensitive file blocks
 * - Duplicate operations on the same source path
 * - Destination collisions (with existing files or other operations)
 * - Missing source files for modify/delete/rename
 * - Already existing target for create
 * - Concurrent modification (live SHA-256 hash differs from snapshot hash)
 * - Stale explicit expectedHash mismatch
 * - Missing/self/circular item dependencies
 * - Unupdated importer warnings from Stage 10.1 impact graph (optional)
 */
export function detectChangeSetConflicts(input: {
  items: ValidatedChangeSetItem[];
  liveFiles?: Record<string, LiveFileState>;
  existingPaths?: Set<string>;
  importersByPath?: Record<string, string[]>;
}): ConflictDetectionResult {
  const conflicts: ChangeSetConflict[] = [];
  const conflictsByItemKey: Record<string, ChangeSetConflict[]> = {};
  const liveFiles = input.liveFiles ?? {};
  const existingPaths = input.existingPaths;

  // 1. Track source and destination paths across the Change Set
  const sourcePathOwners = new Map<string, string[]>();
  const destinationOwners = new Map<string, string[]>();
  const allTouchedPaths = new Set<string>();

  for (const item of input.items) {
    allTouchedPaths.add(item.path);
    if (item.newPath) allTouchedPaths.add(item.newPath);

    // Security & path validation
    const srcCheck = checkFileOperationSecurity(item.path, {
      entryType: "file",
      checkBinaryExtension: item.operation === "create" || item.operation === "modify",
    });
    if (!srcCheck.allowed) {
      pushConflict(conflicts, conflictsByItemKey, {
        type:
          srcCheck.code === "SENSITIVE_FILE_BLOCKED"
            ? "security_blocked"
            : "path_conflict",
        severity: "blocking",
        itemKey: item.itemKey,
        path: item.path,
        message: srcCheck.reason ?? `Path "${item.path}" is not allowed.`,
        resolutionHint: "Remove or replace the blocked path.",
      });
    }

    if (item.operation === "rename") {
      if (!item.newPath) {
        pushConflict(conflicts, conflictsByItemKey, {
          type: "path_conflict",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.path,
          message: `Rename operation "${item.itemKey}" is missing a destination path.`,
          resolutionHint: "Specify a valid newPath for the rename operation.",
        });
      } else {
        const dstCheck = checkFileOperationSecurity(item.newPath, {
          entryType: "file",
        });
        if (!dstCheck.allowed) {
          pushConflict(conflicts, conflictsByItemKey, {
            type:
              dstCheck.code === "SENSITIVE_FILE_BLOCKED"
                ? "security_blocked"
                : "path_conflict",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.newPath,
            relatedPath: item.path,
            message:
              dstCheck.reason ?? `Destination path "${item.newPath}" is not allowed.`,
            resolutionHint: "Choose a valid non-sensitive destination path.",
          });
        }
        if (item.newPath === item.path) {
          pushConflict(conflicts, conflictsByItemKey, {
            type: "path_conflict",
            severity: "warning",
            itemKey: item.itemKey,
            path: item.path,
            relatedPath: item.newPath,
            message: `Rename source and destination are identical ("${item.path}").`,
            resolutionHint: "Change newPath or remove this no-op rename.",
          });
        }
      }
    }

    const srcList = sourcePathOwners.get(item.path) ?? [];
    srcList.push(item.itemKey);
    sourcePathOwners.set(item.path, srcList);

    const destPath =
      item.operation === "create"
        ? item.path
        : item.operation === "rename" && item.newPath
          ? item.newPath
          : null;
    if (destPath) {
      const dstList = destinationOwners.get(destPath) ?? [];
      dstList.push(item.itemKey);
      destinationOwners.set(destPath, dstList);
    }
  }

  // 2. Duplicate operations on the same source path
  for (const [filePath, keys] of sourcePathOwners.entries()) {
    if (keys.length > 1) {
      for (const key of keys) {
        const others = keys.filter((k) => k !== key);
        pushConflict(conflicts, conflictsByItemKey, {
          type: "duplicate_operation",
          severity: "blocking",
          itemKey: key,
          path: filePath,
          relatedItemKey: others[0],
          message: `Multiple operations target "${filePath}" (${keys.join(", ")}).`,
          resolutionHint: "Consolidate or remove duplicate operations for this file.",
        });
      }
    }
  }

  // 3. Destination collisions between operations in this Change Set
  for (const [destPath, keys] of destinationOwners.entries()) {
    if (keys.length > 1) {
      for (const key of keys) {
        const others = keys.filter((k) => k !== key);
        pushConflict(conflicts, conflictsByItemKey, {
          type: "destination_collision",
          severity: "blocking",
          itemKey: key,
          path: destPath,
          relatedItemKey: others[0],
          message: `Destination path "${destPath}" is written by multiple operations (${keys.join(", ")}).`,
          resolutionHint: "Rename one of the destination paths to avoid overwriting.",
        });
      }
    }
  }

  // 4. Per-item live-state checks (existence, hashes, collisions)
  const deletedOrRenamedAway = new Set(
    input.items
      .filter((i) => i.operation === "delete" || (i.operation === "rename" && i.newPath && i.newPath !== i.path))
      .map((i) => i.path)
  );

  for (const item of input.items) {
    const live = liveFiles[item.path];

    if (item.operation === "create") {
      const existsNow = live ? live.exists : Boolean(existingPaths?.has(item.path));
      if (existsNow && !deletedOrRenamedAway.has(item.path)) {
        pushConflict(conflicts, conflictsByItemKey, {
          type: "already_exists",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.path,
          actualHash: live?.hash ?? null,
          message: `Cannot create "${item.path}" because a file already exists at that path.`,
          resolutionHint: "Switch operation to modify or choose a different file path.",
        });
      }
      continue;
    }

    // modify / delete / rename require source existence when live state is known
    if (live) {
      if (!live.exists) {
        pushConflict(conflicts, conflictsByItemKey, {
          type: "missing_source",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.path,
          expectedHash: item.originalHash,
          actualHash: null,
          message: `Target file "${item.path}" no longer exists.`,
          resolutionHint: "Refresh the Change Set or remove this operation.",
        });
      } else {
        // Explicit expectedHash mismatch (stale version supplied by caller)
        if (item.expectedHash && live.hash !== item.expectedHash) {
          pushConflict(conflicts, conflictsByItemKey, {
            type: "stale_version",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedHash: item.expectedHash,
            actualHash: live.hash,
            message: `File "${item.path}" does not match the expected version hash.`,
            resolutionHint: "Re-read the latest file content and re-validate before applying.",
          });
        }
        // Snapshot hash drift (concurrent modification after Change Set creation)
        else if (item.originalHash && live.hash !== item.originalHash) {
          pushConflict(conflicts, conflictsByItemKey, {
            type: "concurrent_modification",
            severity: "blocking",
            itemKey: item.itemKey,
            path: item.path,
            expectedHash: item.originalHash,
            actualHash: live.hash,
            message: `File "${item.path}" was modified after this Change Set snapshot was captured.`,
            resolutionHint: "Re-validate and review the updated file before applying.",
          });
        }
      }
    }

    // Rename destination collision against existing workspace file
    if (item.operation === "rename" && item.newPath && item.newPath !== item.path) {
      const dstLive = liveFiles[item.newPath];
      const dstExists = dstLive
        ? dstLive.exists
        : Boolean(existingPaths?.has(item.newPath));
      if (dstExists && !deletedOrRenamedAway.has(item.newPath)) {
        pushConflict(conflicts, conflictsByItemKey, {
          type: "destination_collision",
          severity: "blocking",
          itemKey: item.itemKey,
          path: item.newPath,
          relatedPath: item.path,
          actualHash: dstLive?.hash ?? null,
          message: `Cannot rename "${item.path}" to "${item.newPath}" because the destination already exists.`,
          resolutionHint: "Choose an unused destination path or remove the existing file first.",
        });
      }
    }

    // Stage 10.1 impact-graph warning when deleting/renaming a file imported by untouched files
    if (
      (item.operation === "delete" || item.operation === "rename") &&
      input.importersByPath
    ) {
      const importers = (input.importersByPath[item.path] ?? []).filter(
        (imp) => !allTouchedPaths.has(imp)
      );
      if (importers.length > 0) {
        pushConflict(conflicts, conflictsByItemKey, {
          type: "dependency_conflict",
          severity: "warning",
          itemKey: item.itemKey,
          path: item.path,
          relatedPath: importers[0],
          message: `${importers.length} untouched file(s) import "${item.path}" (e.g. ${importers.slice(0, 3).join(", ")}).`,
          resolutionHint: "Add import updates for dependent files or verify breakage after applying.",
        });
      }
    }
  }

  // 5. Item dependency graph validation (missing deps & cycles)
  const { orderedItemKeys, missingDependencies, cycleKeys } =
    resolveChangeSetOrder(
      input.items.map((i) => ({ itemKey: i.itemKey, dependsOn: i.dependsOn }))
    );

  for (const miss of missingDependencies) {
    const item = input.items.find((i) => i.itemKey === miss.itemKey);
    pushConflict(conflicts, conflictsByItemKey, {
      type: "dependency_conflict",
      severity: "blocking",
      itemKey: miss.itemKey,
      path: item?.path ?? miss.itemKey,
      relatedItemKey: miss.missingDep,
      message:
        miss.missingDep === miss.itemKey
          ? `Operation "${miss.itemKey}" cannot depend on itself.`
          : `Operation "${miss.itemKey}" depends on unknown operation "${miss.missingDep}".`,
      resolutionHint: "Remove or correct the invalid dependency reference.",
    });
  }

  if (cycleKeys.length > 0) {
    for (const key of cycleKeys) {
      const item = input.items.find((i) => i.itemKey === key);
      pushConflict(conflicts, conflictsByItemKey, {
        type: "dependency_conflict",
        severity: "blocking",
        itemKey: key,
        path: item?.path ?? key,
        message: `Circular dependency detected involving "${key}" (${cycleKeys.join(" -> ")}).`,
        resolutionHint: "Break the circular dependency between Change Set operations.",
      });
    }
  }

  const blockingCount = conflicts.filter((c) => c.severity === "blocking").length;
  const warningCount = conflicts.length - blockingCount;

  return {
    conflicts,
    blockingCount,
    warningCount,
    conflictsByItemKey,
    orderedItemKeys:
      orderedItemKeys.length === input.items.length
        ? orderedItemKeys
        : input.items.map((i) => i.itemKey),
    hasCycle: cycleKeys.length > 0,
  };
}
