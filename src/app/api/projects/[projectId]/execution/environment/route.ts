import { NextResponse } from "next/server";
import { getProjectExecutionEnvironment } from "@/lib/agent/execution/execution-service";
import {
  handleExecutionRouteError,
  requireAuthorizedExecutionRequest,
} from "@/lib/agent/execution/execution-route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedExecutionRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const environment = await getProjectExecutionEnvironment(
      auth.userId,
      auth.projectId
    );
    return NextResponse.json({ environment });
  } catch (error) {
    return handleExecutionRouteError("environment", error);
  }
}
