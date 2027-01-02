import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { updateChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import {
  cancelChangeSet,
  getChangeSet,
  updateChangeSet,
} from "@/lib/agent/changes/change-set-service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const changeSet = await getChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("get", error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = updateChangeSetSchema.parse(body);

    const changeSet = await updateChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      title: parsed.title,
      description: parsed.description,
      items: parsed.items,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("update", error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const changeSet = await cancelChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      reason: "Cancelled via DELETE request.",
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("delete", error);
  }
}
