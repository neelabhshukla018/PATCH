import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { FileTreeNode } from "@/lib/project-types";
import {
  GitHubApiError,
  MAX_TREE_ENTRIES,
  getGitHubRepositoryTreeSnapshot,
  type GitHubTreeSnapshot,
} from "@/lib/github-app";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import {
  isSensitivePath,
  normalizeRelativePath,
} from "@/lib/projects/security";
import { ProjectSessionError } from "@/lib/projects/types";

export interface BuiltGitHubFileTree {
  fileTree: FileTreeNode[];
  commitSha: string | null;
  apiTruncated: boolean;
  limitTruncated: boolean;
  truncated: boolean;
  completeness: "complete" | "truncated";
  totalEntries: number;
  storedEntries: number;
  filteredSensitiveCount: number;
}

/**
 * Converts a raw GitHubTreeSnapshot into a sanitized, bounded FileTreeNode[]
 * matching the existing import contract (MAX_TREE_ENTRIES + sensitive-file filtering).
 */
export function buildGitHubFileTreeFromSnapshot(
  snapshot: GitHubTreeSnapshot,
  maxEntries: number = MAX_TREE_ENTRIES
): BuiltGitHubFileTree {
  const safeEntries: FileTreeNode[] = [];
  let filteredSensitiveCount = 0;

  for (const entry of snapshot.entries ?? []) {
    if (entry.type !== "file" && entry.type !== "dir") continue;

    const cleanPath = normalizeRelativePath(entry.path);
    if (!cleanPath) continue;

    if (isSensitivePath(cleanPath)) {
      filteredSensitiveCount += 1;
      continue;
    }

    const cleanName = cleanPath.split("/").pop() || cleanPath;
    safeEntries.push({
      path: cleanPath,
      name: cleanName,
      type: entry.type,
      ...(entry.size !== undefined &&
      Number.isFinite(entry.size) &&
      entry.size >= 0
        ? { size: Math.floor(entry.size) }
        : {}),
    });
  }

  const limitTruncated = safeEntries.length > maxEntries;
  const apiTruncated = Boolean(snapshot.truncated);
  const truncated = apiTruncated || limitTruncated;
  const fileTree = limitTruncated ? safeEntries.slice(0, maxEntries) : safeEntries;

  return {
    fileTree,
    commitSha: snapshot.commitSha ?? null,
    apiTruncated,
    limitTruncated,
    truncated,
    completeness: truncated ? "truncated" : "complete",
    totalEntries: safeEntries.length,
    storedEntries: fileTree.length,
    filteredSensitiveCount,
  };
}

/**
 * Atomically persists a GitHub file tree only if the project still belongs to
 * the user, is GitHub-backed, and is still on the exact same selectedBranch.
 */
export async function persistGitHubFileTreeSafely(params: {
  projectId: string;
  userId: string;
  branch: string;
  fileTree: FileTreeNode[];
}): Promise<{ updated: boolean }> {
  const result = await prisma.project.updateMany({
    where: {
      id: params.projectId,
      userId: params.userId,
      source: "GITHUB",
      selectedBranch: params.branch,
    },
    data: {
      fileTree: params.fileTree as unknown as Prisma.InputJsonValue,
    },
  });

  return { updated: result.count > 0 };
}

export interface SyncGitHubProjectTreeResult extends BuiltGitHubFileTree {
  projectId: string;
  branch: string;
  totalFiles: number;
  totalDirs: number;
  rootEntries: number;
}

/**
 * Synchronizes Project.fileTree with the latest GitHub tree for the project's
 * currently selected branch using the existing GitHub App installation auth.
 * Strictly read-only with respect to GitHub.
 */
export async function syncGitHubProjectFileTree(
  userId: string,
  projectId: string
): Promise<SyncGitHubProjectTreeResult> {
  const project = await validateProjectOwnership(userId, projectId);

  if (project.source !== "GITHUB") {
    throw new ProjectSessionError(
      "GitHub tree synchronization is only available for GitHub-backed projects.",
      400,
      "UNSUPPORTED_PROJECT_SOURCE"
    );
  }

  const installation = project.githubInstallation;
  const owner = project.repoOwner?.trim();
  const repo = project.repoName?.trim();
  const branch = project.selectedBranch?.trim();

  if (
    !installation ||
    installation.userId !== userId ||
    !owner ||
    !repo ||
    !branch
  ) {
    throw new ProjectSessionError(
      "GitHub App installation is disconnected or missing repository metadata. Reconnect the repository before synchronizing.",
      400,
      "GITHUB_DISCONNECTED"
    );
  }

  let snapshot: GitHubTreeSnapshot;
  try {
    snapshot = await getGitHubRepositoryTreeSnapshot({
      installationId: installation.installationId,
      owner,
      repo,
      branch,
    });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      throw new ProjectSessionError(
        error.message,
        error.status >= 400 && error.status < 600 ? error.status : 502,
        error.code
      );
    }
    throw new ProjectSessionError(
      error instanceof Error
        ? error.message
        : "Unable to fetch repository tree from GitHub.",
      502,
      "GITHUB_SYNC_FAILED"
    );
  }

  const built = buildGitHubFileTreeFromSnapshot(snapshot);

  const persisted = await persistGitHubFileTreeSafely({
    projectId: project.id,
    userId,
    branch,
    fileTree: built.fileTree,
  });

  if (!persisted.updated) {
    throw new ProjectSessionError(
      "The selected branch changed during synchronization. Refresh again to sync the current branch.",
      409,
      "BRANCH_CHANGED"
    );
  }

  let totalFiles = 0;
  let totalDirs = 0;
  let rootEntries = 0;
  for (const node of built.fileTree) {
    if (node.type === "dir") totalDirs += 1;
    else totalFiles += 1;
    if (!node.path.includes("/")) rootEntries += 1;
  }

  return {
    projectId: project.id,
    branch,
    ...built,
    totalFiles,
    totalDirs,
    rootEntries,
  };
}
