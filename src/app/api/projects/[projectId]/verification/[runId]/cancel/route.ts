import { NextRequest, NextResponse } from "next/server";
import { cancelVerificationRunSchema } from "@/lib/agent/verification/verification-schema";
import { cancelVerificationRun } from "@/lib/agent/verification/verification-service";
import {
  handleVerificationRouteError,
  requireAuthorizedVerificationRequest,
} from "@/lib/agent/verification/verification-route-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; runId: string }> }
) {
  const auth = await requireAuthorizedVerificationRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const payload = cancelVerificationRunSchema.parse(body);

    const run = await cancelVerificationRun({
      userId: auth.userId,
      projectId: auth.projectId,
      runId: auth.runId,
      reason: payload.reason,
    });

    return NextResponse.json({ run }, { status: 200 });
  } catch (error) {
    return handleVerificationRouteError("cancel", error);
  }
}
