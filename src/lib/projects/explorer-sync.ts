import type { FileTreeNode } from "@/lib/project-types";
import {
  isSensitivePath,
  normalizeRelativePath,
} from "@/lib/projects/security";

export interface AuthoritativeProjectFileRow {
  path: string;
  size: number;
  updatedAt?: Date | string | null;
}

export interface TreeDiffSummary {
  added: string[];
  deleted: string[];
  modified: string[];
  totalChanges: number;
}

export interface ExplorerFileSnapshot {
  path: string;
  content: string;
  size: number;
  isBinary: boolean;
  truncated: boolean;
}

export type RefreshConflictKind = "modified" | "deleted";

export interface EditorRefreshConflict {
  path: string;
  kind: RefreshConflictKind;
  detectedAt: string;
  latestFile?: ExplorerFileSnapshot;
  latestFingerprint?: string | null;
}

export interface OpenTabRefreshEvaluation {
  updatedCache: Record<string, ExplorerFileSnapshot>;
  updatedFingerprints: Record<string, string | null>;
  conflicts: Record<string, EditorRefreshConflict>;
  deletedCleanTabs: string[];
  changedCleanTabs: string[];
}

function getParentDirPaths(filePath: string): string[] {
  const parts = filePath.split("/");
  const parents: string[] = [];
  for (let i = 1; i < parts.length; i++) {
    parents.push(parts.slice(0, i).join("/"));
  }
  return parents;
}

