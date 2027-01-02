import { NextRequest, NextResponse } from "next/server";
import { verifyRecoverySchema } from "@/lib/agent/recovery/recovery-schema";
import { verifyRecoveryRun } from "@/lib/agent/recovery/recovery-service";
import {
  handleRecoveryRouteError,
  requireAuthorizedRecoveryRequest,
} from "@/lib/agent/recovery/recovery-route-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; recoveryId: string }> }
) {
  const auth = await requireAuthorizedRecoveryRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const payload = verifyRecoverySchema.parse(body);

    const recovery = await verifyRecoveryRun({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
      autoStart: payload.autoStart,
      maxConcurrency: payload.maxConcurrency,
    });

    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("verify", error);
  }
}
