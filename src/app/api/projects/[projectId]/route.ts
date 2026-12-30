import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import {
  deleteProjectSession,
  getProjectSession,
  updateProjectSession,
} from "@/lib/projects/project-service";
import { ProjectSessionError } from "@/lib/projects/types";

const updateProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Project name cannot be empty.")
    .max(80, "Project name must be 80 characters or fewer.")
    .optional(),
  description: z
    .string()
    .trim()
    .max(300, "Description must be 300 characters or fewer.")
    .nullable()
    .optional(),
  selectedBranch: z.string().trim().min(1).max(200).optional(),
  touchLastOpened: z.boolean().optional(),
});

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    const projectSession = await getProjectSession(session.user.id, projectId);

    return NextResponse.json({
      project: projectSession.legacyProject,
      session: projectSession,
    });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects] Failed to fetch project:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load project." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = updateProjectSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        { error: firstIssue?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const updatedSession = await updateProjectSession(
      session.user.id,
      projectId,
      parsed.data
    );

    return NextResponse.json({
      project: updatedSession.legacyProject,
      session: updatedSession,
    });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects] Failed to update project:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to update project." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    await deleteProjectSession(session.user.id, projectId);

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects] Failed to delete project:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to delete project." },
      { status: 500 }
    );
  }
}
