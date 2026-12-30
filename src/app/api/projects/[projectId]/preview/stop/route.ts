import { NextResponse } from "next/server";
import { getPreviewServerManager } from "@/lib/agent/preview/preview-server-manager";
import {
  handlePreviewRouteError,
  requireAuthorizedPreviewRequest,
} from "@/lib/agent/preview/preview-route-helpers";

export async function POST(
  _req: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedPreviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const server = await getPreviewServerManager().stop(
      auth.userId,
      auth.projectId
    );
    return NextResponse.json({ server }, { status: 200 });
  } catch (error) {
    return handlePreviewRouteError("stop", error);
  }
}
