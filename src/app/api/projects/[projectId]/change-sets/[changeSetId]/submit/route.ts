import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { submitChangeSetForApproval } from "@/lib/agent/changes/change-set-service";

export async function POST(
  _request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const changeSet = await submitChangeSetForApproval({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("submit", error);
  }
}
