import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { createProjectSession } from "@/lib/projects/project-service";
import { ProjectSessionError } from "@/lib/projects/types";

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

    const body = await request.json().catch(() => null);
    const parsed = importSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid repository import request." },
        { status: 400 }
      );
    }

    const result = await createProjectSession(session.user.id, {
      source: "github",
      installationDbId: parsed.data.installationDbId,
      repoId: parsed.data.repoId,
      owner: parsed.data.owner,
      repo: parsed.data.repo,
      branch: parsed.data.branch,
      reuseExisting: false,
    });

    return NextResponse.json(
      {
        project: result.session.legacyProject,
        session: result.session,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          ...(error.details ?? {}),
        },
        { status: error.status }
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
