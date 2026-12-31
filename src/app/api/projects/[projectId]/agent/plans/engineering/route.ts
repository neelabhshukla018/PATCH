import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { createAdvancedEngineeringPlanForProject } from "@/lib/agent/planning/engineering-plan-service";
import { TaskPlanError } from "@/lib/agent/planning/task-types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

const createEngineeringPlanSchema = z.object({
  request: z.string().trim().min(3, "Enter a development request to plan.").max(4000),
  title: z.string().trim().min(1).max(160).optional(),
  conversationId: z.string().uuid().optional(),
  targetFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
  persist: z.boolean().optional().default(true),
  localHandleActive: z.boolean().optional(),
});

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
    const parsed = createEngineeringPlanSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Invalid engineering plan request.",
          code: "INVALID_REQUEST",
        },
        { status: 400 }
      );
    }

    const result = await createAdvancedEngineeringPlanForProject({
      userId: session.user.id,
      projectId,
      request: parsed.data.request,
      title: parsed.data.title,
      conversationId: parsed.data.conversationId,
      targetFiles: parsed.data.targetFiles,
      persist: parsed.data.persist,
      localHandleActive: parsed.data.localHandleActive,
    });

    return NextResponse.json(
      result,
      { status: result.plan ? 201 : 200 }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof TaskPlanError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status: error.status }
      );
    }
    console.error(
      "[agent/plans/engineering] Failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to generate engineering plan." },
      { status: 500 }
    );
  }
}
