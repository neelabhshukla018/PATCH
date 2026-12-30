import "server-only";
import {
  FileOperationError,
  type DirectoryListing,
  type FileMetadata,
  type FileOperationAdapter,
  type FileOperationCapabilities,
  type FileOperationResult,
  type FileReadData,
  type FileSearchMatch,
} from "@/lib/agent/tools/types/file-operation-types";
import { CreatedFileOperationAdapter } from "@/lib/agent/tools/adapters/created-file-operations";
import { GitHubFileOperationAdapter } from "@/lib/agent/tools/adapters/github-file-operations";
import type { ProjectWithInstallation } from "@/lib/projects/adapters/adapter-helpers";

/**
 * Honest server-side placeholder for LOCAL projects.
 * The Next.js server cannot access the user's browser-granted local folder.
 */
class LocalServerBoundaryAdapter implements FileOperationAdapter {
  readonly source = "local" as const;

  getCapabilities(): FileOperationCapabilities {
    return {
      source: "local",
      storageBackend: "browser-handle",
      readFiles: false,
      searchFiles: false,
      createFiles: false,
      editFiles: false,
      deleteFiles: false,
      renameFiles: false,
      createDirectory: false,
      renameDirectory: false,
      readDirectory: false,
      rollbackSupported: false,
      notes: [
        "Local projects are accessed directly inside your browser via the File System Access API.",
      ],
      limitations: [
        "The PATCH server cannot directly read or modify files in your local folder.",
      ],
    };
  }

  private reject<T>(
    operation: FileOperationResult<T>["operation"],
    path: string,
    newPath?: string
  ): Promise<FileOperationResult<T>> {
    return Promise.resolve({
      success: false,
      operation,
      source: "local",
      path,
      ...(newPath ? { newPath } : {}),
      changed: false,
      timestamp: new Date().toISOString(),
      error: {
        code: "WRITE_NOT_SUPPORTED",
        message:
          "Local project file operations must run through the browser's active FileSystemDirectoryHandle, not the PATCH server.",
      },
    });
  }

  readFile(path: string): Promise<FileOperationResult<FileReadData>> {
    return this.reject("read_file", path);
  }
  getFileMetadata(path: string): Promise<FileOperationResult<FileMetadata>> {
    return this.reject("get_file_metadata", path);
  }
  readDirectory(path = "/"): Promise<FileOperationResult<DirectoryListing>> {
    return this.reject("read_directory", path);
  }
  searchFiles(): Promise<FileOperationResult<FileSearchMatch[]>> {
    return this.reject("search_files", "/");
  }
  createFile(path: string): Promise<FileOperationResult<FileReadData>> {
    return this.reject("create_file", path);
  }
  editFile(path: string): Promise<FileOperationResult<FileReadData>> {
    return this.reject("edit_file", path);
  }
  deleteFile(path: string): Promise<
    FileOperationResult<{ deletedPath: string; previousContent?: string; previousSize?: number }>
  > {
    return this.reject("delete_file", path);
  }
  renameFile(oldPath: string, newPath: string): Promise<FileOperationResult<{ oldPath: string; newPath: string }>> {
    return this.reject("rename_file", oldPath, newPath);
  }
  createDirectory(path: string): Promise<FileOperationResult<{ createdPath: string }>> {
    return this.reject("create_directory", path);
  }
}

export function getServerFileOperationAdapter(
  project: ProjectWithInstallation
): FileOperationAdapter {
  switch (project.source) {
    case "CREATED":
      return new CreatedFileOperationAdapter({
        id: project.id,
        userId: project.userId,
        name: project.name,
        template: project.template,
        fileTree: project.fileTree,
      });
    case "GITHUB":
      return new GitHubFileOperationAdapter({
        id: project.id,
        userId: project.userId,
        repoOwner: project.repoOwner,
        repoName: project.repoName,
        selectedBranch: project.selectedBranch,
        fileTree: project.fileTree,
        githubInstallation: project.githubInstallation
          ? {
              installationId: project.githubInstallation.installationId,
              userId: project.githubInstallation.userId,
              permissions: project.githubInstallation.permissions,
            }
          : null,
      });
    case "LOCAL":
      return new LocalServerBoundaryAdapter();
    default:
      throw new FileOperationError(
        "WRITE_NOT_SUPPORTED",
        "Unsupported project source for file operations.",
        400
      );
  }
}
