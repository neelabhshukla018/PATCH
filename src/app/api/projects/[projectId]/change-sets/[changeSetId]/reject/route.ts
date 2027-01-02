import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { rejectChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import { rejectChangeSet } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.text();
    const parsed = rejectChangeSetSchema.parse(
      rawBody.trim() ? JSON.parse(rawBody) : {}
    );

    const changeSet = await rejectChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      reason: parsed.reason,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("reject", error);
  }
}
