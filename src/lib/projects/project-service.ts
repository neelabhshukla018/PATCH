import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { FileTreeNode } from "@/lib/project-types";
import { toProjectDTO } from "@/lib/projects";
import {
  getProjectTemplate,
  getTemplateFileContent,
} from "@/lib/project-templates";
import {
  GitHubApiError,
  inspectGitHubRepository,
  isGitHubAppConfigured,
} from "@/lib/github-app";
import {
  buildMetadataFromProject,
  buildStructureFromProject,
  loadOwnedProject,
  type ProjectWithInstallation,
} from "@/lib/projects/adapters/adapter-helpers";
import {
  buildLocalReference,
  getLocalProjectStatus,
  getLocalRuntimeInfo,
  getLocalServerCapabilities,
} from "@/lib/projects/adapters/local-project.adapter";
import {
  buildCreatedReference,
  getCreatedCapabilities,
  getCreatedProjectStatus,
  getCreatedRuntimeInfo,
} from "@/lib/projects/adapters/created-project.adapter";
import {
  buildGitHubReference,
  getGitHubCapabilities,
  getGitHubProjectStatus,
  getGitHubRuntimeInfo,
} from "@/lib/projects/adapters/github-project.adapter";
import { getProjectAdapter } from "@/lib/projects/project-registry";
import { detectProjectMetadataFromTree } from "@/lib/projects/detection";
import {
  isSafeLocalFolderName,
  isSensitivePath,
  normalizeRelativePath,
} from "@/lib/projects/security";
import type {
  CreateProjectSessionInput,
  ProjectCapabilities,
  ProjectRuntimeInfo,
  ProjectSessionSummary,
  ProjectStructure,
  UnifiedProjectSession,
  UpdateProjectSessionInput,
} from "@/lib/projects/types";
import {
  ProjectSessionError,
  fromDbProjectSource,
} from "@/lib/projects/types";

const uuidSchema = z.string().uuid();

function assertValidProjectId(projectId: string): void {
  if (!uuidSchema.safeParse(projectId).success) {
    throw new ProjectSessionError("Project not found.", 404, "PROJECT_NOT_FOUND");
  }
}

function sanitizeIncomingFileTree(rawTree: FileTreeNode[] | undefined): FileTreeNode[] {
  if (!Array.isArray(rawTree)) return [];
  const sanitized: FileTreeNode[] = [];

  for (const node of rawTree.slice(0, 1000)) {
    const cleanPath = normalizeRelativePath(node.path);
    if (!cleanPath) continue;
    if (isSensitivePath(cleanPath)) continue;
    const cleanName = cleanPath.split("/").pop() || cleanPath;
    sanitized.push({
      path: cleanPath,
      name: cleanName,
      type: node.type === "dir" ? "dir" : "file",
      ...(node.size !== undefined && Number.isFinite(node.size) && node.size >= 0
        ? { size: Math.floor(node.size) }
        : {}),
    });
  }

  return sanitized;
}

function sanitizeConfigFiles(configFiles: string[] | undefined): string[] {
  if (!Array.isArray(configFiles)) return [];
  const seen = new Set<string>();
  for (const raw of configFiles.slice(0, 100)) {
    const clean = normalizeRelativePath(raw);
    if (!clean || isSensitivePath(clean)) continue;
    seen.add(clean);
  }
  return Array.from(seen).sort();
}

export function toUnifiedProjectSession(
  project: ProjectWithInstallation
): UnifiedProjectSession {
  const source = fromDbProjectSource(project.source);

  let status;
  let reference;
  let runtime: ProjectRuntimeInfo;
  let capabilities: ProjectCapabilities;

  if (source === "local") {
    status = getLocalProjectStatus();
    reference = buildLocalReference(project);
    runtime = getLocalRuntimeInfo();
    capabilities = getLocalServerCapabilities();
  } else if (source === "created") {
    status = getCreatedProjectStatus();
    reference = buildCreatedReference(project);
    runtime = getCreatedRuntimeInfo();
    capabilities = getCreatedCapabilities();
  } else {
    const ref = buildGitHubReference(project);
    const connected = ref.source === "github" && ref.installationConnected;
    status = getGitHubProjectStatus(project);
    reference = ref;
    runtime = getGitHubRuntimeInfo(connected);
    capabilities = getGitHubCapabilities(connected);
  }

  const metadata = buildMetadataFromProject({
    project,
    status,
    reference,
    runtime,
  });
  const structure = buildStructureFromProject(project);

  return {
    id: metadata.projectId,
    userId: metadata.userId,
    name: metadata.name,
    description: metadata.description,
    source: metadata.source,
    status: metadata.status,
    reference: metadata.reference,
    defaultBranch: metadata.defaultBranch,
    selectedBranch: metadata.selectedBranch,
    languages: metadata.languages,
    primaryLanguage: metadata.primaryLanguage,
    frameworks: metadata.frameworks,
    framework: metadata.framework,
    packageManager: metadata.packageManager,
    structure,
    capabilities,
    runtime: metadata.runtime,
    overview: metadata.overview,
    lastOpenedAt: metadata.lastOpenedAt,
    createdAt: metadata.createdAt,
    updatedAt: metadata.updatedAt,
    legacyProject: toProjectDTO(project),
  };
}

