import "server-only";
import {
  buildMetadataFromProject,
  buildStructureFromProject,
  loadOwnedProject,
  type ProjectWithInstallation,
} from "@/lib/projects/adapters/adapter-helpers";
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

export function buildLocalReference(
  project: ProjectWithInstallation
): ProjectReference {
  return {
    source: "local",
    rootFolderName: project.localFolderName || project.name,
    browserHandleOnly: true,
  };
}

export function getLocalServerCapabilities(): ProjectCapabilities {
  // Server-side PATCH cannot read or write the user's browser-selected folder.
  // Browser-only File System Access API capabilities are evaluated separately on
  // the client via getLocalBrowserCapabilities() in local-project-scanner.ts.
  return createEmptyCapabilities();
}

export function getLocalRuntimeInfo(): ProjectRuntimeInfo {
  return {
    environment: "browser-only",
    localFilesystemBacked: false,
    hasLocalRuntime: false,
    limitations: [
      "Folder access is managed solely by your browser's permission model.",
      "The PATCH server cannot directly read, write, or search local files.",
      "Terminal command execution, test runs, and git operations require a future local runtime agent.",
    ],
    notes: [
      "No project files are uploaded automatically during selection.",
      "Sensitive files (.env, private keys, credentials) are excluded.",
    ],
  };
}

export function getLocalProjectStatus(): ProjectStatus {
  // On the server, browser directory handles are ephemeral client-side state.
  // Users must grant/re-verify folder permission inside the browser session.
  return "needs_reconnect";
}

function assertLocalSource(project: ProjectWithInstallation): void {
  if (project.source !== "LOCAL") {
    throw new ProjectSessionError(
      "Project does not belong to the local adapter.",
      400,
      "ADAPTER_SOURCE_MISMATCH"
    );
  }
}

export class LocalProjectAdapter implements ProjectAdapter {
  readonly source = "local" as const;

  async getMetadata(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectMetadata> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertLocalSource(project);
    return buildMetadataFromProject({
      project,
      status: getLocalProjectStatus(),
      reference: buildLocalReference(project),
      runtime: getLocalRuntimeInfo(),
    });
  }

  async getStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertLocalSource(project);
    return buildStructureFromProject(project);
  }

  async refreshStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertLocalSource(project);
    throw new ProjectSessionError(
      "Local projects must be refreshed directly from the browser's connected folder handle.",
      400,
      "LOCAL_REFRESH_BROWSER_ONLY"
    );
  }

  async getCapabilities(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectCapabilities> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertLocalSource(project);
    return getLocalServerCapabilities();
  }

  async getRuntimeInfo(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectRuntimeInfo> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertLocalSource(project);
    return getLocalRuntimeInfo();
  }
}
