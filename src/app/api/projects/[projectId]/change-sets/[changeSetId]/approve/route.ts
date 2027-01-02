import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { approveChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import { approveChangeSet } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = approveChangeSetSchema.parse(body);

    const changeSet = await approveChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      confirmApproval: parsed.confirmApproval,
      note: parsed.note,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("approve", error);
  }
}
