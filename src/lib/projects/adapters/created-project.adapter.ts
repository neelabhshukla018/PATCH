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

export function buildCreatedReference(
  project: ProjectWithInstallation
): ProjectReference {
  return {
    source: "created",
    template: project.template,
    localDirectoryCreated: false,
    storageBackend: "database-virtual",
  };
}

export function getCreatedCapabilities(): ProjectCapabilities {
  // Without a local runtime daemon attached, a PATCH-created project is stored
  // as virtual database records (project_files), NOT a real local filesystem
  // directory. Therefore filesystem write/create/delete/rename, search,
  // command execution, tests, and git operations are honestly reported false.
  return {
    ...createEmptyCapabilities(),
    readFiles: true,
  };
}

export function getCreatedRuntimeInfo(): ProjectRuntimeInfo {
  return {
    environment: "database-virtual",
    localFilesystemBacked: false,
    hasLocalRuntime: false,
    virtualStorage: {
      readFiles: true,
      writeFiles: true,
      createFiles: true,
      deleteFiles: true,
    },
    limitations: [
      "No real local directory has been created on disk — starter files are stored in the PATCH database.",
      "Local filesystem write access, command execution, tests, and git operations require a future local runtime.",
    ],
    notes: [
      "Starter template files can be previewed and edited inside the PATCH workspace virtual file store.",
      "Use Sync to Local Folder in the workspace to export the snapshot to a real folder on your computer.",
    ],
  };
}

export function getCreatedProjectStatus(): ProjectStatus {
  return "active";
}

function assertCreatedSource(project: ProjectWithInstallation): void {
  if (project.source !== "CREATED") {
    throw new ProjectSessionError(
      "Project does not belong to the created-project adapter.",
      400,
      "ADAPTER_SOURCE_MISMATCH"
    );
  }
}

export class CreatedProjectAdapter implements ProjectAdapter {
  readonly source = "created" as const;

  async getMetadata(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectMetadata> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertCreatedSource(project);
    return buildMetadataFromProject({
      project,
      status: getCreatedProjectStatus(),
      reference: buildCreatedReference(project),
      runtime: getCreatedRuntimeInfo(),
    });
  }

  async getStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertCreatedSource(project);
    return buildStructureFromProject(project);
  }

  async getCapabilities(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectCapabilities> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertCreatedSource(project);
    return getCreatedCapabilities();
  }

  async getRuntimeInfo(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectRuntimeInfo> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertCreatedSource(project);
    return getCreatedRuntimeInfo();
  }
}
