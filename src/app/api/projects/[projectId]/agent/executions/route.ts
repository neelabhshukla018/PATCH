import { NextResponse } from "next/server";
import { createExecutionSchema } from "@/lib/agent/engine/execution-types";
import {
  createAgentExecution,
  getOwnedAgentExecution,
  listProjectAgentExecutions,
} from "@/lib/agent/engine/execution-manager";
import { startAgentExecutionLoop } from "@/lib/agent/engine/execution-engine";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const executions = await listProjectAgentExecutions(auth.userId, auth.projectId);
    return NextResponse.json({ executions });
  } catch (error) {
    return handleEngineRouteError("list", error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = createExecutionSchema.parse(body ?? {});
    let execution = await createAgentExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      request: parsed.request,
      planId: parsed.planId,
      conversationId: parsed.conversationId,
      maxConcurrency: parsed.maxConcurrency,
    });

    let started = false;
    let startError: string | null = null;

    if (
      parsed.autoStartAfterApproval &&
      execution.status === "approved" &&
      execution.pendingApprovalCount === 0
    ) {
      try {
        const result = await startAgentExecutionLoop({
          userId: auth.userId,
          projectId: auth.projectId,
          executionId: execution.id,
        });
        started = result.started || Boolean(result.alreadyRunning);
        execution = await getOwnedAgentExecution(
          auth.userId,
          auth.projectId,
          execution.id
        );
      } catch (err) {
        startError =
          err instanceof Error
            ? err.message
            : "Execution was created but could not start automatically.";
      }
    }

    return NextResponse.json(
      {
        execution,
        started,
        ...(startError ? { startError } : {}),
      },
      { status: 201 }
    );
  } catch (error) {
    return handleEngineRouteError("create", error);
  }
}
