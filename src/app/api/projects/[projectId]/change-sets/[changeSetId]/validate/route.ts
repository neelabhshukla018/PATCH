import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { validateChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import { validateChangeSet } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.text();
    const parsed = validateChangeSetSchema.parse(
      rawBody.trim() ? JSON.parse(rawBody) : {}
    );

    const changeSet = await validateChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      localLiveStates: parsed.localLiveStates,
    });

    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("validate", error);
  }
}
