import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  buildMetadataFromProject,
  buildStructureFromProject,
  extractConfigFiles,
  extractFileTree,
  loadOwnedProject,
  type ProjectWithInstallation,
} from "@/lib/projects/adapters/adapter-helpers";
import {
  computeTreeStats,
  reconcileCreatedProjectTree,
} from "@/lib/projects/explorer-sync";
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
      "No real local directory has been created on disk — source files are stored in the PATCH database.",
      "node_modules and generated build outputs are never persisted in the database; execution uses an isolated temporary workspace.",
      "Process-level temp isolation is not a container VM and is not intended for untrusted multi-tenant workloads.",
    ],
    notes: [
      "Starter template files are persisted in ProjectFile and can be previewed and edited inside the PATCH workspace.",
      "Dependencies can be installed into a hash-keyed local cache via approved bare `npm install` / `npm ci` with `--ignore-scripts`.",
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

  async refreshStructure(
    projectId: string,
    context: ProjectAdapterContext
  ): Promise<ProjectStructure> {
    const project = await loadOwnedProject(projectId, context.userId);
    assertCreatedSource(project);

    const dbFiles = await prisma.projectFile.findMany({
      where: { projectId: project.id },
      select: { path: true, size: true, updatedAt: true },
      orderBy: { path: "asc" },
    });

    const cachedTree = extractFileTree(project);
    const { fileTree, truncated } = reconcileCreatedProjectTree(
      cachedTree,
      dbFiles,
      { maxEntries: 1000 }
    );

    // Keep cached Project.fileTree synchronized with authoritative ProjectFile rows
    // so subsequent metadata/overview loads also reflect the refreshed state.
    const cachedSerialized = JSON.stringify(cachedTree);
    const refreshedSerialized = JSON.stringify(fileTree);
    if (cachedSerialized !== refreshedSerialized) {
      await prisma.project.updateMany({
        where: {
          id: project.id,
          userId: context.userId,
          source: "CREATED",
        },
        data: {
          fileTree: fileTree as unknown as Prisma.InputJsonValue,
        },
      });
    }

    const stats = computeTreeStats(fileTree);
    return {
      projectId: project.id,
      source: "created",
      fileTree,
      configFiles: extractConfigFiles(project),
      totalFiles: stats.totalFiles,
      totalDirs: stats.totalDirs,
      rootEntries: stats.rootEntries,
      truncated,
    };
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
