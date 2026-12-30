import { NextResponse } from "next/server";
import { cancelExecutionSchema } from "@/lib/agent/execution/command-schemas";
import { cancelExecution } from "@/lib/agent/execution/execution-service";
import {
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const parsed = cancelExecutionSchema.parse(body ?? {});

    const execution = await cancelExecution({
      userId: auth.userId,
      projectId: auth.projectId,
      executionId: auth.executionId!,
      reason: parsed.reason,
    });

    return NextResponse.json({ execution });
  } catch (error) {
    return handleExecutionRouteError("cancel", error);
  }
}
