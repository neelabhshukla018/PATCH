import { NextRequest, NextResponse } from "next/server";
import { reconcileRecoverySchema } from "@/lib/agent/recovery/recovery-schema";
import { reconcileRecoveryRun } from "@/lib/agent/recovery/recovery-service";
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
    const payload = reconcileRecoverySchema.parse(body);

    const recovery = await reconcileRecoveryRun({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
      note: payload.note,
    });

    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("reconcile", error);
  }
}
