import "server-only";
import { prisma } from "@/lib/prisma";
import type { Project, GitHubInstallation } from "@/generated/prisma/client";
import type {
  FileTreeNode,
  GitHubInstallationDTO,
  ProjectDTO,
} from "@/lib/project-types";

export function toProjectDTO(project: Project): ProjectDTO {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    source: project.source,
    repoOwner: project.repoOwner,
    repoName: project.repoName,
    repoUrl: project.repoUrl,
    repoVisibility: project.repoVisibility,
    defaultBranch: project.defaultBranch,
    selectedBranch: project.selectedBranch,
    primaryLanguage: project.primaryLanguage,
    languages: (project.languages as Record<string, number> | null) ?? null,
    framework: project.framework,
    packageManager: project.packageManager,
    template: project.template,
    localFolderName: project.localFolderName,
    configFiles: (project.configFiles as string[] | null) ?? null,
    fileTree: (project.fileTree as FileTreeNode[] | null) ?? null,
    codebaseOverview: project.codebaseOverview,
    lastOpenedAt: project.lastOpenedAt ? project.lastOpenedAt.toISOString() : null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function toGitHubInstallationDTO(
  installation: GitHubInstallation
): GitHubInstallationDTO {
  return {
    id: installation.id,
    installationId: installation.installationId.toString(),
    accountLogin: installation.accountLogin,
    accountType: installation.accountType,
    accountAvatarUrl: installation.accountAvatarUrl,
    repositorySelection: installation.repositorySelection,
    permissions: (installation.permissions as Record<string, string> | null) ?? null,
    createdAt: installation.createdAt.toISOString(),
    updatedAt: installation.updatedAt.toISOString(),
  };
}

export async function listUserProjects(userId: string): Promise<ProjectDTO[]> {
  const projects = await prisma.project.findMany({
    where: { userId },
    orderBy: [{ lastOpenedAt: "desc" }, { updatedAt: "desc" }],
  });
  return projects.map(toProjectDTO);
}

export async function getUserProjectById(
  userId: string,
  projectId: string
): Promise<ProjectDTO | null> {
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId,
    },
  });
  return project ? toProjectDTO(project) : null;
}

export async function listUserGitHubInstallations(
  userId: string
): Promise<GitHubInstallationDTO[]> {
  const installations = await prisma.gitHubInstallation.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return installations.map(toGitHubInstallationDTO);
}
