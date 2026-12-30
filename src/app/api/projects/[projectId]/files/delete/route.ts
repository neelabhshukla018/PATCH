import { NextResponse } from "next/server";
import { deleteFileSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { deleteProjectFileOp } from "@/lib/agent/tools/services/file-operation-service";
import {
  handleFileRouteError,
  requireAuthorizedProjectRequest,
} from "@/lib/agent/tools/services/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = deleteFileSchema.parse(body);

    const result = await deleteProjectFileOp({
      userId: auth.userId,
      projectId: auth.projectId,
      path: parsed.path,
      type: parsed.type,
      expectedFingerprint: parsed.expectedFingerprint,
      confirmMutation: parsed.confirmMutation,
      confirmDestructive: parsed.confirmDestructive,
      summary: parsed.summary,
      planId: parsed.planId,
      taskId: parsed.taskId,
    });

    if (!result.success) {
      const status =
        result.error?.code === "VERSION_CONFLICT"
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
    return handleFileRouteError("delete", error);
  }
}
