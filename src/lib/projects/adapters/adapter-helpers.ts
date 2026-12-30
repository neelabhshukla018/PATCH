import "server-only";
import { prisma } from "@/lib/prisma";
import type { Project, GitHubInstallation } from "@/generated/prisma/client";
import type { FileTreeNode } from "@/lib/project-types";
import { detectFrameworksFromFiles } from "@/lib/projects/detection";
import type {
  ProjectMetadata,
  ProjectReference,
  ProjectRuntimeInfo,
  ProjectStatus,
  ProjectStructure,
} from "@/lib/projects/types";
import {
  ProjectSessionError,
  fromDbProjectSource,
} from "@/lib/projects/types";

export type ProjectWithInstallation = Project & {
  githubInstallation: GitHubInstallation | null;
};

export async function loadOwnedProject(
  projectId: string,
  userId: string
): Promise<ProjectWithInstallation> {
  if (!userId) {
    throw new ProjectSessionError(
      "Authentication required.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
    include: {
      githubInstallation: true,
    },
  });

  if (!project) {
    throw new ProjectSessionError("Project not found.", 404, "PROJECT_NOT_FOUND");
  }

  return project;
}

export function extractFileTree(project: Project): FileTreeNode[] {
  return Array.isArray(project.fileTree)
    ? (project.fileTree as unknown as FileTreeNode[])
    : [];
}

export function extractConfigFiles(project: Project): string[] {
  return Array.isArray(project.configFiles)
    ? (project.configFiles as unknown as string[])
    : [];
}

export function extractLanguages(project: Project): Record<string, number> {
  if (
    project.languages &&
    typeof project.languages === "object" &&
    !Array.isArray(project.languages)
  ) {
    return project.languages as Record<string, number>;
  }
  return {};
}

export function buildStructureFromProject(
  project: Project,
  options?: { truncated?: boolean }
): ProjectStructure {
  const fileTree = extractFileTree(project);
  const configFiles = extractConfigFiles(project);

  let totalFiles = 0;
  let totalDirs = 0;
  let rootEntries = 0;

  for (const node of fileTree) {
    if (node.type === "dir") totalDirs += 1;
    else totalFiles += 1;
    if (!node.path.includes("/")) rootEntries += 1;
  }

  const source = fromDbProjectSource(project.source);
  const defaultLimit = source === "github" ? 500 : 1000;

  return {
    projectId: project.id,
    source,
    fileTree,
    configFiles,
    totalFiles,
    totalDirs,
    rootEntries,
    truncated: options?.truncated ?? fileTree.length >= defaultLimit,
  };
}

export function extractFrameworks(project: Project): string[] {
  const fileTree = extractFileTree(project);
  const detected = detectFrameworksFromFiles(
    fileTree.filter((node) => node.type === "file").map((node) => node.path)
  );

  if (project.framework && !detected.includes(project.framework)) {
    return [project.framework, ...detected];
  }

  return detected;
}

export function buildMetadataFromProject(params: {
  project: ProjectWithInstallation;
  status: ProjectStatus;
  reference: ProjectReference;
  runtime: ProjectRuntimeInfo;
}): ProjectMetadata {
  const { project, status, reference, runtime } = params;
  const source = fromDbProjectSource(project.source);
  const languages = extractLanguages(project);
  const frameworks = extractFrameworks(project);

  return {
    projectId: project.id,
    userId: project.userId,
    name: project.name,
    description: project.description,
    source,
    status,
    reference,
    defaultBranch: project.defaultBranch,
    selectedBranch: project.selectedBranch,
    primaryLanguage: project.primaryLanguage,
    languages,
    frameworks,
    framework: project.framework ?? frameworks[0] ?? null,
    packageManager: project.packageManager,
    overview: project.codebaseOverview,
    runtime,
    lastOpenedAt: project.lastOpenedAt
      ? project.lastOpenedAt.toISOString()
      : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}
