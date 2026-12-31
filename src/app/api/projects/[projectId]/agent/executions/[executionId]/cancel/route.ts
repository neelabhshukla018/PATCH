import { NextResponse } from "next/server";
import { cancelAgentExecution } from "@/lib/agent/engine/execution-manager";
import { abortRunningExecution } from "@/lib/agent/engine/execution-engine";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = (await request.json().catch(() => null)) as { reason?: string } | null;
    abortRunningExecution(auth.executionId!);
    const execution = await cancelAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!,
      typeof body?.reason === "string" ? body.reason : undefined
    );
    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("cancel", error);
  }
}
