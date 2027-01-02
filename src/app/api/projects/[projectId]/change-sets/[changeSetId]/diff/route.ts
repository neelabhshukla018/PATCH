import { NextResponse } from "next/server";
import {
  handleChangeSetRouteError,
  requireAuthorizedChangeSetRequest,
} from "@/lib/agent/changes/change-set-route-helpers";
import { diffQuerySchema } from "@/lib/agent/changes/review-schema";
import { getChangeSetDiff } from "@/lib/agent/changes/review-service";

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string; changeSetId: string }> }
) {
  const auth = await requireAuthorizedChangeSetRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const parsed = diffQuerySchema.parse({
      itemKey: url.searchParams.get("itemKey") ?? undefined,
      contextLines: url.searchParams.get("contextLines") ?? undefined,
      format: url.searchParams.get("format") ?? undefined,
    });

    const diff = await getChangeSetDiff({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: auth.changeSetId,
      itemKey: parsed.itemKey,
      contextLines: parsed.contextLines,
    });

    return NextResponse.json({
      diff,
      format: parsed.format ?? "auto",
    });
  } catch (error) {
    return handleChangeSetRouteError("diff", error);
  }
}
