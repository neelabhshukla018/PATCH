import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getServerSession } from "@/lib/session";
import { ProjectSessionError } from "@/lib/projects/types";
import {
  AgentEngineError,
  executionUuidSchema,
} from "@/lib/agent/engine/execution-types";

export async function requireAuthorizedEngineRequest(context: {
  params: Promise<{ projectId: string; executionId?: string; taskId?: string }>;
}): Promise<
  | {
      ok: true;
      userId: string;
      projectId: string;
      executionId?: string;
      taskId?: string;
    }
  | { ok: false; response: NextResponse }
> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required.", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  const params = await context.params;
  if (!executionUuidSchema.safeParse(params.projectId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Project not found.", code: "NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  if (
    params.executionId !== undefined &&
    !executionUuidSchema.safeParse(params.executionId).success
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Agent execution not found.", code: "EXECUTION_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  if (
    params.taskId !== undefined &&
    !executionUuidSchema.safeParse(params.taskId).success
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Execution task not found.", code: "TASK_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: session.user.id,
    projectId: params.projectId,
    executionId: params.executionId,
    taskId: params.taskId,
  };
}

export function handleEngineRouteError(label: string, error: unknown): NextResponse {
  if (error instanceof AgentEngineError || error instanceof ProjectSessionError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error instanceof AgentEngineError && error.details
          ? { details: error.details }
          : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message ?? "Invalid request payload.",
        code: "INVALID_PAYLOAD",
      },
      { status: 400 }
    );
  }
  console.error(
    `[agent/executions/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    {
      error: "Unable to process agent execution request.",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
