import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getServerSession } from "@/lib/session";
import { ProjectSessionError } from "@/lib/projects/types";
import {
  ExecutionError,
  type ExecutionStreamEvent,
} from "@/lib/agent/execution/execution-types";
import { executionUuidSchema } from "@/lib/agent/execution/command-schemas";

export async function requireAuthorizedExecutionRequest(
  context: { params: Promise<{ projectId: string; executionId?: string }> }
): Promise<
  | { ok: true; userId: string; projectId: string; executionId?: string }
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
        { error: "Execution record not found.", code: "EXECUTION_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: session.user.id,
    projectId: params.projectId,
    executionId: params.executionId,
  };
}

export function handleExecutionRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof ExecutionError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ProjectSessionError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message ?? "Invalid execution request.",
        code: "INVALID_PAYLOAD",
      },
      { status: 400 }
    );
  }
  console.error(
    `[execution/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    {
      error: "Unable to complete command execution request right now.",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}

export function encodeExecutionSseEvent(event: ExecutionStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export function createExecutionSseResponse(
  generator: AsyncGenerator<ExecutionStreamEvent, unknown, unknown>
): Response {
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let seq = 0;
      try {
        for await (const event of generator) {
          seq += 1;
          const sequencedEvent: ExecutionStreamEvent = { ...event, seq };
          controller.enqueue(encoder.encode(encodeExecutionSseEvent(sequencedEvent)));
        }
      } catch (error) {
        const event: ExecutionStreamEvent =
          error instanceof ExecutionError || error instanceof ProjectSessionError
            ? {
                type: "error",
                code: error.code,
                message: error.message,
                status: error.status,
              }
            : {
                type: "error",
                code: "INTERNAL_ERROR",
                message: "Execution stream terminated unexpectedly.",
                status: 500,
              };
        try {
          controller.enqueue(encoder.encode(encodeExecutionSseEvent(event)));
        } catch {
          // ignore closed stream
        }
      } finally {
        try {
          controller.close();
        } catch {
          // ignore close errors
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
