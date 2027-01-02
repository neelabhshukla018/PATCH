import { NextRequest, NextResponse } from "next/server";
import { refreshEngineeringReport } from "@/lib/agent/review/engineering-review-service";
import {
  handleEngineeringReviewRouteError,
  requireAuthorizedEngineeringReviewRequest,
} from "@/lib/agent/review/review-route-helpers";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ projectId: string; reportId: string }> }
) {
  const auth = await requireAuthorizedEngineeringReviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const report = await refreshEngineeringReport({
      userId: auth.userId,
      projectId: auth.projectId,
      reportId: auth.reportId,
    });

    return NextResponse.json({ report }, { status: 201 });
  } catch (error) {
    return handleEngineeringReviewRouteError("refresh", error);
  }
}
