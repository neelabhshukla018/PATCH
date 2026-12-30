import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { getTemplateFileContent } from "@/lib/project-templates";
import type { FileTreeNode } from "@/lib/project-types";
import {
  FileOperationError,
  MAX_FILE_OPERATION_BYTES,
  MAX_SEARCH_RESULTS,
  MAX_TREE_ENTRIES,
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
  isBlockedSensitivePath,
} from "@/lib/agent/tools/security/file-security";
import { assertExpectedFingerprint } from "@/lib/agent/tools/security/operation-guard";
import {
  ensurePathInTree,
  removePathFromTree,
  renamePathInTree,
} from "@/lib/agent/tools/adapters/tree-utils";
import { reconcileCreatedProjectTree } from "@/lib/projects/explorer-sync";

export interface CreatedProjectRecord {
  id: string;
  userId: string;
  name: string;
  template: string | null;
  fileTree: unknown;
}

function asTree(value: unknown): FileTreeNode[] {
  return Array.isArray(value) ? (value as FileTreeNode[]) : [];
}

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
      source: "created",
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
    source: "created",
    path,
    ...(newPath ? { newPath } : {}),
    changed: false,
    timestamp: nowIso(),
    error: {
      code: "INTERNAL_ERROR",
      message:
        error instanceof Error
          ? error.message
          : "Unexpected error during database-backed file operation.",
    },
  };
}

export class CreatedFileOperationAdapter implements FileOperationAdapter {
  readonly source = "created" as const;

  constructor(private readonly project: CreatedProjectRecord) {}

  getCapabilities(): FileOperationCapabilities {
    return {
      source: "created",
      storageBackend: "database-virtual",
      readFiles: true,
      searchFiles: true,
      createFiles: true,
      editFiles: true,
      deleteFiles: true,
      renameFiles: true,
      createDirectory: true,
      renameDirectory: true,
      readDirectory: true,
      rollbackSupported: true,
      notes: [
        "Files are stored in PATCH's database-backed virtual ProjectFile store (not directly on your computer).",
        "Changes are recorded transactionally with recoverable backups up to 256 KB.",
      ],
      limitations: [
        "Virtual files do not exist on your local filesystem until exported via Sync to Local Folder.",
      ],
    };
  }

  private async readStoredOrTemplate(filePath: string): Promise<{
    exists: boolean;
    content: string;
    size: number;
    updatedAt: string | null;
    fromDb: boolean;
  }> {
    const stored = await prisma.projectFile.findUnique({
      where: {
        projectId_path: {
          projectId: this.project.id,
          path: filePath,
        },
      },
      select: { content: true, size: true, updatedAt: true },
    });

    if (stored) {
      return {
        exists: true,
        content: stored.content,
        size: stored.size,
        updatedAt: stored.updatedAt.toISOString(),
        fromDb: true,
      };
    }

    const tree = asTree(this.project.fileTree);
    const inTree = tree.some((n) => n.path === filePath && n.type === "file");
    const fallback = getTemplateFileContent(
      this.project.template,
      filePath,
      this.project.name
    );
    if (fallback !== null) {
      return {
        exists: true,
        content: fallback,
        size: getUtf8ByteLength(fallback),
        updatedAt: null,
        fromDb: false,
      };
    }

    if (inTree) {
      return {
        exists: true,
        content: "",
        size: 0,
        updatedAt: null,
        fromDb: false,
      };
    }

    return {
      exists: false,
      content: "",
      size: 0,
      updatedAt: null,
      fromDb: false,
    };
  }

