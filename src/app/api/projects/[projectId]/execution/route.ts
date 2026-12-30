import { NextResponse } from "next/server";
import {
  createExecutionSchema,
  listExecutionsQuerySchema,
} from "@/lib/agent/execution/command-schemas";
import {
  createValidatedExecution,
  executePreparedCommand,
  executePreparedCommandStream,
  getProjectExecutionHistory,
} from "@/lib/agent/execution/execution-service";
import {
  createExecutionSseResponse,
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const parsed = listExecutionsQuerySchema.parse({
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
      conversationId: url.searchParams.get("conversationId") ?? undefined,
      planId: url.searchParams.get("planId") ?? undefined,
      taskId: url.searchParams.get("taskId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });

    const result = await getProjectExecutionHistory({
      userId: auth.userId,
      projectId: auth.projectId,
      ...parsed,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleExecutionRouteError("list", error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = createExecutionSchema.parse(body);

    // Note: any client-supplied `approved: true` field is ignored by Zod and the service.
    const { execution, canRunImmediately } = await createValidatedExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      command: parsed.command,
      args: parsed.args,
      workingDirectory: parsed.workingDirectory,
      timeoutMs: parsed.timeoutMs,
      conversationId: parsed.conversationId,
      planId: parsed.planId,
      taskId: parsed.taskId,
    });

    if (!canRunImmediately) {
      return NextResponse.json(
        {
          execution,
          requiresApproval: true,
          message:
            "This command requires explicit server-side approval before running.",
        },
        { status: 202 }
      );
    }

    if (parsed.stream) {
      return createExecutionSseResponse(
        executePreparedCommandStream({
          userId: auth.userId,
          projectId: auth.projectId,
          executionId: execution.id,
          signal: request.signal,
        })
      );
    }

    const completed = await executePreparedCommand({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: execution.id,
      signal: request.signal,
    });

    return NextResponse.json({ execution: completed }, { status: 200 });
  } catch (error) {
    return handleExecutionRouteError("create", error);
  }
}