export function sortExplorerTree(nodes: FileTreeNode[]): FileTreeNode[] {
  return [...nodes].sort((a, b) => {
    const aDepth = a.path.split("/").length;
    const bDepth = b.path.split("/").length;
    if (aDepth === bDepth && a.type !== b.type) {
      return a.type === "dir" ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
}

/**
 * Normalizes, filters sensitive paths, ensures parent directories exist,
 * deduplicates by path, and sorts FileTreeNode entries deterministically.
 */
export function normalizeExplorerTree(
  nodes: FileTreeNode[],
  options?: { maxEntries?: number }
): { fileTree: FileTreeNode[]; truncated: boolean } {
  const byPath = new Map<string, FileTreeNode>();

  for (const raw of nodes) {
    if (!raw || (raw.type !== "file" && raw.type !== "dir")) continue;
    const cleanPath = normalizeRelativePath(raw.path);
    if (!cleanPath || isSensitivePath(cleanPath)) continue;

    for (const parentPath of getParentDirPaths(cleanPath)) {
      if (!byPath.has(parentPath)) {
        byPath.set(parentPath, {
          path: parentPath,
          name: parentPath.split("/").pop() || parentPath,
          type: "dir",
        });
      }
    }

    const cleanName = cleanPath.split("/").pop() || cleanPath;
    const existing = byPath.get(cleanPath);
    if (existing && existing.type === "dir" && raw.type === "dir") {
      continue;
    }

    byPath.set(cleanPath, {
      path: cleanPath,
      name: cleanName,
      type: raw.type,
      ...(raw.type === "file" &&
      raw.size !== undefined &&
      Number.isFinite(raw.size) &&
      raw.size >= 0
        ? { size: Math.floor(raw.size) }
        : {}),
    });
  }

  const sorted = sortExplorerTree(Array.from(byPath.values()));
  const limit = options?.maxEntries;
  if (limit !== undefined && sorted.length > limit) {
    return {
      fileTree: sorted.slice(0, limit),
      truncated: true,
    };
  }
  return {
    fileTree: sorted,
    truncated: false,
  };
}

/**
 * Reconciles a Created project's cached Project.fileTree with authoritative
 * ProjectFile rows stored in PostgreSQL/Neon.
 *
 * - Every non-sensitive ProjectFile row is guaranteed to appear with its latest size.
 * - Parent directories for every file are ensured automatically.
 * - Explicitly created empty directories present in Project.fileTree are preserved.
 * - File nodes missing from ProjectFile are removed (reflecting DB deletions/renames)
 *   so the explorer never retains stale entries.
 */
export function reconcileCreatedProjectTree(
  projectTree: FileTreeNode[],
  dbFiles: AuthoritativeProjectFileRow[],
  options?: { maxEntries?: number }
): { fileTree: FileTreeNode[]; truncated: boolean } {
  const reconciled: FileTreeNode[] = [];

  // Preserve directory nodes (including empty directories).
  // Remove stale parent dirs later only if we want, OR keep dirs created in projectTree.
  for (const node of projectTree) {
    if (node.type !== "dir") continue;
    const cleanPath = normalizeRelativePath(node.path);
    if (!cleanPath || isSensitivePath(cleanPath)) continue;
    reconciled.push({
      path: cleanPath,
      name: cleanPath.split("/").pop() || cleanPath,
      type: "dir",
    });
  }

  // Add every authoritative file row from project_files.
  for (const row of dbFiles) {
    const cleanPath = normalizeRelativePath(row.path);
    if (!cleanPath || isSensitivePath(cleanPath)) continue;
    reconciled.push({
      path: cleanPath,
      name: cleanPath.split("/").pop() || cleanPath,
      type: "file",
      ...(Number.isFinite(row.size) && row.size >= 0
        ? { size: Math.floor(row.size) }
        : {}),
    });
  }

  return normalizeExplorerTree(reconciled, options);
}

export function computeTreeStats(nodes: FileTreeNode[]): {
  totalFiles: number;
  totalDirs: number;
  rootEntries: number;
} {
  let totalFiles = 0;
  let totalDirs = 0;
  let rootEntries = 0;
  for (const node of nodes) {
    if (node.type === "dir") totalDirs += 1;
    else totalFiles += 1;
    if (!node.path.includes("/")) rootEntries += 1;
  }
  return { totalFiles, totalDirs, rootEntries };
}

/**
 * Computes added, deleted, and size-modified paths between two tree snapshots.
 */
export function diffFileTrees(
  previousTree: FileTreeNode[],
  nextTree: FileTreeNode[]
): TreeDiffSummary {
  const prevMap = new Map<string, FileTreeNode>();
  for (const node of previousTree) {
    prevMap.set(node.path, node);
  }
  const nextMap = new Map<string, FileTreeNode>();
  for (const node of nextTree) {
    nextMap.set(node.path, node);
  }

  const added: string[] = [];
  const deleted: string[] = [];
  const modified: string[] = [];

  for (const [path, nextNode] of nextMap) {
    const prevNode = prevMap.get(path);
    if (!prevNode) {
      added.push(path);
    } else if (
      prevNode.type === "file" &&
      nextNode.type === "file" &&
      prevNode.size !== undefined &&
      nextNode.size !== undefined &&
      prevNode.size !== nextNode.size
    ) {
      modified.push(path);
    }
  }

  for (const path of prevMap.keys()) {
    if (!nextMap.has(path)) {
      deleted.push(path);
    }
  }

  added.sort();
  deleted.sort();
  modified.sort();

  return {
    added,
    deleted,
    modified,
    totalChanges: added.length + deleted.length + modified.length,
  };
}

/**
 * Preserves expanded directory paths that still exist in the refreshed tree.
 */
export function pruneExpandedDirs(
  expandedDirs: Set<string>,
  nextTree: FileTreeNode[]
): Set<string> {
  const validDirs = new Set<string>();
  for (const node of nextTree) {
    if (node.type === "dir") validDirs.add(node.path);
  }
  const next = new Set<string>();
  for (const dir of expandedDirs) {
    if (validDirs.has(dir)) next.add(dir);
  }
  return next;
}

/**
 * Pure staleness guard: ensures an in-flight refresh only commits if
 * no newer refresh was started AND no file mutation occurred after it began.
 */
export function shouldApplyRefreshResponse(params: {
  requestId: number;
  latestRequestId: number;
  startedAtMutationSeq: number;
  currentMutationSeq: number;
}): boolean {
  return (
    params.requestId === params.latestRequestId &&
    params.startedAtMutationSeq === params.currentMutationSeq
  );
}

/**
 * Pure evaluator for reconciling open editor tabs against freshly fetched
 * authoritative file snapshots without EVER silently discarding unsaved drafts.
 */
export function evaluateOpenTabRefresh(params: {
  openTabs: string[];
  fileCache: Record<string, ExplorerFileSnapshot>;
  drafts: Record<string, string>;
  fileFingerprints: Record<string, string | null>;
  refreshedFiles: Record<
    string,
    { status: "ok"; file: ExplorerFileSnapshot; fingerprint: string | null } | { status: "deleted" }
  >;
  nowIso?: string;
}): OpenTabRefreshEvaluation {
  const now = params.nowIso ?? new Date().toISOString();
  const updatedCache: Record<string, ExplorerFileSnapshot> = {
    ...params.fileCache,
  };
  const updatedFingerprints: Record<string, string | null> = {
    ...params.fileFingerprints,
  };
  const conflicts: Record<string, EditorRefreshConflict> = {};
  const deletedCleanTabs: string[] = [];
  const changedCleanTabs: string[] = [];

  for (const tabPath of params.openTabs) {
    const refreshResult = params.refreshedFiles[tabPath];
    if (!refreshResult) continue;

    const cached = params.fileCache[tabPath];
    const draft = params.drafts[tabPath];
    const isDirty = cached !== undefined && draft !== undefined && draft !== cached.content;

    if (refreshResult.status === "deleted") {
      if (isDirty) {
        conflicts[tabPath] = {
          path: tabPath,
          kind: "deleted",
          detectedAt: now,
        };
      } else {
        deletedCleanTabs.push(tabPath);
      }
      continue;
    }

    const latest = refreshResult.file;
    const latestFp = refreshResult.fingerprint;
    const contentChanged =
      !cached ||
      cached.isBinary !== latest.isBinary ||
      cached.truncated !== latest.truncated ||
      cached.content !== latest.content;

    if (!isDirty) {
      if (contentChanged) {
        changedCleanTabs.push(tabPath);
      }
      updatedCache[tabPath] = latest;
      if (latestFp !== undefined) {
        updatedFingerprints[tabPath] = latestFp;
      }
      continue;
    }

    // Dirty tab: never overwrite drafts or baseline silently!
    if (contentChanged) {
      conflicts[tabPath] = {
        path: tabPath,
        kind: "modified",
        detectedAt: now,
        latestFile: latest,
        latestFingerprint: latestFp,
      };
    }
  }

  return {
    updatedCache,
    updatedFingerprints,
    conflicts,
    deletedCleanTabs,
    changedCleanTabs,
  };
}

export type AgentFileMutationTool =
  | "create_file"
  | "edit_file"
  | "rename_file"
  | "delete_file"
  | "create_directory";

export interface AgentFileMutationEvent {
  toolName: AgentFileMutationTool;
  success: boolean;
  path?: string;
  oldPath?: string;
  newPath?: string;
  entryType?: "file" | "dir";
  size?: number;
  eventSeq?: number;
  toolCallId?: string;
}

export interface AgentFileMutationResult {
  applied: boolean;
  fileTree: FileTreeNode[];
  expandedDirsToAdd: string[];
  modifiedPaths: string[];
  removedPaths: string[];
  renamed?: { from: string; to: string };
}

/**
 * Applies a single confirmed (success === true) agent file mutation event
 * directly to the Explorer FileTreeNode array.
 *
 * Guarantees:
 * - Never mutates GitHub (read-only) project trees.
 * - Never applies failed operations (success === false).
 * - Filters sensitive paths via isSensitivePath / normalizeRelativePath.
 * - Creates missing parent directory entries automatically for nested files.
 * - Deduplicates entries deterministically via normalizeExplorerTree.
 * - Removes stale entries (and descendants for directories) on delete/rename.
 */
export function applyAgentFileMutationToTree(
  previousTree: FileTreeNode[],
  mutation: AgentFileMutationEvent,
  options?: { projectSource?: "CREATED" | "LOCAL" | "GITHUB"; maxEntries?: number }
): AgentFileMutationResult {
  const noop: AgentFileMutationResult = {
    applied: false,
    fileTree: previousTree,
    expandedDirsToAdd: [],
    modifiedPaths: [],
    removedPaths: [],
  };

  if (options?.projectSource === "GITHUB") {
    return noop;
  }
  if (!mutation.success) {
    return noop;
  }

  const expandedDirsToAdd: string[] = [];
  const modifiedPaths: string[] = [];
  const removedPaths: string[] = [];

  if (mutation.toolName === "create_file" || mutation.toolName === "edit_file") {
    const cleanPath = mutation.path ? normalizeRelativePath(mutation.path) : "";
    if (!cleanPath || isSensitivePath(cleanPath)) return noop;

    const nextNodes = previousTree.filter((n) => n.path !== cleanPath);
    const existing = previousTree.find((n) => n.path === cleanPath);
    nextNodes.push({
      path: cleanPath,
      name: cleanPath.split("/").pop() || cleanPath,
      type: "file",
      ...(mutation.size !== undefined && Number.isFinite(mutation.size) && mutation.size >= 0
        ? { size: Math.floor(mutation.size) }
        : existing?.size !== undefined
          ? { size: existing.size }
          : {}),
    });

    if (mutation.toolName === "create_file") {
      expandedDirsToAdd.push(...getParentDirPaths(cleanPath));
    }
    modifiedPaths.push(cleanPath);

    const { fileTree } = normalizeExplorerTree(nextNodes, {
      maxEntries: options?.maxEntries,
    });
    return {
      applied: true,
      fileTree,
      expandedDirsToAdd,
      modifiedPaths,
      removedPaths,
    };
  }

  if (mutation.toolName === "create_directory") {
    const cleanPath = mutation.path ? normalizeRelativePath(mutation.path) : "";
    if (!cleanPath || isSensitivePath(cleanPath)) return noop;

    const nextNodes = [
      ...previousTree,
      {
        path: cleanPath,
        name: cleanPath.split("/").pop() || cleanPath,
        type: "dir" as const,
      },
    ];
    expandedDirsToAdd.push(...getParentDirPaths(cleanPath));

    const { fileTree } = normalizeExplorerTree(nextNodes, {
      maxEntries: options?.maxEntries,
    });
    return {
      applied: true,
      fileTree,
      expandedDirsToAdd,
      modifiedPaths,
      removedPaths,
    };
  }

  if (mutation.toolName === "delete_file") {
    const cleanPath = mutation.path ? normalizeRelativePath(mutation.path) : "";
    if (!cleanPath || isSensitivePath(cleanPath)) return noop;

    const prefix = `${cleanPath}/`;
    const nextNodes: FileTreeNode[] = [];
    for (const node of previousTree) {
      if (node.path === cleanPath || node.path.startsWith(prefix)) {
        removedPaths.push(node.path);
        continue;
      }
      nextNodes.push(node);
    }

    const { fileTree } = normalizeExplorerTree(nextNodes, {
      maxEntries: options?.maxEntries,
    });
    return {
      applied: removedPaths.length > 0,
      fileTree,
      expandedDirsToAdd,
      modifiedPaths,
      removedPaths,
    };
  }

  if (mutation.toolName === "rename_file") {
    const oldClean = mutation.oldPath ? normalizeRelativePath(mutation.oldPath) : "";
    const newClean = mutation.newPath ? normalizeRelativePath(mutation.newPath) : "";
    if (
      !oldClean ||
      !newClean ||
      isSensitivePath(oldClean) ||
      isSensitivePath(newClean) ||
      oldClean === newClean
    ) {
      return noop;
    }

    const prefix = `${oldClean}/`;
    const nextNodes: FileTreeNode[] = [];
    let movedAny = false;

    for (const node of previousTree) {
      if (node.path === oldClean) {
        movedAny = true;
        removedPaths.push(node.path);
        modifiedPaths.push(newClean);
        nextNodes.push({
          ...node,
          path: newClean,
          name: newClean.split("/").pop() || newClean,
        });
      } else if (node.path.startsWith(prefix)) {
        movedAny = true;
        const relocated = `${newClean}/${node.path.slice(prefix.length)}`;
        removedPaths.push(node.path);
        if (node.type === "file") {
          modifiedPaths.push(relocated);
        }
        nextNodes.push({
          ...node,
          path: relocated,
          name: relocated.split("/").pop() || relocated,
        });
      } else if (node.path !== newClean) {
        nextNodes.push(node);
      }
    }

    if (!movedAny) {
      // Destination may have been created by a tool whose prior state wasn't in cache.
      nextNodes.push({
        path: newClean,
        name: newClean.split("/").pop() || newClean,
        type: mutation.entryType ?? "file",
        ...(mutation.size !== undefined && Number.isFinite(mutation.size) && mutation.size >= 0
          ? { size: Math.floor(mutation.size) }
          : {}),
      });
      modifiedPaths.push(newClean);
    }

    expandedDirsToAdd.push(...getParentDirPaths(newClean));

    const { fileTree } = normalizeExplorerTree(nextNodes, {
      maxEntries: options?.maxEntries,
    });
    return {
      applied: true,
      fileTree,
      expandedDirsToAdd,
      modifiedPaths,
      removedPaths,
      renamed: { from: oldClean, to: newClean },
    };
  }

  return noop;
}
