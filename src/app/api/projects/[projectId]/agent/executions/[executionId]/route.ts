import { NextResponse } from "next/server";
import { getOwnedAgentExecution } from "@/lib/agent/engine/execution-manager";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getOwnedAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );
    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("detail", error);
  }
}
