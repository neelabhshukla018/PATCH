import { NextResponse } from "next/server";
import { createFileSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { createProjectFileOp } from "@/lib/agent/tools/services/file-operation-service";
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
    const parsed = createFileSchema.parse(body);

    const result = await createProjectFileOp({
      userId: auth.userId,
      projectId: auth.projectId,
      path: parsed.path,
      content: parsed.content,
      type: parsed.type,
      confirmMutation: parsed.confirmMutation,
      summary: parsed.summary,
      planId: parsed.planId,
      taskId: parsed.taskId,
    });

    if (!result.success) {
      const status =
        result.error?.code === "FILE_ALREADY_EXISTS"
          ? 409
          : result.error?.code === "SENSITIVE_FILE_BLOCKED" ||
              result.error?.code === "WRITE_NOT_SUPPORTED"
            ? 403
            : 400;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return handleFileRouteError("create", error);
  }
}
