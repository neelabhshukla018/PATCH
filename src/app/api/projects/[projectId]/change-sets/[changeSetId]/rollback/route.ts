import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { rollbackChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import { rollbackChangeSet } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = rollbackChangeSetSchema.parse(body);

    const changeSet = await rollbackChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      confirmRollback: parsed.confirmRollback,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("rollback", error);
  }
}
