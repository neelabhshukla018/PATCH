import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { revisePlanRequestSchema } from "@/lib/agent/planning/task-schema";
import { reviseProjectTaskPlan } from "@/lib/agent/planning/approval-service";
import { TaskPlanError } from "@/lib/agent/planning/task-types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string; planId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId, planId } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const parsed = revisePlanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid revise payload.", code: "INVALID_REQUEST" },
        { status: 400 }
      );
    }

    const plan = await reviseProjectTaskPlan({
      userId: session.user.id,
      projectId,
      planId,
      title: parsed.data.title,
      summary: parsed.data.summary,
    });

    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof TaskPlanError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/plans/revise] Unexpected error:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to create revised task plan." },
      { status: 500 }
    );
  }
}
