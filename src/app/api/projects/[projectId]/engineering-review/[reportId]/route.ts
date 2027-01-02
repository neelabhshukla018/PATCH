import { NextRequest, NextResponse } from "next/server";
import { getEngineeringReport } from "@/lib/agent/review/engineering-review-service";
import {
  handleEngineeringReviewRouteError,
  requireAuthorizedEngineeringReviewRequest,
} from "@/lib/agent/review/review-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; reportId: string }> }
) {
  const auth = await requireAuthorizedEngineeringReviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const checkFreshness = url.searchParams.get("checkFreshness") !== "false";

    const report = await getEngineeringReport({
      userId: auth.userId,
      projectId: auth.projectId,
      reportId: auth.reportId,
      checkFreshness,
    });

    return NextResponse.json({ report }, { status: 200 });
  } catch (error) {
    return handleEngineeringReviewRouteError("get", error);
  }
}
