import { NextResponse } from "next/server";
import { uuidSchema } from "@/lib/agent/changes/change-set-schema";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { resolveReviewCommentSchema } from "@/lib/agent/changes/review-schema";
import { resolveReviewComment } from "@/lib/agent/changes/review-service";

export async function PATCH(
  request: Request,
  context: {
    params: Promise<{ projectId: string; changeSetId: string; commentId: string }>;
  }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  const { commentId } = await context.params;
  if (!uuidSchema.safeParse(commentId).success) {
    return NextResponse.json(
      { error: "Review comment not found.", code: "COMMENT_NOT_FOUND" },
      { status: 404 }
    );
  }

  try {
    const body = await request.json();
    const parsed = resolveReviewCommentSchema.parse(body);

    const comment = await resolveReviewComment({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      commentId,
      resolved: parsed.resolved,
    });

    return NextResponse.json({ comment });
  } catch (error) {
    return handleChangeSetRouteError("review/comments/resolve", error);
  }
}
