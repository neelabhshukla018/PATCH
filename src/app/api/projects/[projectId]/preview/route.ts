import { NextResponse } from "next/server";
import { getPreviewServerManager } from "@/lib/agent/preview/preview-server-manager";
import {
  handlePreviewRouteError,
  requireAuthorizedPreviewRequest,
} from "@/lib/agent/preview/preview-route-helpers";

export async function GET(
  _req: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedPreviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const status = await getPreviewServerManager().getStatus(
      auth.userId,
      auth.projectId
    );
    return NextResponse.json(status, { status: 200 });
  } catch (error) {
    return handlePreviewRouteError("status", error);
  }
}
