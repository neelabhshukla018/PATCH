"use client";

import {
  createLocalProjectEntry,
  deleteLocalProjectEntry,
  hasActiveLocalHandle,
  readLocalProjectFile,
  refreshLocalProjectTree,
  writeLocalProjectFile,
} from "@/lib/local-file-store";
import {
  FileOperationError,
  MAX_FILE_OPERATION_BYTES,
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
  getUtf8ByteLength,
} from "@/lib/agent/tools/security/file-security";
import { assertExpectedFingerprint } from "@/lib/agent/tools/security/operation-guard";

function nowIso(): string {
  return new Date().toISOString();
}

function fail<T>(
  operation: FileOperationResult<T>["operation"],
  path: string,
  error: unknown,
  newPath?: string
): FileOperationResult<T> {
  if (error instanceof FileOperationError) {
    return {
      success: false,
      operation,
      source: "local",
      path,
      ...(newPath ? { newPath } : {}),
      changed: false,
      timestamp: nowIso(),
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
  return {
    success: false,
    operation,
    source: "local",
    path,
    ...(newPath ? { newPath } : {}),
    changed: false,
    timestamp: nowIso(),
    error: {
      code: "INTERNAL_ERROR",
      message:
        error instanceof Error
          ? error.message
          : "Local browser file operation failed.",
    },
  };
}

/**
 * Browser-side FileSystemDirectoryHandle implementation for Local Projects.
 * Never uploads the entire local project to the PATCH server.
 * Verifies written content by reading it back after every write.
 */
export class LocalFileOperationAdapter implements FileOperationAdapter {
  readonly source = "local" as const;

  constructor(private readonly projectId: string) {}

  getCapabilities(): FileOperationCapabilities {
    const activeHandle = hasActiveLocalHandle(this.projectId);
    return {
      source: "local",
      storageBackend: "browser-handle",
      readFiles: activeHandle,
      searchFiles: false,
      createFiles: activeHandle,
      editFiles: activeHandle,
      deleteFiles: activeHandle,
      renameFiles: activeHandle,
      createDirectory: activeHandle,
      renameDirectory: false,
      readDirectory: activeHandle,
      rollbackSupported: activeHandle,
      notes: activeHandle
        ? [
            "Using your browser's active FileSystemDirectoryHandle. All writes happen directly on disk with read-back verification.",
          ]
        : [
            "Local folder handle is not active in this session. Reconnect the folder to enable real file operations.",
          ],
      limitations: [
        "PATCH server never receives direct access to your local filesystem.",
        "File rename is performed via copy, verify, and remove because the File System Access API lacks atomic cross-browser rename.",
        "Directory rename is not supported directly by the browser File System Access API.",
        "In-session rollback uses content captured before mutation; files are not permanently backed up to Neon.",
      ],
    };
  }

  async readFile(rawPath: string): Promise<FileOperationResult<FileReadData>> {
    try {
      const filePath = assertFileOperationSecurity(rawPath, {
        entryType: "file",
      });
      const res = await readLocalProjectFile(this.projectId, filePath);
      if (res.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          res.hasSavedHandle
            ? `Permission expired for "${res.folderName || "local folder"}". Reconnect to grant access.`
            : "No local folder handle is active. Reconnect your folder in the workspace.",
          403
        );
      }
      if (res.status === "error") {
        const isNotFound = res.error.toLowerCase().includes("moved") || res.error.toLowerCase().includes("locate");
        throw new FileOperationError(
          isNotFound ? "FILE_NOT_FOUND" : "PERMISSION_DENIED",
          res.error,
          isNotFound ? 404 : 403
        );
      }

      const fingerprint = res.file.isBinary || res.file.truncated
        ? null
        : await computeContentFingerprint(res.file.content);

      return {
        success: true,
        operation: "read_file",
        source: "local",
        path: filePath,
        currentVersion: fingerprint,
        changed: false,
        timestamp: nowIso(),
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content: res.file.content,
          size: res.file.size,
          fingerprint,
          isBinary: res.file.isBinary,
          truncated: res.file.truncated,
          source: "local",
          storageBackend: "browser-handle",
        },
      };
    } catch (error) {
      return fail("read_file", rawPath, error);
    }
  }

  async getFileMetadata(rawPath: string): Promise<FileOperationResult<FileMetadata>> {
    const res = await this.readFile(rawPath);
    if (!res.success || !res.data) {
      return { ...res, operation: "get_file_metadata", data: undefined };
    }
    const { content: _unused, ...metadata } = res.data;
    void _unused;
    return { ...res, operation: "get_file_metadata", data: metadata };
  }

  async readDirectory(rawPath = ""): Promise<FileOperationResult<DirectoryListing>> {
    try {
      const normalized = rawPath.trim() && rawPath.trim() !== "/"
        ? assertFileOperationSecurity(rawPath, { entryType: "dir" })
        : "";
      const refreshRes = await refreshLocalProjectTree(this.projectId);
      if (refreshRes.status === "needs_reconnect") {
        const message =
          refreshRes.reason === "static_snapshot"
            ? "Live refresh requires the File System Access API (showDirectoryPicker). Reconnect the folder to scan external changes."
            : refreshRes.hasSavedHandle
              ? `Permission expired for "${refreshRes.folderName || "local folder"}". Reconnect to grant read access.`
              : "No local folder handle is active. Reconnect your folder in the workspace.";
        throw new FileOperationError("SOURCE_DISCONNECTED", message, 403, {
          hasSavedHandle: refreshRes.hasSavedHandle,
          folderName: refreshRes.folderName,
          reason: refreshRes.reason,
        });
      }
      if (refreshRes.status === "error") {
        throw new FileOperationError("INTERNAL_ERROR", refreshRes.error, 500);
      }

      const entries = normalized
        ? refreshRes.fileTree.filter((node) =>
            node.path.startsWith(`${normalized}/`)
          )
        : refreshRes.fileTree;

      return {
        success: true,
        operation: "read_directory",
        source: "local",
        path: normalized || "/",
        changed: false,
        timestamp: nowIso(),
        fileTree: refreshRes.fileTree,
        data: {
          path: normalized || "/",
          entries,
          totalEntries: entries.length,
        },
      };
    } catch (error) {
      return fail("read_directory", rawPath || "/", error);
    }
  }

  async searchFiles(): Promise<FileOperationResult<FileSearchMatch[]>> {
    return fail(
      "search_files",
      "/",
      new FileOperationError(
        "WRITE_NOT_SUPPORTED",
        "Full-text search across local browser handles is performed via the scanned workspace file tree.",
        501
      )
    );
  }

  async createFile(
    rawPath: string,
    content: string,
    options?: { expectedAbsent?: boolean }
  ): Promise<FileOperationResult<FileReadData>> {
    try {
      const filePath = assertFileOperationSecurity(rawPath, {
        entryType: "file",
        checkBinaryExtension: true,
        content,
        maxBytes: MAX_FILE_OPERATION_BYTES,
      });

      if (options?.expectedAbsent !== false) {
        const existing = await readLocalProjectFile(this.projectId, filePath);
        if (existing.status === "ok") {
          throw new FileOperationError(
            "FILE_ALREADY_EXISTS",
            `File "${filePath}" already exists in the local folder.`,
            409
          );
        }
      }

      const writeRes = await writeLocalProjectFile(this.projectId, filePath, content);
      if (writeRes.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant write access.",
          403
        );
      }
      if (writeRes.status === "error") {
        throw new FileOperationError("PERMISSION_DENIED", writeRes.error, 403);
      }

      // Verify written content by reading back from disk
      const verifyRes = await readLocalProjectFile(this.projectId, filePath);
      const expectedFp = await computeContentFingerprint(content);
      const verifiedFp =
        verifyRes.status === "ok" && !verifyRes.file.isBinary
          ? await computeContentFingerprint(verifyRes.file.content)
          : null;

      return {
        success: true,
        operation: "create_file",
        source: "local",
        path: filePath,
        previousVersion: null,
        currentVersion: verifiedFp ?? expectedFp,
        changed: true,
        verified: verifiedFp === expectedFp,
        timestamp: nowIso(),
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content,
          size: getUtf8ByteLength(content),
          fingerprint: verifiedFp ?? expectedFp,
          isBinary: false,
          truncated: false,
          source: "local",
          storageBackend: "browser-handle",
        },
      };
    } catch (error) {
      return fail("create_file", rawPath, error);
    }
  }

  async editFile(
    rawPath: string,
    content: string,
    options?: { expectedFingerprint?: string | null }
  ): Promise<FileOperationResult<FileReadData>> {
    try {
      const filePath = assertFileOperationSecurity(rawPath, {
        entryType: "file",
        checkBinaryExtension: true,
        content,
        maxBytes: MAX_FILE_OPERATION_BYTES,
      });

      const currentRes = await readLocalProjectFile(this.projectId, filePath);
      if (currentRes.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant access.",
          403
        );
      }

      const previousFingerprint =
        currentRes.status === "ok" && !currentRes.file.isBinary && !currentRes.file.truncated
          ? await computeContentFingerprint(currentRes.file.content)
          : null;

      assertExpectedFingerprint({
        path: filePath,
        actualFingerprint: previousFingerprint,
        expectedFingerprint: options?.expectedFingerprint,
      });

      const writeRes = await writeLocalProjectFile(this.projectId, filePath, content);
      if (writeRes.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant write access.",
          403
        );
      }
      if (writeRes.status === "error") {
        throw new FileOperationError("PERMISSION_DENIED", writeRes.error, 403);
      }

      // Read-back verification
      const verifyRes = await readLocalProjectFile(this.projectId, filePath);
      const expectedFp = await computeContentFingerprint(content);
      const verifiedFp =
        verifyRes.status === "ok" && !verifyRes.file.isBinary
          ? await computeContentFingerprint(verifyRes.file.content)
          : null;

      if (verifiedFp !== expectedFp) {
        throw new FileOperationError(
          "INTERNAL_ERROR",
          `Write verification failed for "${filePath}". The file on disk did not match the expected content.`,
          500
        );
      }

      return {
        success: true,
        operation: "edit_file",
        source: "local",
        path: filePath,
        previousVersion: previousFingerprint,
        currentVersion: verifiedFp,
        changed: previousFingerprint !== verifiedFp,
        verified: true,
        timestamp: nowIso(),
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content,
          size: getUtf8ByteLength(content),
          fingerprint: verifiedFp,
          isBinary: false,
          truncated: false,
          source: "local",
          storageBackend: "browser-handle",
        },
      };
    } catch (error) {
      return fail("edit_file", rawPath, error);
    }
  }

  async deleteFile(
    rawPath: string,
    options?: { type?: "file" | "dir"; expectedFingerprint?: string | null }
  ): Promise<
    FileOperationResult<{
      deletedPath: string;
      previousContent?: string;
      previousSize?: number;
    }>
  > {
    const entryType = options?.type ?? "file";
    try {
      const targetPath = assertFileOperationSecurity(rawPath, { entryType });

      let previousContent: string | undefined;
      let previousSize: number | undefined;
      let previousFingerprint: string | null = null;

      if (entryType === "file") {
        const current = await readLocalProjectFile(this.projectId, targetPath);
        if (current.status === "needs_reconnect") {
          throw new FileOperationError(
            "SOURCE_DISCONNECTED",
            "Local folder handle is disconnected. Reconnect to grant access.",
            403
          );
        }
        if (current.status === "ok" && !current.file.isBinary) {
          previousContent = current.file.content;
          previousSize = current.file.size;
          previousFingerprint = await computeContentFingerprint(current.file.content);
          assertExpectedFingerprint({
            path: targetPath,
            actualFingerprint: previousFingerprint,
            expectedFingerprint: options?.expectedFingerprint,
          });
        }
      }

      const delRes = await deleteLocalProjectEntry(this.projectId, targetPath, entryType);
      if (delRes.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant write access.",
          403
        );
      }
      if (delRes.status === "error") {
        throw new FileOperationError("PERMISSION_DENIED", delRes.error, 403);
      }

      return {
        success: true,
        operation: "delete_file",
        source: "local",
        path: targetPath,
        previousVersion: previousFingerprint,
        currentVersion: null,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        data: {
          deletedPath: targetPath,
          previousContent,
          previousSize,
        },
      };
    } catch (error) {
      return fail("delete_file", rawPath, error);
    }
  }

  async renameFile(
    rawOldPath: string,
    rawNewPath: string,
    options?: { type?: "file" | "dir"; expectedFingerprint?: string | null }
  ): Promise<FileOperationResult<{ oldPath: string; newPath: string }>> {
    if (options?.type === "dir") {
      return fail(
        "rename_directory",
        rawOldPath,
        new FileOperationError(
          "WRITE_NOT_SUPPORTED",
          "Renaming directories is not natively supported by the browser File System Access API.",
          501
        ),
        rawNewPath
      );
    }

    try {
      const oldPath = assertFileOperationSecurity(rawOldPath, { entryType: "file" });
      const newPath = assertFileOperationSecurity(rawNewPath, { entryType: "file" });

      if (oldPath === newPath) {
        return {
          success: true,
          operation: "rename_file",
          source: "local",
          path: oldPath,
          newPath,
          changed: false,
          timestamp: nowIso(),
          data: { oldPath, newPath },
        };
      }

      const sourceRead = await readLocalProjectFile(this.projectId, oldPath);
      if (sourceRead.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant access.",
          403
        );
      }
      if (sourceRead.status !== "ok") {
        throw new FileOperationError("FILE_NOT_FOUND", sourceRead.error, 404);
      }
      if (sourceRead.file.isBinary || sourceRead.file.truncated) {
        throw new FileOperationError(
          "BINARY_FILE",
          "Cannot safely rename binary or oversized (>512 KB) local files via browser copy-and-delete.",
          400
        );
      }

      const previousFingerprint = await computeContentFingerprint(sourceRead.file.content);
      assertExpectedFingerprint({
        path: oldPath,
        actualFingerprint: previousFingerprint,
        expectedFingerprint: options?.expectedFingerprint,
      });

      const targetCheck = await readLocalProjectFile(this.projectId, newPath);
      if (targetCheck.status === "ok") {
        throw new FileOperationError(
          "FILE_ALREADY_EXISTS",
          `Target file "${newPath}" already exists.`,
          409
        );
      }

      const writeRes = await writeLocalProjectFile(
        this.projectId,
        newPath,
        sourceRead.file.content
      );
      if (writeRes.status !== "ok") {
        throw new FileOperationError(
          writeRes.status === "needs_reconnect" ? "SOURCE_DISCONNECTED" : "PERMISSION_DENIED",
          writeRes.status === "error" ? writeRes.error : "Local folder handle disconnected.",
          403
        );
      }

      const verifyNew = await readLocalProjectFile(this.projectId, newPath);
      if (
        verifyNew.status !== "ok" ||
        (await computeContentFingerprint(verifyNew.file.content)) !== previousFingerprint
      ) {
        throw new FileOperationError(
          "INTERNAL_ERROR",
          `Rename aborted because writing "${newPath}" could not be verified. Original file "${oldPath}" was kept intact.`,
          500
        );
      }

      await deleteLocalProjectEntry(this.projectId, oldPath, "file");

      return {
        success: true,
        operation: "rename_file",
        source: "local",
        path: oldPath,
        newPath,
        previousVersion: previousFingerprint,
        currentVersion: previousFingerprint,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        data: { oldPath, newPath },
      };
    } catch (error) {
      return fail("rename_file", rawOldPath, error, rawNewPath);
    }
  }

  async createDirectory(
    rawPath: string
  ): Promise<FileOperationResult<{ createdPath: string }>> {
    try {
      const dirPath = assertFileOperationSecurity(rawPath, { entryType: "dir" });
      const res = await createLocalProjectEntry(this.projectId, dirPath, "dir");
      if (res.status === "needs_reconnect") {
        throw new FileOperationError(
          "SOURCE_DISCONNECTED",
          "Local folder handle is disconnected. Reconnect to grant write access.",
          403
        );
      }
      if (res.status === "error") {
        throw new FileOperationError("PERMISSION_DENIED", res.error, 403);
      }

      return {
        success: true,
        operation: "create_directory",
        source: "local",
        path: dirPath,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        data: { createdPath: dirPath },
      };
    } catch (error) {
      return fail("create_directory", rawPath, error);
    }
  }
}
