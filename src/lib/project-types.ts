export type ProjectSourceType = "GITHUB" | "LOCAL" | "CREATED";

export type ProjectTemplateId =
  | "empty"
  | "nextjs"
  | "react-vite"
  | "nodejs"
  | "python";

export interface FileTreeNode {
  path: string;
  name: string;
  type: "file" | "dir";
  size?: number;
}

export interface ProjectDTO {
  id: string;
  name: string;
  description: string | null;
  source: ProjectSourceType;
  repoOwner: string | null;
  repoName: string | null;
  repoUrl: string | null;
  repoVisibility: string | null;
  defaultBranch: string | null;
  selectedBranch: string | null;
  primaryLanguage: string | null;
  languages: Record<string, number> | null;
  framework: string | null;
  packageManager: string | null;
  template: string | null;
  localFolderName: string | null;
  configFiles: string[] | null;
  fileTree: FileTreeNode[] | null;
  codebaseOverview: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubInstallationDTO {
  id: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  accountAvatarUrl: string | null;
  repositorySelection: string;
  permissions: Record<string, string> | null;
  createdAt: string;
  updatedAt: string;
}

export interface GitHubStatusDTO {
  configured: boolean;
  appSlug: string | null;
  installUrl: string | null;
  requiredPermissions: {
    name: string;
    access: string;
    reason: string;
  }[];
  installations: GitHubInstallationDTO[];
}

export interface GitHubRepositoryDTO {
  id: number;
  installationDbId: string;
  name: string;
  fullName: string;
  owner: string;
  description: string | null;
  private: boolean;
  visibility: string;
  language: string | null;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
  alreadyImported: boolean;
  importedProjectId: string | null;
}

export interface GitHubBranchDTO {
  name: string;
  protected: boolean;
  commitSha: string;
}
