import { NextRequest, NextResponse } from "next/server";
import { getReportEvidence } from "@/lib/agent/review/engineering-review-service";
import { evidenceQuerySchema } from "@/lib/agent/review/review-schema";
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
    const query = evidenceQuerySchema.parse({
      type: url.searchParams.get("type") ?? undefined,
      evidenceId: url.searchParams.get("evidenceId") ?? undefined,
    });

    const result = await getReportEvidence({
      userId: auth.userId,
      projectId: auth.projectId,
      reportId: auth.reportId,
      evidenceId: query.evidenceId,
      type: query.type,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleEngineeringReviewRouteError("evidence", error);
  }
}
