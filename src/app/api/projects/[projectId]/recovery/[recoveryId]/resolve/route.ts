import { NextRequest, NextResponse } from "next/server";
import { resolveConflictSchema } from "@/lib/agent/recovery/recovery-schema";
import { resolveRecoveryConflict } from "@/lib/agent/recovery/recovery-service";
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
    const payload = resolveConflictSchema.parse(body);

    const recovery = await resolveRecoveryConflict({
      userId: auth.userId,
      projectId: auth.projectId,
      recoveryId: auth.recoveryId,
      itemKey: payload.itemKey,
      action: payload.action,
      note: payload.note,
      acknowledgeRisk: payload.acknowledgeRisk,
    });

    return NextResponse.json({ recovery }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("resolve", error);
  }
}
