import { NextResponse } from "next/server";
import { retryExecutionTask } from "@/lib/agent/engine/execution-manager";
import { startAgentExecutionLoop } from "@/lib/agent/engine/execution-engine";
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
    const execution = await retryExecutionTask(
      auth.userId,
      auth.projectId,
      auth.executionId!,
      auth.taskId!
    );
    if (execution.status === "failed" || execution.status === "partially_completed" || execution.status === "paused") {
      await startAgentExecutionLoop({
        userId: auth.userId,
        projectId: auth.projectId,
        executionId: execution.id,
      });
    }
    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("task-retry", error);
  }
}
