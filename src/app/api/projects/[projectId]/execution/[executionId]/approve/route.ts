import { NextResponse } from "next/server";
import { approveExecutionSchema } from "@/lib/agent/execution/command-schemas";
import {
  approveExecution,
  executePreparedCommand,
  executePreparedCommandStream,
} from "@/lib/agent/execution/execution-service";
import {
  createExecutionSseResponse,
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = approveExecutionSchema.parse(body);

    const approved = await approveExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: auth.executionId!,
    });

    if (parsed.stream) {
      return createExecutionSseResponse(
        executePreparedCommandStream({
          userId: auth.userId,
          projectId: auth.projectId,
          executionId: approved.id,
          signal: request.signal,
        })
      );
    }

    const completed = await executePreparedCommand({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: approved.id,
      signal: request.signal,
    });

    return NextResponse.json({ execution: completed });
  } catch (error) {
    return handleExecutionRouteError("approve", error);
  }
}
