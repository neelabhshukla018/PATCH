import { NextResponse } from "next/server";
import { rejectExecutionSchema } from "@/lib/agent/engine/execution-types";
import { rejectAgentExecutionOrAction } from "@/lib/agent/engine/execution-manager";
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
    const body = await request.json().catch(() => null);
    const parsed = rejectExecutionSchema.parse(body ?? {});
    const execution = await rejectAgentExecutionOrAction({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: auth.executionId!,
      approvalId: parsed.approvalId,
      reason: parsed.reason,
    });

    if (execution.status === "cancelled") {
      abortRunningExecution(execution.id);
    }

    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("reject", error);
  }
}
