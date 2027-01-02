import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { markItemReviewedSchema } from "@/lib/agent/changes/review-schema";
import { markItemReviewed } from "@/lib/agent/changes/review-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = markItemReviewedSchema.parse(body);

    if (!parsed.itemId && !parsed.itemKey) {
      return NextResponse.json(
        { error: "Provide itemId or itemKey.", code: "INVALID_PAYLOAD" },
        { status: 400 }
      );
    }

    const itemState = await markItemReviewed({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      itemId: parsed.itemId,
      itemKey: parsed.itemKey,
      reviewed: parsed.reviewed,
      approved: parsed.approved,
    });

    return NextResponse.json({ itemState });
  } catch (error) {
    return handleChangeSetRouteError("review/items", error);
  }
}
