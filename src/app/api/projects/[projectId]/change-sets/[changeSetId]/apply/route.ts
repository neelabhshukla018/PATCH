import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { applyChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import { applyChangeSet } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = applyChangeSetSchema.parse(body);

    const changeSet = await applyChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      confirmApply: parsed.confirmApply,
      confirmDestructive: parsed.confirmDestructive,
      stopOnError: parsed.stopOnError,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("apply", error);
  }
}
