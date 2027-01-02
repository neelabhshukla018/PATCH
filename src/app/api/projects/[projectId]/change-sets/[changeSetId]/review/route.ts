import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { submitReviewDecisionSchema } from "@/lib/agent/changes/review-schema";
import {
  getChangeSetReviewSummary,
  submitChangeSetReviewDecision,
} from "@/lib/agent/changes/review-service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const review = await getChangeSetReviewSummary({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
    });
    return NextResponse.json({ review });
  } catch (error) {
    return handleChangeSetRouteError("review/get", error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = submitReviewDecisionSchema.parse(body);

    const result = await submitChangeSetReviewDecision({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      decision: parsed.decision,
      summary: parsed.summary,
      confirmApproval: parsed.confirmApproval,
      expectedVersion: parsed.expectedVersion,
      expectedSnapshotHash: parsed.expectedSnapshotHash,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleChangeSetRouteError("review/submit", error);
  }
}
