import { NextResponse } from "next/server";
import { approveExecutionSchema } from "@/lib/agent/engine/execution-types";
import { approveAgentExecutionOrAction } from "@/lib/agent/engine/execution-manager";
import { startAgentExecutionLoop } from "@/lib/agent/engine/execution-engine";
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
    const parsed = approveExecutionSchema.parse(body ?? {});
    const { execution, approvedToolCallId } = await approveAgentExecutionOrAction({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: auth.executionId!,
      approvalId: parsed.approvalId,
      note: parsed.note,
    });

    if (parsed.autoStart !== false && execution.pendingApprovalCount === 0) {
      await startAgentExecutionLoop({
        userId: auth.userId,
        projectId: auth.projectId,
        executionId: execution.id,
        approvedToolCallId,
      });
    }

    return NextResponse.json({ execution });
  } catch (error) {
    return handleEngineRouteError("approve", error);
  }
}
