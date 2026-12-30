import { NextResponse } from "next/server";
import { getProjectExecutionDetail } from "@/lib/agent/execution/execution-service";
import {
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getProjectExecutionDetail(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );
    return NextResponse.json({ execution });
  } catch (error) {
    return handleExecutionRouteError("detail", error);
  }
}
