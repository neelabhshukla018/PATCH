import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { patchPlanRequestSchema } from "@/lib/agent/planning/task-schema";
import {
  deleteProjectTaskPlan,
  editProjectTaskPlan,
  getProjectTaskPlan,
} from "@/lib/agent/planning/task-planner-service";
import { TaskPlanError } from "@/lib/agent/planning/task-types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string; planId: string }>;
}

function handleError(error: unknown, label: string) {
  if (error instanceof ProjectSessionError || error instanceof TaskPlanError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error instanceof TaskPlanError && error.details
          ? { details: error.details }
          : {}),
      },
      { status: error.status }
    );
  }
  console.error(
    `[agent/plans/:planId] ${label}:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    { error: "Unable to process task plan request." },
    { status: 500 }
  );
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

    const { projectId, planId } = await context.params;
    const plan = await getProjectTaskPlan(session.user.id, projectId, planId);
    return NextResponse.json({ plan });
  } catch (error) {
    return handleError(error, "Failed to get plan");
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

    const { projectId, planId } = await context.params;
    const rawBody = await request.json().catch(() => null);
    const parsed = patchPlanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Invalid plan update payload.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const plan = await editProjectTaskPlan({
      userId: session.user.id,
      projectId,
      planId,
      ...parsed.data,
    });

    return NextResponse.json({ plan });
  } catch (error) {
    return handleError(error, "Failed to update plan");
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

    const { projectId, planId } = await context.params;
    await deleteProjectTaskPlan(session.user.id, projectId, planId);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return handleError(error, "Failed to delete plan");
  }
}
