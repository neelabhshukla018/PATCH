import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { recordLocalResultSchema } from "@/lib/agent/changes/change-set-schema";
import { recordLocalChangeSetResult } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = recordLocalResultSchema.parse(body);

    const changeSet = await recordLocalChangeSetResult({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      results: parsed.results,
    });
    return NextResponse.json({ changeSet });
  } catch (error) {
    return handleChangeSetRouteError("local-result", error);
  }
}
