import type { ProjectSource } from "@/lib/projects/types";
import type { FileTreeNode } from "@/lib/project-types";

export const MAX_FILE_OPERATION_BYTES = 512 * 1024; // 512 KB inline limit
export const MAX_BACKUP_CONTENT_BYTES = 256 * 1024; // 256 KB rollback backup limit
export const MAX_TREE_ENTRIES = 1000;
export const MAX_SEARCH_RESULTS = 50;

export type FileOperationName =
  | "read_file"
  | "search_files"
  | "create_file"
  | "edit_file"
  | "delete_file"
  | "rename_file"
  | "create_directory"
  | "rename_directory"
  | "read_directory"
  | "get_file_metadata"
  | "generate_diff"
  | "apply_change"
  | "revert_change";

export type FileOperationErrorCode =
  | "FILE_NOT_FOUND"
  | "FILE_ALREADY_EXISTS"
  | "INVALID_PATH"
  | "PERMISSION_DENIED"
  | "SENSITIVE_FILE_BLOCKED"
  | "SOURCE_DISCONNECTED"
  | "WRITE_NOT_SUPPORTED"
  | "VERSION_CONFLICT"
  | "FILE_TOO_LARGE"
  | "BINARY_FILE"
  | "APPROVAL_REQUIRED"
  | "INVALID_PLAN_CONTEXT"
  | "ROLLBACK_UNAVAILABLE"
  | "OPERATION_CANCELLED"
  | "INTERNAL_ERROR";

export class FileOperationError extends Error {
  readonly code: FileOperationErrorCode;
  readonly status: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: FileOperationErrorCode,
    message: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "FileOperationError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export interface FileMetadata {
  path: string;
  name: string;
  type: "file" | "dir";
  size: number;
  fingerprint: string | null;
  isBinary: boolean;
  truncated: boolean;
  source: ProjectSource;
  storageBackend: "browser-handle" | "database-virtual" | "github-api";
  updatedAt?: string | null;
  sha?: string | null;
}

export interface FileReadData extends FileMetadata {
  content: string;
}

export interface FileSearchMatch {
  path: string;
  line: number;
  excerpt: string;
  matchType: "path" | "content";
}

export interface FileOperationResult<T = unknown> {
  success: boolean;
  operation: FileOperationName;
  source: ProjectSource;
  path: string;
  newPath?: string;
  previousVersion?: string | null;
  currentVersion?: string | null;
  changed: boolean;
  timestamp: string;
  operationId?: string;
  verified?: boolean;
  data?: T;
  fileTree?: FileTreeNode[];
  error?: {
    code: FileOperationErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface FileOperationMutationContext {
  userId: string;
  projectId: string;
  planId?: string;
  taskId?: string;
  expectedFingerprint?: string | null;
  confirmMutation: boolean;
  summary?: string;
}

export interface FileOperationCapabilities {
  source: ProjectSource;
  storageBackend: "browser-handle" | "database-virtual" | "github-api";
  readFiles: boolean;
  searchFiles: boolean;
  createFiles: boolean;
  editFiles: boolean;
  deleteFiles: boolean;
  renameFiles: boolean;
  createDirectory: boolean;
  renameDirectory: boolean;
  readDirectory: boolean;
  rollbackSupported: boolean;
  notes: string[];
  limitations: string[];
}

export interface DirectoryListing {
  path: string;
  entries: FileTreeNode[];
  totalEntries: number;
}

/**
 * Common file-operation interface implemented by each source adapter.
 * Adapters must only execute operations genuinely supported by their runtime
 * and must return structured errors (never fake success) for unsupported ops.
 */
export interface FileOperationAdapter {
  readonly source: ProjectSource;
  getCapabilities(): FileOperationCapabilities;
  readFile(path: string): Promise<FileOperationResult<FileReadData>>;
  getFileMetadata(path: string): Promise<FileOperationResult<FileMetadata>>;
  readDirectory(path?: string): Promise<FileOperationResult<DirectoryListing>>;
  searchFiles(query: string): Promise<FileOperationResult<FileSearchMatch[]>>;
  createFile(
    path: string,
    content: string,
    options?: { expectedAbsent?: boolean }
  ): Promise<FileOperationResult<FileReadData>>;
  editFile(
    path: string,
    content: string,
    options?: { expectedFingerprint?: string | null }
  ): Promise<FileOperationResult<FileReadData>>;
  deleteFile(
    path: string,
    options?: { type?: "file" | "dir"; expectedFingerprint?: string | null }
  ): Promise<FileOperationResult<{ deletedPath: string; previousContent?: string; previousSize?: number }>>;
  renameFile(
    oldPath: string,
    newPath: string,
    options?: { type?: "file" | "dir"; expectedFingerprint?: string | null }
  ): Promise<FileOperationResult<{ oldPath: string; newPath: string }>>;
  createDirectory(path: string): Promise<FileOperationResult<{ createdPath: string }>>;
}

export type FileOperationHistoryStatus =
  | "applied"
  | "failed"
  | "conflict"
  | "rejected"
  | "rolled_back";

export interface DiffStatsDTO {
  addedLines: number;
  removedLines: number;
  modifiedLines: number;
  hunkCount: number;
  isNewFile?: boolean;
  isDeletedFile?: boolean;
  isRename?: boolean;
}

export interface FileOperationHistoryItem {
  id: string;
  projectId: string;
  userId: string;
  source: ProjectSource;
  planId: string | null;
  taskId: string | null;
  operation:
    | "create_file"
    | "edit_file"
    | "delete_file"
    | "rename_file"
    | "create_directory"
    | "rename_directory"
    | "rollback";
  status: FileOperationHistoryStatus;
  path: string;
  newPath: string | null;
  summary: string | null;
  previousFingerprint: string | null;
  newFingerprint: string | null;
  previousSize: number | null;
  newSize: number | null;
  backupTruncated: boolean;
  canRollback: boolean;
  diffStats: DiffStatsDTO | null;
  revertsOperationId: string | null;
  rolledBackAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface OperationActivityEvent {
  id: string;
  operation: FileOperationName;
  path: string;
  newPath?: string;
  status: "pending" | "success" | "conflict" | "error" | "rolled_back";
  message: string;
  timestamp: string;
  operationId?: string;
}

export interface ApprovedPlanFileContext {
  planId: string;
  title: string;
  version: number;
  status: "approved";
  source: ProjectSource;
  capabilities: FileOperationCapabilities;
  tasks: Array<{
    id: string;
    taskKey: string;
    title: string;
    description: string;
    status: string;
    riskLevel: string;
    fileReferences: Array<{
      path: string;
      status: string;
      reason: string;
    }>;
  }>;
}