export function toProjectSessionSummary(
  project: ProjectWithInstallation
): ProjectSessionSummary {
  const session = toUnifiedProjectSession(project);
  return {
    id: session.id,
    userId: session.userId,
    name: session.name,
    description: session.description,
    source: session.source,
    status: session.status,
    reference: session.reference,
    defaultBranch: session.defaultBranch,
    selectedBranch: session.selectedBranch,
    primaryLanguage: session.primaryLanguage,
    frameworks: session.frameworks,
    framework: session.framework,
    packageManager: session.packageManager,
    capabilities: session.capabilities,
    runtime: session.runtime,
    totalFiles: session.structure.totalFiles,
    totalDirs: session.structure.totalDirs,
    lastOpenedAt: session.lastOpenedAt,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
  };
}

export async function validateProjectOwnership(
  userId: string,
  projectId: string
): Promise<ProjectWithInstallation> {
  if (!userId) {
    throw new ProjectSessionError(
      "Authentication required.",
      401,
      "UNAUTHENTICATED"
    );
  }
  assertValidProjectId(projectId);
  return loadOwnedProject(projectId, userId);
}

export async function listProjectSessions(
  userId: string
): Promise<UnifiedProjectSession[]> {
  if (!userId) {
    throw new ProjectSessionError(
      "Authentication required.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const projects = await prisma.project.findMany({
    where: { userId },
    include: { githubInstallation: true },
    orderBy: [{ lastOpenedAt: "desc" }, { updatedAt: "desc" }],
  });

  return projects.map(toUnifiedProjectSession);
}

export async function getProjectSession(
  userId: string,
  projectId: string
): Promise<UnifiedProjectSession> {
  const project = await validateProjectOwnership(userId, projectId);
  return toUnifiedProjectSession(project);
}

export async function getProjectSessionStructure(
  userId: string,
  projectId: string
): Promise<ProjectStructure> {
  const project = await validateProjectOwnership(userId, projectId);
  const adapter = getProjectAdapter(fromDbProjectSource(project.source));
  return adapter.getStructure(project.id, { userId });
}

export async function refreshProjectSessionStructure(
  userId: string,
  projectId: string
): Promise<ProjectStructure> {
  const project = await validateProjectOwnership(userId, projectId);
  const adapter = getProjectAdapter(fromDbProjectSource(project.source));
  if (typeof adapter.refreshStructure === "function") {
    return adapter.refreshStructure(project.id, { userId });
  }
  return adapter.getStructure(project.id, { userId });
}

export async function getProjectSessionCapabilities(
  userId: string,
  projectId: string
): Promise<{
  projectId: string;
  source: ReturnType<typeof fromDbProjectSource>;
  capabilities: ProjectCapabilities;
  runtime: ProjectRuntimeInfo;
}> {
  const project = await validateProjectOwnership(userId, projectId);
  const source = fromDbProjectSource(project.source);
  const adapter = getProjectAdapter(source);
  const [capabilities, runtime] = await Promise.all([
    adapter.getCapabilities(project.id, { userId }),
    adapter.getRuntimeInfo(project.id, { userId }),
  ]);

  return {
    projectId: project.id,
    source,
    capabilities,
    runtime,
  };
}

export interface CreateProjectSessionResult {
  session: UnifiedProjectSession;
  reused: boolean;
}

