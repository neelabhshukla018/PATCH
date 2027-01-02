import { NextRequest, NextResponse } from "next/server";
import { getRecoveryRun } from "@/lib/agent/recovery/recovery-service";
import {
  handleRecoveryRouteError,
  requireAuthorizedRecoveryRequest,
} from "@/lib/agent/recovery/recovery-route-helpers";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string; recoveryId: string }> }
) {
  const auth = await requireAuthorizedRecoveryRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const recovery = await getRecoveryRun({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
    });
    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("get", error);
  }
}
