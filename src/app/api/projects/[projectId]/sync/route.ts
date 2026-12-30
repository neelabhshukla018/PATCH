import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { syncGitHubProjectFileTree } from "@/lib/projects/github-tree-sync";
import { ProjectSessionError } from "@/lib/projects/types";

const syncRequestSchema = z.object({}).strict().optional();

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

/**
 * Strictly read-only GitHub repository tree synchronization.
 * Refreshes Project.fileTree from the project's currently selected branch.
 * Does not allow file mutations or arbitrary branch overrides.
 */
export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const rawText = await request.text().catch(() => "");
    if (rawText.trim().length > 0) {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return NextResponse.json(
          { error: "Invalid synchronization request payload." },
          { status: 400 }
        );
      }

      const parsed = syncRequestSchema.safeParse(parsedJson);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Invalid synchronization request payload." },
          { status: 400 }
        );
      }
    }

    const { projectId } = await context.params;
    const result = await syncGitHubProjectFileTree(session.user.id, projectId);

    return NextResponse.json(
      {
        projectId: result.projectId,
        branch: result.branch,
        commitSha: result.commitSha,
        fileTree: result.fileTree,
        completeness: result.completeness,
        truncated: result.truncated,
        apiTruncated: result.apiTruncated,
        limitTruncated: result.limitTruncated,
        totalEntries: result.totalEntries,
        storedEntries: result.storedEntries,
        filteredSensitiveCount: result.filteredSensitiveCount,
        structure: {
          projectId: result.projectId,
          source: "github",
          fileTree: result.fileTree,
          totalFiles: result.totalFiles,
          totalDirs: result.totalDirs,
          rootEntries: result.rootEntries,
          truncated: result.truncated,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects/sync] GitHub tree sync failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to synchronize repository files from GitHub." },
      { status: 500 }
    );
  }
}