export async function createProjectSession(
  userId: string,
  input: CreateProjectSessionInput
): Promise<CreateProjectSessionResult> {
  if (!userId) {
    throw new ProjectSessionError(
      "Authentication required.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const now = new Date();

  if (input.source === "created") {
    const templateDef = getProjectTemplate(input.template);
    if (!templateDef) {
      throw new ProjectSessionError(
        "Selected template is not available.",
        400,
        "INVALID_TEMPLATE"
      );
    }

    const seedFiles = templateDef.fileTree
      .filter((node) => node.type === "file")
      .map((node) => {
        const content = getTemplateFileContent(
          templateDef.id,
          node.path,
          input.name
        );
        if (content === null) {
          throw new ProjectSessionError(
            `Template "${templateDef.id}" is missing starter content for "${node.path}".`,
            500,
            "TEMPLATE_INITIALIZATION_FAILED"
          );
        }
        return {
          path: node.path,
          content,
          size: Buffer.byteLength(content, "utf8"),
        };
      });

    const enrichedTree: FileTreeNode[] = templateDef.fileTree.map((node) => {
      if (node.type !== "file") return node;
      const seeded = seedFiles.find((f) => f.path === node.path);
      return seeded ? { ...node, size: seeded.size } : node;
    });

    const project = await prisma.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          userId,
          name: input.name,
          description: input.description ?? null,
          source: "CREATED",
          template: templateDef.id,
          primaryLanguage: templateDef.primaryLanguage,
          framework: templateDef.framework,
          packageManager: templateDef.packageManager,
          configFiles: templateDef.configFiles as unknown as Prisma.InputJsonValue,
          fileTree: enrichedTree as unknown as Prisma.InputJsonValue,
          codebaseOverview: `${templateDef.overviewSummary} (Stored in PATCH database; no local directory created.)`,
          lastOpenedAt: now,
        },
        include: { githubInstallation: true },
      });

      if (seedFiles.length > 0) {
        await tx.projectFile.createMany({
          data: seedFiles.map((file) => ({
            projectId: created.id,
            path: file.path,
            content: file.content,
            size: file.size,
          })),
          skipDuplicates: true,
        });
      }

      return created;
    });

    return {
      session: toUnifiedProjectSession(project),
      reused: false,
    };
  }

  if (input.source === "local") {
    if (!isSafeLocalFolderName(input.localFolderName)) {
      throw new ProjectSessionError(
        "Invalid local folder reference.",
        400,
        "INVALID_LOCAL_FOLDER"
      );
    }

    const sanitizedTree = sanitizeIncomingFileTree(input.fileTree);
    const sanitizedConfigs = sanitizeConfigFiles(input.configFiles);

    // Server-side re-detection guarantees frameworks/languages/package manager
    // are derived from real file structure rather than trusting arbitrary input.
    const detected = detectProjectMetadataFromTree(sanitizedTree);
    const primaryLanguage =
      detected.primaryLanguage ?? input.primaryLanguage ?? null;
    const languages =
      Object.keys(detected.languages).length > 0
        ? detected.languages
        : input.languages ?? {};
    const framework = detected.framework ?? input.framework ?? null;
    const packageManager =
      detected.packageManager ?? input.packageManager ?? null;
    const configFiles =
      sanitizedConfigs.length > 0 ? sanitizedConfigs : detected.configFiles;

    const stackSummary = [framework, primaryLanguage, packageManager]
      .filter(Boolean)
      .join(" · ");

    const overviewText = stackSummary
      ? `${input.localFolderName} — ${stackSummary} project linked via browser folder picker (no files uploaded).`
      : `${input.localFolderName} linked via browser folder picker (no files uploaded).`;

    // Prevent duplicate project sessions when the user re-selects the same folder.
    const existingLocal = await prisma.project.findFirst({
      where: {
        userId,
        source: "LOCAL",
        localFolderName: input.localFolderName,
      },
      include: { githubInstallation: true },
    });

    if (existingLocal) {
      if (input.reuseExisting === false) {
        throw new ProjectSessionError(
          `Local project "${input.localFolderName}" is already in your workspace.`,
          409,
          "DUPLICATE_PROJECT",
          { existingProjectId: existingLocal.id }
        );
      }

      const updated = await prisma.project.update({
        where: { id: existingLocal.id },
        data: {
          name: input.name || existingLocal.name,
          description:
            input.description !== undefined
              ? input.description
              : existingLocal.description,
          primaryLanguage,
          languages: languages as unknown as Prisma.InputJsonValue,
          framework,
          packageManager,
          configFiles: configFiles as unknown as Prisma.InputJsonValue,
          fileTree: sanitizedTree as unknown as Prisma.InputJsonValue,
          codebaseOverview: overviewText,
          lastOpenedAt: now,
        },
        include: { githubInstallation: true },
      });

      return {
        session: toUnifiedProjectSession(updated),
        reused: true,
      };
    }

    const project = await prisma.project.create({
      data: {
        userId,
        name: input.name,
        description: input.description ?? null,
        source: "LOCAL",
        localFolderName: input.localFolderName,
        primaryLanguage,
        languages: languages as unknown as Prisma.InputJsonValue,
        framework,
        packageManager,
        configFiles: configFiles as unknown as Prisma.InputJsonValue,
        fileTree: sanitizedTree as unknown as Prisma.InputJsonValue,
        codebaseOverview: overviewText,
        lastOpenedAt: now,
      },
      include: { githubInstallation: true },
    });

    return {
      session: toUnifiedProjectSession(project),
      reused: false,
    };
  }

  // GitHub source
  if (!isGitHubAppConfigured()) {
    throw new ProjectSessionError(
      "GitHub App repository access is not configured in this environment.",
      503,
      "GITHUB_APP_NOT_CONFIGURED"
    );
  }

  const installation = await prisma.gitHubInstallation.findFirst({
    where: {
      id: input.installationDbId,
      userId,
    },
  });

  if (!installation) {
    throw new ProjectSessionError(
      "GitHub installation not found for your account.",
      404,
      "GITHUB_INSTALLATION_NOT_FOUND"
    );
  }

  const existingGitHub = await prisma.project.findFirst({
    where: {
      userId,
      githubRepoId: BigInt(input.repoId),
    },
    include: { githubInstallation: true },
  });

  if (existingGitHub) {
    if (input.reuseExisting) {
      const touched = await prisma.project.update({
        where: { id: existingGitHub.id },
        data: { lastOpenedAt: now },
        include: { githubInstallation: true },
      });
      return {
        session: toUnifiedProjectSession(touched),
        reused: true,
      };
    }

    throw new ProjectSessionError(
      `"${existingGitHub.name}" has already been imported into your workspace.`,
      409,
      "DUPLICATE_PROJECT",
      { existingProjectId: existingGitHub.id }
    );
  }

  let snapshot;
  try {
    snapshot = await inspectGitHubRepository({
      installationId: installation.installationId,
      owner: input.owner,
      repo: input.repo,
      branch: input.branch,
    });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      throw new ProjectSessionError(
        error.message,
        error.status >= 400 && error.status < 600 ? error.status : 502,
        error.code
      );
    }
    throw error;
  }

  const project = await prisma.project.create({
    data: {
      userId,
      name: snapshot.repo.name,
      description: snapshot.repo.description,
      source: "GITHUB",
      githubRepoId: BigInt(snapshot.repo.id),
      repoOwner: snapshot.repo.owner.login,
      repoName: snapshot.repo.name,
      repoUrl: snapshot.repo.html_url,
      repoVisibility:
        snapshot.repo.visibility ||
        (snapshot.repo.private ? "private" : "public"),
      defaultBranch: snapshot.repo.default_branch,
      selectedBranch: snapshot.selectedBranch,
      githubInstallationId: installation.id,
      primaryLanguage: snapshot.primaryLanguage,
      languages: snapshot.languages as unknown as Prisma.InputJsonValue,
      framework: snapshot.framework,
      packageManager: snapshot.packageManager,
      configFiles: snapshot.configFiles as unknown as Prisma.InputJsonValue,
      fileTree: snapshot.fileTree as unknown as Prisma.InputJsonValue,
      codebaseOverview: snapshot.codebaseOverview,
      lastOpenedAt: now,
    },
    include: { githubInstallation: true },
  });

  return {
    session: toUnifiedProjectSession(project),
    reused: false,
  };
}

export async function updateProjectSession(
  userId: string,
  projectId: string,
  input: UpdateProjectSessionInput
): Promise<UnifiedProjectSession> {
  const existing = await validateProjectOwnership(userId, projectId);

  const canUpdateBranch =
    existing.source === "GITHUB" && input.selectedBranch !== undefined;

  const updated = await prisma.project.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined
        ? { description: input.description }
        : {}),
      ...(canUpdateBranch ? { selectedBranch: input.selectedBranch } : {}),
      ...(input.touchLastOpened ? { lastOpenedAt: new Date() } : {}),
    },
    include: { githubInstallation: true },
  });

  return toUnifiedProjectSession(updated);
}

export async function deleteProjectSession(
  userId: string,
  projectId: string
): Promise<void> {
  if (!userId) {
    throw new ProjectSessionError(
      "Authentication required.",
      401,
      "UNAUTHENTICATED"
    );
  }
  assertValidProjectId(projectId);

  const deleted = await prisma.project.deleteMany({
    where: { id: projectId, userId },
  });

  if (deleted.count === 0) {
    throw new ProjectSessionError("Project not found.", 404, "PROJECT_NOT_FOUND");
  }
}
