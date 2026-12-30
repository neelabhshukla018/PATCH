import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { createPlanRequestSchema } from "@/lib/agent/planning/task-schema";
import {
  createTaskPlanFromImplementation,
  listProjectTaskPlans,
} from "@/lib/agent/planning/task-planner-service";
import { TaskPlanError } from "@/lib/agent/planning/task-types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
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
    `[agent/plans] ${label}:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    { error: "Unable to process task plan request." },
    { status: 500 }
  );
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
    const url = new URL(request.url);
    const conversationId = url.searchParams.get("conversationId") ?? undefined;

    const plans = await listProjectTaskPlans(session.user.id, projectId, {
      conversationId,
    });

    return NextResponse.json({ plans });
  } catch (error) {
    return handleError(error, "Failed to list plans");
  }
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

    const { projectId } = await context.params;
    const rawBody = await request.json().catch(() => null);
    const parsed = createPlanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message || "Invalid task plan payload.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const plan = await createTaskPlanFromImplementation({
      userId: session.user.id,
      projectId,
      conversationId: parsed.data.conversationId,
      sourceMessageId: parsed.data.sourceMessageId,
      title: parsed.data.title,
      implementationPlan: {
        ...parsed.data.implementationPlan,
        generatedAt:
          parsed.data.implementationPlan.generatedAt ??
          new Date().toISOString(),
        readOnlyNotice:
          parsed.data.implementationPlan.readOnlyNotice ??
          "Planning only — no files have been modified.",
      },
      localHandleActive: parsed.data.localHandleActive,
      actorType: "user",
    });

    return NextResponse.json({ plan }, { status: 201 });
  } catch (error) {
    return handleError(error, "Failed to create plan");
  }
}
