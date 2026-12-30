import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { GitHubApiError, getGitHubFileContent } from "@/lib/github-app";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    const url = new URL(request.url);
    const filePath = url.searchParams.get("path")?.trim();
    if (!filePath || filePath.includes("..") || filePath.startsWith("/")) {
      return NextResponse.json({ error: "Invalid file path." }, { status: 400 });
    }

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        userId: session.user.id,
      },
      include: {
        githubInstallation: true,
      },
    });

    if (!project) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }

    if (project.source !== "GITHUB") {
      return NextResponse.json(
        {
          error:
            "Live file reading is currently available for GitHub-imported projects.",
        },
        { status: 400 }
      );
    }

    if (
      !project.githubInstallation ||
      !project.repoOwner ||
      !project.repoName ||
      !project.selectedBranch
    ) {
      return NextResponse.json(
        { error: "GitHub installation link is missing for this project." },
        { status: 400 }
      );
    }

    const file = await getGitHubFileContent({
      installationId: project.githubInstallation.installationId,
      owner: project.repoOwner,
      repo: project.repoName,
      branch: project.selectedBranch,
      path: filePath,
    });

    return NextResponse.json({ file });
  } catch (error) {
    if (error instanceof GitHubApiError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status >= 400 && error.status < 600 ? error.status : 502 }
      );
    }
    console.error(
      "[projects/file] Failed to read file:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to read file content right now." },
      { status: 500 }
    );
  }
}
