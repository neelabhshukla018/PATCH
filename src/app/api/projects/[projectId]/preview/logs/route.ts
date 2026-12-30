import { NextResponse } from "next/server";
import { getPreviewServerManager } from "@/lib/agent/preview/preview-server-manager";
import {
  handlePreviewRouteError,
  requireAuthorizedPreviewRequest,
} from "@/lib/agent/preview/preview-route-helpers";

export async function GET(
  req: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedPreviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const rawAfter = url.searchParams.get("after");
    const rawLimit = url.searchParams.get("limit");
    const afterSeq = rawAfter ? Math.max(0, Number.parseInt(rawAfter, 10) || 0) : 0;
    const limit = rawLimit
      ? Math.min(Math.max(Number.parseInt(rawLimit, 10) || 200, 1), 500)
      : 200;

    const logs = await getPreviewServerManager().getLogs(
      auth.userId,
      auth.projectId,
      { afterSeq, limit }
    );
    return NextResponse.json(logs, { status: 200 });
  } catch (error) {
    return handlePreviewRouteError("logs", error);
  }
}
