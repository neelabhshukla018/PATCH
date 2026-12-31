import { NextResponse } from "next/server";
import { createExecutionSchema } from "@/lib/agent/engine/execution-types";
import {
  createAgentExecution,
  listProjectAgentExecutions,
} from "@/lib/agent/engine/execution-manager";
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
    const execution = await createAgentExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      request: parsed.request,
      planId: parsed.planId,
      conversationId: parsed.conversationId,
      maxConcurrency: parsed.maxConcurrency,
    });
    return NextResponse.json({ execution }, { status: 201 });
  } catch (error) {
    return handleEngineRouteError("create", error);
  }
}
