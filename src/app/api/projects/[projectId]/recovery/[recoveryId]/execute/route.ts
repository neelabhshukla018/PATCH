import { NextRequest, NextResponse } from "next/server";
import { executeRecoverySchema } from "@/lib/agent/recovery/recovery-schema";
import {
  executeRecoveryRun,
  verifyRecoveryRun,
} from "@/lib/agent/recovery/recovery-service";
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
    const payload = executeRecoverySchema.parse(body);

    let recovery = await executeRecoveryRun({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
      skipConflicted: payload.skipConflicted,
      retryFailedOnly: payload.retryFailedOnly,
    });

    if (payload.runVerificationAfter && recovery.status !== "conflict") {
      recovery = await verifyRecoveryRun({
        userId: auth.userId,
        projectId: auth.projectId,
        recoveryId: auth.recoveryId,
        autoStart: true,
      });
    }

    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("execute", error);
  }
}
