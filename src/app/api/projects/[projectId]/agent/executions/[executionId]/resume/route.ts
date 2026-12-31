import { NextResponse } from "next/server";
import { getOwnedAgentExecution } from "@/lib/agent/engine/execution-manager";
import { startAgentExecutionLoop } from "@/lib/agent/engine/execution-engine";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getOwnedAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );
    const result = await startAgentExecutionLoop({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: execution.id,
    });
    const refreshed = await getOwnedAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );
    return NextResponse.json({ execution: refreshed, ...result });
  } catch (error) {
    return handleEngineRouteError("resume", error);
  }
}
