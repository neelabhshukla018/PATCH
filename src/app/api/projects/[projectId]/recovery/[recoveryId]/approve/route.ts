import { NextRequest, NextResponse } from "next/server";
import { approveRecoverySchema } from "@/lib/agent/recovery/recovery-schema";
import { approveRecoveryRun } from "@/lib/agent/recovery/recovery-service";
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
    const payload = approveRecoverySchema.parse(body);

    const recovery = await approveRecoveryRun({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
      approved: payload.approved,
      note: payload.note,
      acknowledgeHighRisk: payload.acknowledgeHighRisk,
    });

    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("approve", error);
  }
}
