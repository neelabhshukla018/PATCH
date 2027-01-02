import { NextRequest, NextResponse } from "next/server";
import { startVerificationRunSchema } from "@/lib/agent/verification/verification-schema";
import { startVerificationRun } from "@/lib/agent/verification/verification-service";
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
    const payload = startVerificationRunSchema.parse(body);

    const run = await startVerificationRun({
      userId: auth.userId,
      projectId: auth.projectId,
      runId: auth.runId,
      approvalPlanId: payload.approvalPlanId,
      approvalPlanVersion: payload.approvalPlanVersion,
      approvalDecisionId: payload.approvalDecisionId,
      maxConcurrency: payload.maxConcurrency,
    });

    return NextResponse.json({ run }, { status: 200 });
  } catch (error) {
    return handleVerificationRouteError("start", error);
  }
}
