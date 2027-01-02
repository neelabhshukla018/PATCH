import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { addReviewCommentSchema } from "@/lib/agent/changes/review-schema";
import {
  addReviewComment,
  getChangeSetReviewSummary,
} from "@/lib/agent/changes/review-service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const summary = await getChangeSetReviewSummary({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
    });
    return NextResponse.json({
      comments: summary.comments,
      totalComments: summary.totalComments,
      unresolvedComments: summary.unresolvedComments,
      outdatedComments: summary.outdatedComments,
    });
  } catch (error) {
    return handleChangeSetRouteError("review/comments/get", error);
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
    const parsed = addReviewCommentSchema.parse(body);

    if (!parsed.itemId && !parsed.itemKey) {
      return NextResponse.json(
        { error: "Provide itemId or itemKey.", code: "INVALID_PAYLOAD" },
        { status: 400 }
      );
    }

    const comment = await addReviewComment({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      itemId: parsed.itemId,
      itemKey: parsed.itemKey,
      parentCommentId: parsed.parentCommentId,
      diffSide: parsed.diffSide,
      lineNumber: parsed.lineNumber,
      body: parsed.body,
    });

    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    return handleChangeSetRouteError("review/comments/create", error);
  }
}
