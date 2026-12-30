import { NextResponse } from "next/server";
import { getProjectExecutionCapabilities } from "@/lib/agent/execution/execution-service";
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
    const capabilities = await getProjectExecutionCapabilities(
      auth.userId,
      auth.projectId
    );
    return NextResponse.json({ capabilities });
  } catch (error) {
    return handleExecutionRouteError("capabilities", error);
  }
}
