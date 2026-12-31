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
    const created = await createAgentExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      request: parsed.request,
      planId: parsed.planId,
      conversationId: parsed.conversationId,
      idempotencyKey: parsed.idempotencyKey,
      rerun: parsed.rerun,
      rerunOfExecutionId: parsed.rerunOfExecutionId,
      maxConcurrency: parsed.maxConcurrency,
    });
    let execution = created.execution;

    let started = false;
    let startError: string | null = null;

    if (
      !created.deduplicated &&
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
        deduplicated: created.deduplicated,
        ...(created.dedupeReason ? { dedupeReason: created.dedupeReason } : {}),
        ...(created.message ? { message: created.message } : {}),
        ...(startError ? { startError } : {}),
      },
      { status: created.deduplicated ? 200 : 201 }
    );
  } catch (error) {
    return handleEngineRouteError("create", error);
  }
}