  async readFile(rawPath: string): Promise<FileOperationResult<FileReadData>> {
    try {
      const filePath = assertFileOperationSecurity(rawPath, {
        entryType: "file",
      });
      const record = await this.readStoredOrTemplate(filePath);
      if (!record.exists) {
        throw new FileOperationError(
          "FILE_NOT_FOUND",
          `File "${filePath}" was not found in database-backed project storage.`,
          404
        );
      }

      const fingerprint = await computeContentFingerprint(record.content);
      return {
        success: true,
        operation: "read_file",
        source: "created",
        path: filePath,
        currentVersion: fingerprint,
        changed: false,
        timestamp: nowIso(),
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content: record.content,
          size: record.size,
          fingerprint,
          isBinary: false,
          truncated: false,
          source: "created",
          storageBackend: "database-virtual",
          updatedAt: record.updatedAt,
        },
      };
    } catch (error) {
      return fail("read_file", rawPath, error);
    }
  }

  async getFileMetadata(rawPath: string): Promise<FileOperationResult<FileMetadata>> {
    const result = await this.readFile(rawPath);
    if (!result.success || !result.data) {
      return {
        ...result,
        operation: "get_file_metadata",
        data: undefined,
      };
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
    try {
      const normalized = rawPath.trim()
        ? assertFileOperationSecurity(rawPath, { entryType: "dir" })
        : "";
      const [freshProject, dbFiles] = await Promise.all([
        prisma.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        }),
        prisma.projectFile.findMany({
          where: { projectId: this.project.id },
          select: { path: true, size: true, updatedAt: true },
          orderBy: { path: "asc" },
        }),
      ]);
      const rawTree = asTree(freshProject?.fileTree ?? this.project.fileTree);
      const { fileTree: tree } = reconcileCreatedProjectTree(
        rawTree,
        dbFiles,
        { maxEntries: MAX_TREE_ENTRIES }
      );
      this.project.fileTree = tree;

      const entries = normalized
        ? tree.filter((node) => node.path.startsWith(`${normalized}/`))
        : tree;

      return {
        success: true,
        operation: "read_directory",
        source: "created",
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
      return fail("read_directory", rawPath || "/", error);
    }
  }

  async searchFiles(query: string): Promise<FileOperationResult<FileSearchMatch[]>> {
    try {
      const trimmed = query.trim();
      if (!trimmed) {
        return {
          success: true,
          operation: "search_files",
          source: "created",
          path: "/",
          changed: false,
          timestamp: nowIso(),
          data: [],
        };
      }
      const lower = trimmed.toLowerCase();
      const matches: FileSearchMatch[] = [];

      const [freshProject, dbFiles] = await Promise.all([
        prisma.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        }),
        prisma.projectFile.findMany({
          where: { projectId: this.project.id },
          select: { path: true, content: true },
        }),
      ]);

      const tree = asTree(freshProject?.fileTree ?? this.project.fileTree);
      const dbMap = new Map(dbFiles.map((f) => [f.path, f.content]));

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

        if (node.type !== "file") continue;
        const content =
          dbMap.get(node.path) ??
          getTemplateFileContent(
            this.project.template,
            node.path,
            this.project.name
          ) ??
          "";
        if (!content) continue;

        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (matches.length >= MAX_SEARCH_RESULTS) break;
          if (lines[i].toLowerCase().includes(lower)) {
            matches.push({
              path: node.path,
              line: i + 1,
              excerpt: lines[i].trim().slice(0, 200),
              matchType: "content",
            });
            break; // One representative content match per file
          }
        }
      }

      return {
        success: true,
        operation: "search_files",
        source: "created",
        path: "/",
        changed: false,
        timestamp: nowIso(),
        data: matches,
      };
    } catch (error) {
      return fail("search_files", "/", error);
    }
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

      const size = getUtf8ByteLength(content);
      const fingerprint = await computeContentFingerprint(content);

      const nextTree = await prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        });
        if (!project) {
          throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
        }

        const currentTree = asTree(project.fileTree);
        if (currentTree.length >= MAX_TREE_ENTRIES) {
          throw new FileOperationError(
            "FILE_TOO_LARGE",
            `Project has reached the ${MAX_TREE_ENTRIES} entry limit.`,
            400
          );
        }

        const existsInTree = currentTree.some((n) => n.path === filePath);
        const existingDb = await tx.projectFile.findUnique({
          where: {
            projectId_path: { projectId: this.project.id, path: filePath },
          },
          select: { id: true },
        });

        if (options?.expectedAbsent !== false && (existsInTree || existingDb)) {
          throw new FileOperationError(
            "FILE_ALREADY_EXISTS",
            `File "${filePath}" already exists.`,
            409
          );
        }

        await tx.projectFile.upsert({
          where: {
            projectId_path: { projectId: this.project.id, path: filePath },
          },
          create: {
            projectId: this.project.id,
            path: filePath,
            content,
            size,
          },
          update: { content, size },
        });

        const updatedTree = ensurePathInTree(currentTree, filePath, "file", size);
        await tx.project.update({
          where: { id: this.project.id },
          data: {
            fileTree: updatedTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });

        return updatedTree;
      });

      this.project.fileTree = nextTree;

      return {
        success: true,
        operation: "create_file",
        source: "created",
        path: filePath,
        previousVersion: null,
        currentVersion: fingerprint,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        fileTree: nextTree,
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content,
          size,
          fingerprint,
          isBinary: false,
          truncated: false,
          source: "created",
          storageBackend: "database-virtual",
          updatedAt: nowIso(),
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

      const current = await this.readStoredOrTemplate(filePath);
      const previousFingerprint = current.exists
        ? await computeContentFingerprint(current.content)
        : null;

      assertExpectedFingerprint({
        path: filePath,
        actualFingerprint: previousFingerprint,
        expectedFingerprint: options?.expectedFingerprint,
      });

      const size = getUtf8ByteLength(content);
      const newFingerprint = await computeContentFingerprint(content);
      const changed = !current.exists || previousFingerprint !== newFingerprint;

      const nextTree = await prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        });
        if (!project) {
          throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
        }

        await tx.projectFile.upsert({
          where: {
            projectId_path: { projectId: this.project.id, path: filePath },
          },
          create: {
            projectId: this.project.id,
            path: filePath,
            content,
            size,
          },
          update: { content, size },
        });

        const updatedTree = ensurePathInTree(
          asTree(project.fileTree),
          filePath,
          "file",
          size
        );
        await tx.project.update({
          where: { id: this.project.id },
          data: {
            fileTree: updatedTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
        return updatedTree;
      });

      this.project.fileTree = nextTree;

      return {
        success: true,
        operation: "edit_file",
        source: "created",
        path: filePath,
        previousVersion: previousFingerprint,
        currentVersion: newFingerprint,
        changed,
        verified: true,
        timestamp: nowIso(),
        fileTree: nextTree,
        data: {
          path: filePath,
          name: filePath.split("/").pop() || filePath,
          type: "file",
          content,
          size,
          fingerprint: newFingerprint,
          isBinary: false,
          truncated: false,
          source: "created",
          storageBackend: "database-virtual",
          updatedAt: nowIso(),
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
        const current = await this.readStoredOrTemplate(targetPath);
        if (!current.exists) {
          throw new FileOperationError(
            "FILE_NOT_FOUND",
            `File "${targetPath}" was not found.`,
            404
          );
        }
        previousContent = current.content;
        previousSize = current.size;
        previousFingerprint = await computeContentFingerprint(current.content);

        assertExpectedFingerprint({
          path: targetPath,
          actualFingerprint: previousFingerprint,
          expectedFingerprint: options?.expectedFingerprint,
        });
      }

      const nextTree = await prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        });
        if (!project) {
          throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
        }

        const currentTree = asTree(project.fileTree);
        const prefix = `${targetPath}/`;

        if (entryType === "dir") {
          await tx.projectFile.deleteMany({
            where: {
              projectId: this.project.id,
              OR: [{ path: targetPath }, { path: { startsWith: prefix } }],
            },
          });
        } else {
          await tx.projectFile.deleteMany({
            where: { projectId: this.project.id, path: targetPath },
          });
        }

        const updatedTree = removePathFromTree(currentTree, targetPath, entryType);
        await tx.project.update({
          where: { id: this.project.id },
          data: {
            fileTree: updatedTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
        return updatedTree;
      });

      this.project.fileTree = nextTree;

      return {
        success: true,
        operation: "delete_file",
        source: "created",
        path: targetPath,
        previousVersion: previousFingerprint,
        currentVersion: null,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        fileTree: nextTree,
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
    const entryType = options?.type ?? "file";
    try {
      const oldPath = assertFileOperationSecurity(rawOldPath, { entryType });
      const newPath = assertFileOperationSecurity(rawNewPath, { entryType });

      if (oldPath === newPath) {
        return {
          success: true,
          operation: entryType === "dir" ? "rename_directory" : "rename_file",
          source: "created",
          path: oldPath,
          newPath,
          changed: false,
          timestamp: nowIso(),
          data: { oldPath, newPath },
        };
      }

      if (entryType === "dir" && newPath.startsWith(`${oldPath}/`)) {
        throw new FileOperationError(
          "INVALID_PATH",
          "Cannot move a directory inside itself.",
          400
        );
      }

      let previousFingerprint: string | null = null;
      if (entryType === "file") {
        const current = await this.readStoredOrTemplate(oldPath);
        if (!current.exists) {
          throw new FileOperationError(
            "FILE_NOT_FOUND",
            `File "${oldPath}" was not found.`,
            404
          );
        }
        previousFingerprint = await computeContentFingerprint(current.content);
        assertExpectedFingerprint({
          path: oldPath,
          actualFingerprint: previousFingerprint,
          expectedFingerprint: options?.expectedFingerprint,
        });
      }

      const nextTree = await prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        });
        if (!project) {
          throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
        }

        const currentTree = asTree(project.fileTree);
        if (currentTree.some((n) => n.path === newPath)) {
          throw new FileOperationError(
            "FILE_ALREADY_EXISTS",
            `Target path "${newPath}" already exists.`,
            409
          );
        }

        if (entryType === "file") {
          const existing = await tx.projectFile.findUnique({
            where: {
              projectId_path: { projectId: this.project.id, path: oldPath },
            },
          });

          if (existing) {
            await tx.projectFile.update({
              where: { id: existing.id },
              data: { path: newPath },
            });
          } else {
            const fallback =
              getTemplateFileContent(
                this.project.template,
                oldPath,
                this.project.name
              ) ?? "";
            await tx.projectFile.create({
              data: {
                projectId: this.project.id,
                path: newPath,
                content: fallback,
                size: getUtf8ByteLength(fallback),
              },
            });
          }
        } else {
          const prefix = `${oldPath}/`;
          const children = await tx.projectFile.findMany({
            where: {
              projectId: this.project.id,
              path: { startsWith: prefix },
            },
          });
          for (const child of children) {
            const nextChildPath = `${newPath}/${child.path.slice(prefix.length)}`;
            await tx.projectFile.update({
              where: { id: child.id },
              data: { path: nextChildPath },
            });
          }
        }

        const updatedTree = renamePathInTree(
          currentTree,
          oldPath,
          newPath,
          entryType
        );
        await tx.project.update({
          where: { id: this.project.id },
          data: {
            fileTree: updatedTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
        return updatedTree;
      });

      this.project.fileTree = nextTree;

      return {
        success: true,
        operation: entryType === "dir" ? "rename_directory" : "rename_file",
        source: "created",
        path: oldPath,
        newPath,
        previousVersion: previousFingerprint,
        currentVersion: previousFingerprint,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        fileTree: nextTree,
        data: { oldPath, newPath },
      };
    } catch (error) {
      return fail(
        entryType === "dir" ? "rename_directory" : "rename_file",
        rawOldPath,
        error,
        rawNewPath
      );
    }
  }

  async createDirectory(
    rawPath: string
  ): Promise<FileOperationResult<{ createdPath: string }>> {
    try {
      const dirPath = assertFileOperationSecurity(rawPath, { entryType: "dir" });

      const nextTree = await prisma.$transaction(async (tx) => {
        const project = await tx.project.findFirst({
          where: { id: this.project.id, userId: this.project.userId },
          select: { fileTree: true },
        });
        if (!project) {
          throw new FileOperationError("FILE_NOT_FOUND", "Project not found.", 404);
        }
        const currentTree = asTree(project.fileTree);
        if (currentTree.some((n) => n.path === dirPath)) {
          throw new FileOperationError(
            "FILE_ALREADY_EXISTS",
            `Directory "${dirPath}" already exists.`,
            409
          );
        }
        const updatedTree = ensurePathInTree(currentTree, dirPath, "dir");
        await tx.project.update({
          where: { id: this.project.id },
          data: {
            fileTree: updatedTree as unknown as Prisma.InputJsonValue,
            lastOpenedAt: new Date(),
          },
        });
        return updatedTree;
      });

      this.project.fileTree = nextTree;

      return {
        success: true,
        operation: "create_directory",
        source: "created",
        path: dirPath,
        changed: true,
        verified: true,
        timestamp: nowIso(),
        fileTree: nextTree,
        data: { createdPath: dirPath },
      };
    } catch (error) {
      return fail("create_directory", rawPath, error);
    }
  }
}
