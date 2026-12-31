import { NextResponse } from "next/server";
import { skipExecutionTask } from "@/lib/agent/engine/execution-manager";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string; taskId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await skipExecutionTask(
      auth.userId,
      auth.projectId,
      auth.executionId!,
      auth.taskId!
    );
    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("task-skip", error);
  }
}
