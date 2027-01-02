import { NextRequest, NextResponse } from "next/server";
import { getVerificationReport } from "@/lib/agent/verification/verification-service";
import {
  handleVerificationRouteError,
  requireAuthorizedVerificationRequest,
} from "@/lib/agent/verification/verification-route-helpers";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string; runId: string }> }
) {
  const auth = await requireAuthorizedVerificationRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const report = await getVerificationReport({
      userId: auth.userId,
      projectId: auth.projectId,
      runId: auth.runId,
    });
    return NextResponse.json({ report }, { status: 200 });
  } catch (error) {
    return handleVerificationRouteError("report", error);
  }
}
