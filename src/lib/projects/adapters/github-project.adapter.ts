import "server-only";
import {
  buildMetadataFromProject,
  buildStructureFromProject,
  extractConfigFiles,
  loadOwnedProject,
  type ProjectWithInstallation,
} from "@/lib/projects/adapters/adapter-helpers";
import { syncGitHubProjectFileTree } from "@/lib/projects/github-tree-sync";
import type {
  ProjectAdapter,
  ProjectAdapterContext,
  ProjectCapabilities,
  ProjectMetadata,
  ProjectReference,
  ProjectRuntimeInfo,
  ProjectStatus,
  ProjectStructure,
} from "@/lib/projects/types";
import {
  ProjectSessionError,
  createEmptyCapabilities,
} from "@/lib/projects/types";

function isInstallationConnected(project: ProjectWithInstallation): boolean {
  return Boolean(
    project.githubInstallation &&
      project.githubInstallation.userId === project.userId &&
      project.repoOwner &&
      project.repoName &&
      project.selectedBranch
  );
}

export function buildGitHubReference(
  project: ProjectWithInstallation
): ProjectReference {
  return {
    source: "github",
    repoId: project.githubRepoId !== null ? project.githubRepoId.toString() : null,
    owner: project.repoOwner ?? "",
    repo: project.repoName ?? project.name,
    url: project.repoUrl,
    visibility: project.repoVisibility,
    installationDbId: project.githubInstallationId,
    installationConnected: isInstallationConnected(project),
    defaultBranch: project.defaultBranch,
    selectedBranch: project.selectedBranch,
  };
}

export function getGitHubCapabilities(
  connected: boolean
): ProjectCapabilities {
  return {
    ...createEmptyCapabilities(),
    readFiles: connected,
  };
}

export function getGitHubRuntimeInfo(connected: boolean): ProjectRuntimeInfo {
  return {
    environment: "github-api",
    localFilesystemBacked: false,
    hasLocalRuntime: false,
    limitations: connected
      ? [
          "Repository access is strictly read-only via the GitHub App installation (Contents & Metadata).",
          "File writes, code search, terminal commands, test execution, and git operations require a future isolated workspace runtime.",
        ]
      : [
          "The linked GitHub App installation is disconnected or missing required repository metadata.",
          "Reconnect the GitHub App installation to restore read-only file access.",
        ],
    notes: [
      "GitHub installation tokens are generated short-lived on the server and never stored in plaintext or exposed to the browser.",
    ],
  };
}

export function getGitHubProjectStatus(
  project: ProjectWithInstallation
): ProjectStatus {
  return isInstallationConnected(project) ? "active" : "disconnected";
}

function assertGitHubSource(project: ProjectWithInstallation): void {
  if (project.source !== "GITHUB") {
    throw new ProjectSessionError(
      "Project does not belong to the GitHub adapter.",
      400,
      "ADAPTER_SOURCE_MISMATCH"
    );
  }
}

export class GitHubProjectAdapter implements ProjectAdapter {
  readonly source = "github" as const;

  async getMetadata(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectMetadata> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertGitHubSource(project);
    const connected = isInstallationConnected(project);
    return buildMetadataFromProject({
      project,
      status: getGitHubProjectStatus(project),
      reference: buildGitHubReference(project),
      runtime: getGitHubRuntimeInfo(connected),
    });
  }

  async getStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertGitHubSource(project);
    return buildStructureFromProject(project);
  }

  async refreshStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertGitHubSource(project);
    const synced = await syncGitHubProjectFileTree(context.userId, projectId);
    return {
      projectId: synced.projectId,
      source: "github",
      fileTree: synced.fileTree,
      configFiles: extractConfigFiles(project),
      totalFiles: synced.totalFiles,
      totalDirs: synced.totalDirs,
      rootEntries: synced.rootEntries,
      truncated: synced.truncated,
    };
  }

  async getCapabilities(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectCapabilities> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertGitHubSource(project);
    return getGitHubCapabilities(isInstallationConnected(project));
  }

  async getRuntimeInfo(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectRuntimeInfo> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertGitHubSource(project);
    return getGitHubRuntimeInfo(isInstallationConnected(project));
  }
}
