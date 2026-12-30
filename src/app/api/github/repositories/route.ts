import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  isGitHubAppConfigured,
  listInstallationRepositories,
} from "@/lib/github-app";
import type { GitHubRepositoryDTO } from "@/lib/project-types";

export async function GET() {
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
          code: "GITHUB_APP_NOT_CONFIGURED",
        },
        { status: 503 }
      );
    }

    const installations = await prisma.gitHubInstallation.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
    });

    if (installations.length === 0) {
      return NextResponse.json({ repositories: [] });
    }

    const existingProjects = await prisma.project.findMany({
      where: {
        userId: session.user.id,
        githubRepoId: { not: null },
      },
      select: { id: true, githubRepoId: true },
    });

    const importedByRepoId = new Map<string, string>();
    for (const proj of existingProjects) {
      if (proj.githubRepoId !== null) {
        importedByRepoId.set(proj.githubRepoId.toString(), proj.id);
      }
    }

    const repositories: GitHubRepositoryDTO[] = [];
    const errors: string[] = [];

    for (const installation of installations) {
      try {
        const repos = await listInstallationRepositories(
          installation.installationId
        );
        for (const repo of repos) {
          const importedProjectId =
            importedByRepoId.get(repo.id.toString()) ?? null;
          repositories.push({
            id: repo.id,
            installationDbId: installation.id,
            name: repo.name,
            fullName: repo.full_name,
            owner: repo.owner.login,
            description: repo.description,
            private: repo.private,
            visibility: repo.visibility || (repo.private ? "private" : "public"),
            language: repo.language,
            defaultBranch: repo.default_branch,
            htmlUrl: repo.html_url,
            updatedAt: repo.pushed_at || repo.updated_at,
            alreadyImported: Boolean(importedProjectId),
            importedProjectId,
          });
        }
      } catch (err) {
        errors.push(
          `Could not read repositories for @${installation.accountLogin}.`
        );
        console.error(
          "[github] Failed to list repos for installation:",
          installation.accountLogin,
          err instanceof Error ? err.message : "unknown error"
        );
      }
    }

    repositories.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );

    return NextResponse.json({
      repositories,
      ...(errors.length > 0 ? { warnings: errors } : {}),
    });
  } catch (error) {
    console.error(
      "[github] Repository listing failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to retrieve GitHub repositories right now." },
      { status: 500 }
    );
  }
}
