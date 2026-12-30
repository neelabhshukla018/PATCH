import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { approvePlanRequestSchema } from "@/lib/agent/planning/task-schema";
import { approveProjectTaskPlan } from "@/lib/agent/planning/approval-service";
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
    const rawBody = await request.json().catch(() => null);
    const parsed = approvePlanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Explicit confirmation and plan version are required to approve.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const plan = await approveProjectTaskPlan({
      userId: session.user.id,
      projectId,
      planId,
      expectedVersion: parsed.data.expectedVersion,
      confirmApproval: parsed.data.confirmApproval,
    });

    return NextResponse.json({ plan });
  } catch (error) {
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
      "[agent/plans/approve] Unexpected error:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to approve task plan." },
      { status: 500 }
    );
  }
}
