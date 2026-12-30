import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  GitHubApiError,
  inspectGitHubRepository,
  isGitHubAppConfigured,
} from "@/lib/github-app";
import { toProjectDTO } from "@/lib/projects";
import type { Prisma } from "@/generated/prisma/client";

const importSchema = z.object({
  installationDbId: z.string().uuid(),
  repoId: z.number().int().positive(),
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(120),
  branch: z.string().trim().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    if (!isGitHubAppConfigured()) {
      return NextResponse.json(
        {
          error:
            "GitHub App repository access is not configured in this environment.",
        },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid repository import request." },
        { status: 400 }
      );
    }

    const { installationDbId, repoId, owner, repo, branch } = parsed.data;

    // Verify ownership of the GitHub App installation
    const installation = await prisma.gitHubInstallation.findFirst({
      where: {
        id: installationDbId,
        userId: session.user.id,
      },
    });

    if (!installation) {
      return NextResponse.json(
        { error: "GitHub installation not found for your account." },
        { status: 404 }
      );
    }

    // Prevent duplicate imports for the same user + repository
    const existing = await prisma.project.findFirst({
      where: {
        userId: session.user.id,
        githubRepoId: BigInt(repoId),
      },
      select: { id: true, name: true },
    });

    if (existing) {
      return NextResponse.json(
        {
          error: `"${existing.name}" has already been imported into your workspace.`,
          existingProjectId: existing.id,
        },
        { status: 409 }
      );
    }

    // Perform strictly read-only inspection via short-lived installation token
    const snapshot = await inspectGitHubRepository({
      installationId: installation.installationId,
      owner,
      repo,
      branch,
    });

    const project = await prisma.project.create({
      data: {
        userId: session.user.id,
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
        lastOpenedAt: new Date(),
      },
    });

    return NextResponse.json({ project: toProjectDTO(project) }, { status: 201 });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status >= 400 && error.status < 600 ? error.status : 502 }
      );
    }
    console.error(
      "[github] Repository import failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to import this repository right now." },
      { status: 500 }
    );
  }
}
