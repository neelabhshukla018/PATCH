import { NextResponse } from "next/server";
import { renameFileSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { renameProjectFileOp } from "@/lib/agent/tools/services/file-operation-service";
import {
  handleFileRouteError,
  requireAuthorizedProjectRequest,
} from "@/lib/agent/tools/services/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = renameFileSchema.parse(body);

    const result = await renameProjectFileOp({
      userId: auth.userId,
      projectId: auth.projectId,
      oldPath: parsed.oldPath,
      newPath: parsed.newPath,
      type: parsed.type,
      expectedFingerprint: parsed.expectedFingerprint,
      confirmMutation: parsed.confirmMutation,
      summary: parsed.summary,
      planId: parsed.planId,
      taskId: parsed.taskId,
    });

    if (!result.success) {
      const status =
        result.error?.code === "VERSION_CONFLICT" ||
        result.error?.code === "FILE_ALREADY_EXISTS"
          ? 409
          : result.error?.code === "FILE_NOT_FOUND"
            ? 404
            : result.error?.code === "SENSITIVE_FILE_BLOCKED" ||
                result.error?.code === "WRITE_NOT_SUPPORTED"
              ? 403
              : 400;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result);
  } catch (error) {
    return handleFileRouteError("rename", error);
  }
}
