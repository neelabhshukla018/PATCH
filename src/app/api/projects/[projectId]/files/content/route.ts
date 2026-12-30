import { NextResponse } from "next/server";
import { readProjectFileOp } from "@/lib/agent/tools/services/file-operation-service";
import {
  handleFileRouteError,
  requireAuthorizedProjectRequest,
} from "@/lib/agent/tools/services/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const path = url.searchParams.get("path")?.trim() ?? "";
    if (!path) {
      return NextResponse.json(
        { error: "File path is required.", code: "INVALID_PATH" },
        { status: 400 }
      );
    }

    const result = await readProjectFileOp({
      userId: auth.userId,
      projectId: auth.projectId,
      path,
    });

    if (!result.success) {
      const status =
        result.error?.code === "FILE_NOT_FOUND"
          ? 404
          : result.error?.code === "SENSITIVE_FILE_BLOCKED" ||
              result.error?.code === "PERMISSION_DENIED" ||
              result.error?.code === "SOURCE_DISCONNECTED" ||
              result.error?.code === "WRITE_NOT_SUPPORTED"
            ? 403
            : 400;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result);
  } catch (error) {
    return handleFileRouteError("content", error);
  }
}
