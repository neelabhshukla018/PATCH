import "server-only";
import { GitHubApiError, getGitHubFileContent } from "@/lib/github-app";
import type { FileTreeNode } from "@/lib/project-types";
import {
  FileOperationError,
  MAX_SEARCH_RESULTS,
  type DirectoryListing,
  type FileMetadata,
  type FileOperationAdapter,
  type FileOperationCapabilities,
  type FileOperationResult,
  type FileReadData,
  type FileSearchMatch,
} from "@/lib/agent/tools/types/file-operation-types";
import {
  assertFileOperationSecurity,
  computeContentFingerprint,
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";

export interface GitHubProjectRecord {
  id: string;
  userId: string;
  repoOwner: string | null;
  repoName: string | null;
  selectedBranch: string | null;
  fileTree: unknown;
  githubInstallation: {
    installationId: bigint;
    userId: string;
    permissions: unknown;
  } | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function hasReadWriteContentsPermission(permissions: unknown): boolean {
  if (!permissions || typeof permissions !== "object") return false;
  const perms = permissions as Record<string, unknown>;
  return perms.contents === "write";
}

function writeRejected<T>(
  operation: FileOperationResult<T>["operation"],
  path: string,
  newPath?: string
): FileOperationResult<T> {
  return {
    success: false,
    operation,
    source: "github",
    path,
    ...(newPath ? { newPath } : {}),
    changed: false,
    timestamp: nowIso(),
    error: {
      code: "WRITE_NOT_SUPPORTED",
      message:
        "GitHub write access is not configured. The connected GitHub App installation is read-only (Contents: Read). Stage 5 does not commit or push changes to GitHub.",
    },
  };
}

export class GitHubFileOperationAdapter implements FileOperationAdapter {
  readonly source = "github" as const;

  constructor(private readonly project: GitHubProjectRecord) {}

  private isConnected(): boolean {
    return Boolean(
      this.project.githubInstallation &&
        this.project.githubInstallation.userId === this.project.userId &&
        this.project.repoOwner &&
        this.project.repoName &&
        this.project.selectedBranch
    );
  }

  getCapabilities(): FileOperationCapabilities {
    const connected = this.isConnected();
    const hasWritePermission = hasReadWriteContentsPermission(
      this.project.githubInstallation?.permissions
    );

    return {
      source: "github",
      storageBackend: "github-api",
      readFiles: connected,
      searchFiles: connected,
      createFiles: false,
      editFiles: false,
      deleteFiles: false,
      renameFiles: false,
      createDirectory: false,
      renameDirectory: false,
      readDirectory: connected,
      rollbackSupported: false,
      notes: connected
        ? [
            "Read-only access via the connected GitHub App installation.",
            `Installation Contents permission: ${hasWritePermission ? "write (disabled in Stage 5)" : "read-only"}.`,
          ]
        : [
            "GitHub App installation is disconnected or missing repository metadata.",
          ],
      limitations: [
        "GitHub write access is not enabled in Stage 5. PATCH will not commit, push, or modify remote repositories.",
        "File search operates over the indexed repository file tree snapshot.",
      ],
    };
  }

  async readFile(rawPath: string): Promise<FileOperationResult<FileReadData>> {
    if (!this.isConnected() || !this.project.githubInstallation) {
      return {
        success: false,
        operation: "read_file",
        source: "github",
        path: rawPath,
        changed: false,
        timestamp: nowIso(),
        error: {
          code: "SOURCE_DISCONNECTED",
          message:
            "GitHub App installation is disconnected. Reconnect the repository to read files.",
        },
      };
    }

    try {
      const filePath = assertFileOperationSecurity(rawPath, {
        entryType: "file",
      });

      const file = await getGitHubFileContent({
        installationId: this.project.githubInstallation.installationId,
        owner: this.project.repoOwner!,
        repo: this.project.repoName!,
        branch: this.project.selectedBranch!,
        path: filePath,
      });

      const fingerprint = file.isBinary
        ? file.sha || null
        : await computeContentFingerprint(file.content);

      return {
        success: true,
        operation: "read_file",
        source: "github",
        path: filePath,
        currentVersion: fingerprint,
        changed: false,
        timestamp: nowIso(),
        data: {
          path: file.path,
          name: file.path.split("/").pop() || file.path,
          type: "file",
          content: file.content,
          size: file.size,
          fingerprint,
          sha: file.sha || null,
          isBinary: file.isBinary,
          truncated: file.truncated,
          source: "github",
          storageBackend: "github-api",
        },
      };
    } catch (error) {
      if (error instanceof FileOperationError) {
        return {
          success: false,
          operation: "read_file",
          source: "github",
          path: rawPath,
          changed: false,
          timestamp: nowIso(),
          error: { code: error.code, message: error.message },
        };
      }
      if (error instanceof GitHubApiError) {
        return {
          success: false,
          operation: "read_file",
          source: "github",
          path: rawPath,
          changed: false,
          timestamp: nowIso(),
          error: {
            code: error.status === 404 ? "FILE_NOT_FOUND" : "INTERNAL_ERROR",
            message: error.message,
          },
        };
      }
      return {
        success: false,
        operation: "read_file",
        source: "github",
        path: rawPath,
        changed: false,
        timestamp: nowIso(),
        error: {
          code: "INTERNAL_ERROR",
          message: "Unable to read file from GitHub.",
        },
      };
    }
  }

  async getFileMetadata(rawPath: string): Promise<FileOperationResult<FileMetadata>> {
    const result = await this.readFile(rawPath);
    if (!result.success || !result.data) {
      return { ...result, operation: "get_file_metadata", data: undefined };
    }
    const { content: _unused, ...metadata } = result.data;
    void _unused;
    return {
      ...result,
      operation: "get_file_metadata",
      data: metadata,
    };
  }

  async readDirectory(rawPath = ""): Promise<FileOperationResult<DirectoryListing>> {
    if (!this.isConnected()) {
      return {
        success: false,
        operation: "read_directory",
        source: "github",
        path: rawPath || "/",
        changed: false,
        timestamp: nowIso(),
        error: {
          code: "SOURCE_DISCONNECTED",
          message: "GitHub App installation is disconnected.",
        },
      };
    }

    try {
      const normalized = rawPath.trim()
        ? assertFileOperationSecurity(rawPath, { entryType: "dir" })
        : "";
      const tree = (
        Array.isArray(this.project.fileTree)
          ? (this.project.fileTree as FileTreeNode[])
          : []
      ).filter((node) => !isBlockedSensitivePath(node.path));

      const entries = normalized
        ? tree.filter((node) => node.path.startsWith(`${normalized}/`))
        : tree;

      return {
        success: true,
        operation: "read_directory",
        source: "github",
        path: normalized || "/",
        changed: false,
        timestamp: nowIso(),
        data: {
          path: normalized || "/",
          entries,
          totalEntries: entries.length,
        },
        fileTree: tree,
      };
    } catch (error) {
      return {
        success: false,
        operation: "read_directory",
        source: "github",
        path: rawPath || "/",
        changed: false,
        timestamp: nowIso(),
        error: {
          code: error instanceof FileOperationError ? error.code : "INVALID_PATH",
          message: error instanceof Error ? error.message : "Invalid directory path.",
        },
      };
    }
  }

  async searchFiles(query: string): Promise<FileOperationResult<FileSearchMatch[]>> {
    if (!this.isConnected()) {
      return {
        success: false,
        operation: "search_files",
        source: "github",
        path: "/",
        changed: false,
        timestamp: nowIso(),
        error: {
          code: "SOURCE_DISCONNECTED",
          message: "GitHub App installation is disconnected.",
        },
      };
    }

    const lower = query.trim().toLowerCase();
    const tree = Array.isArray(this.project.fileTree)
      ? (this.project.fileTree as FileTreeNode[])
      : [];

    const matches: FileSearchMatch[] = [];
    for (const node of tree) {
      if (matches.length >= MAX_SEARCH_RESULTS) break;
      if (isBlockedSensitivePath(node.path)) continue;
      if (node.path.toLowerCase().includes(lower)) {
        matches.push({
          path: node.path,
          line: 0,
          excerpt: node.path,
          matchType: "path",
        });
      }
    }

    return {
      success: true,
      operation: "search_files",
      source: "github",
      path: "/",
      changed: false,
      timestamp: nowIso(),
      data: matches,
    };
  }

  async createFile(path: string): Promise<FileOperationResult<FileReadData>> {
    return writeRejected("create_file", path);
  }

  async editFile(path: string): Promise<FileOperationResult<FileReadData>> {
    return writeRejected("edit_file", path);
  }

  async deleteFile(path: string): Promise<
    FileOperationResult<{ deletedPath: string; previousContent?: string; previousSize?: number }>
  > {
    return writeRejected("delete_file", path);
  }

  async renameFile(
    oldPath: string,
    newPath: string
  ): Promise<FileOperationResult<{ oldPath: string; newPath: string }>> {
    return writeRejected("rename_file", oldPath, newPath);
  }

  async createDirectory(path: string): Promise<FileOperationResult<{ createdPath: string }>> {
    return writeRejected("create_directory", path);
  }
}
