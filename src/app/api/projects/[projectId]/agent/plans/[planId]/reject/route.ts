import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { rejectPlanRequestSchema } from "@/lib/agent/planning/task-schema";
import { rejectProjectTaskPlan } from "@/lib/agent/planning/approval-service";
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
    const parsed = rejectPlanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid rejection payload.", code: "INVALID_REQUEST" },
        { status: 400 }
      );
    }

    const plan = await rejectProjectTaskPlan({
      userId: session.user.id,
      projectId,
      planId,
      expectedVersion: parsed.data.expectedVersion,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ plan });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof TaskPlanError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/plans/reject] Unexpected error:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to reject task plan." },
      { status: 500 }
    );
  }
}
