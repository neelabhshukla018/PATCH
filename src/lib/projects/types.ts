import type {
  FileTreeNode,
  ProjectDTO,
  ProjectSourceType,
  ProjectTemplateId,
} from "@/lib/project-types";

/**
 * Normalized Stage 1 project source identifiers.
 * Maps 1:1 with Prisma's ProjectSource enum ("LOCAL" | "CREATED" | "GITHUB").
 */
export type ProjectSource = "local" | "created" | "github";

export type ProjectStatus =
  | "active"
  | "needs_reconnect"
  | "disconnected"
  | "archived";

export type ProjectExecutionEnvironment =
  | "browser-only"
  | "database-virtual"
  | "github-api"
  | "local-runtime";

/**
 * Honest capability contract describing what an adapter/environment
 * can genuinely execute right now. Never mark planned features as true.
 */
export interface ProjectCapabilities {
  readFiles: boolean;
  writeFiles: boolean;
  createFiles: boolean;
  deleteFiles: boolean;
  renameFiles: boolean;
  searchCode: boolean;
  executeCommands: boolean;
  runTests: boolean;
  gitOperations: boolean;
}

/**
 * Describes where project files actually live and any limitations
 * compared to a full local filesystem runtime.
 */
export interface ProjectRuntimeInfo {
  environment: ProjectExecutionEnvironment;
  localFilesystemBacked: boolean;
  hasLocalRuntime: boolean;
  /**
   * For PATCH-created projects stored in the database before a local runtime
   * is attached, these reflect the database-backed starter file store
   * separately from real filesystem capabilities.
   */
  virtualStorage?: {
    readFiles: boolean;
    writeFiles: boolean;
    createFiles: boolean;
    deleteFiles: boolean;
  };
  limitations: string[];
  notes: string[];
}

export type ProjectReference =
  | {
      source: "local";
      /** Folder name only; browser APIs do not expose full OS paths. */
      rootFolderName: string;
      /** Browser handle persistence is local to the user's browser (IndexedDB). */
      browserHandleOnly: true;
    }
  | {
      source: "created";
      template: ProjectTemplateId | string | null;
      /** True only when backed by a real local workspace directory. */
      localDirectoryCreated: boolean;
      storageBackend: "database-virtual" | "local-runtime";
    }
  | {
      source: "github";
      repoId: string | null;
      owner: string;
      repo: string;
      url: string | null;
      visibility: string | null;
      installationDbId: string | null;
      installationConnected: boolean;
      defaultBranch: string | null;
      selectedBranch: string | null;
    };

export interface ProjectMetadata {
  projectId: string;
  userId: string;
  name: string;
  description: string | null;
  source: ProjectSource;
  status: ProjectStatus;
  reference: ProjectReference;
  defaultBranch: string | null;
  selectedBranch: string | null;
  primaryLanguage: string | null;
  languages: Record<string, number>;
  frameworks: string[];
  framework: string | null;
  packageManager: string | null;
  overview: string | null;
  runtime: ProjectRuntimeInfo;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectStructure {
  projectId: string;
  source: ProjectSource;
  fileTree: FileTreeNode[];
  configFiles: string[];
  totalFiles: number;
  totalDirs: number;
  rootEntries: number;
  truncated: boolean;
}

/**
 * Canonical Stage 1 project session shared across all three entry points
 * and returned to the workspace regardless of source.
 */
export interface UnifiedProjectSession {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  source: ProjectSource;
  status: ProjectStatus;
  reference: ProjectReference;
  defaultBranch: string | null;
  selectedBranch: string | null;
  languages: Record<string, number>;
  primaryLanguage: string | null;
  frameworks: string[];
  framework: string | null;
  packageManager: string | null;
  structure: ProjectStructure;
  capabilities: ProjectCapabilities;
  runtime: ProjectRuntimeInfo;
  overview: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Backwards-compatible DTO for existing UI components. */
  legacyProject: ProjectDTO;
}

/**
 * Summary returned when listing a user's projects without shipping full trees
 * unless requested.
 */
export interface ProjectSessionSummary {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  source: ProjectSource;
  status: ProjectStatus;
  reference: ProjectReference;
  defaultBranch: string | null;
  selectedBranch: string | null;
  primaryLanguage: string | null;
  frameworks: string[];
  framework: string | null;
  packageManager: string | null;
  capabilities: ProjectCapabilities;
  runtime: ProjectRuntimeInfo;
  totalFiles: number;
  totalDirs: number;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Input contract for project adapters. Callers must always pass the
 * server-verified userId (never trust ownership values from the browser).
 */
export interface ProjectAdapterContext {
  userId: string;
}

/**
 * Consistent adapter interface implemented by Local, Created, and GitHub
 * project adapters. Future stages can extend this with file I/O, search,
 * command execution, diffs, and git operations without changing callers.
 */
export interface ProjectAdapter {
  readonly source: ProjectSource;
  getMetadata(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectMetadata>;
  getStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure>;
  /**
   * Optional explicit refresh against the adapter's authoritative source
   * (database files for Created projects, GitHub API for GitHub projects).
   */
  refreshStructure?(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure>;
  getCapabilities(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectCapabilities>;
  getRuntimeInfo(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectRuntimeInfo>;
}

/**
 * Future-facing contract for an external local agent/runtime daemon.
 * Intentionally unimplemented in Stage 1.
 */
export interface LocalRuntimeDescriptor {
  runtimeId: string;
  connected: boolean;
  workspaceRootAvailable: boolean;
  supportsCommandExecution: boolean;
  supportsFilesystemWrites: boolean;
  supportsGitOperations: boolean;
}

export interface CreateLocalProjectSessionInput {
  source: "local";
  name: string;
  description?: string | null;
  localFolderName: string;
  primaryLanguage?: string | null;
  languages?: Record<string, number> | null;
  framework?: string | null;
  packageManager?: string | null;
  configFiles?: string[];
  fileTree?: FileTreeNode[];
  /** If true, returns existing session for same folder instead of erroring. */
  reuseExisting?: boolean;
}

export interface CreateCreatedProjectSessionInput {
  source: "created";
  name: string;
  description?: string | null;
  template: ProjectTemplateId;
}

export interface CreateGitHubProjectSessionInput {
  source: "github";
  installationDbId: string;
  repoId: number;
  owner: string;
  repo: string;
  branch?: string;
  /** If true, returns existing session for same repo instead of 409 error. */
  reuseExisting?: boolean;
}

export type CreateProjectSessionInput =
  | CreateLocalProjectSessionInput
  | CreateCreatedProjectSessionInput
  | CreateGitHubProjectSessionInput;

export interface UpdateProjectSessionInput {
  name?: string;
  description?: string | null;
  selectedBranch?: string | null;
  touchLastOpened?: boolean;
}

export class ProjectSessionError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = "PROJECT_SESSION_ERROR",
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "ProjectSessionError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function fromDbProjectSource(source: ProjectSourceType): ProjectSource {
  switch (source) {
    case "LOCAL":
      return "local";
    case "CREATED":
      return "created";
    case "GITHUB":
      return "github";
  }
}

export function toDbProjectSource(source: ProjectSource): ProjectSourceType {
  switch (source) {
    case "local":
      return "LOCAL";
    case "created":
      return "CREATED";
    case "github":
      return "GITHUB";
  }
}

export function createEmptyCapabilities(): ProjectCapabilities {
  return {
    readFiles: false,
    writeFiles: false,
    createFiles: false,
    deleteFiles: false,
    renameFiles: false,
    searchCode: false,
    executeCommands: false,
    runTests: false,
    gitOperations: false,
  };
}
