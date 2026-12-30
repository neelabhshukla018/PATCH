import { NextResponse } from "next/server";
import { applyChangeSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { invokeRegisteredFileTool } from "@/lib/agent/tools/services/agent-tool-registry";
import {
  handleFileRouteError,
  requireAuthorizedProjectRequest,
} from "@/lib/agent/tools/services/route-helpers";
import type { FileOperationResult } from "@/lib/agent/tools/types/file-operation-types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    const parsed = applyChangeSchema.parse(body);

    const result = (await invokeRegisteredFileTool("apply_change", parsed, {
      userId: auth.userId,
      projectId: auth.projectId,
    })) as FileOperationResult;

    if (!result.success) {
      const status =
        result.error?.code === "VERSION_CONFLICT" ||
        result.error?.code === "FILE_ALREADY_EXISTS"
          ? 409
          : result.error?.code === "FILE_NOT_FOUND"
            ? 404
            : result.error?.code === "SENSITIVE_FILE_BLOCKED" ||
                result.error?.code === "WRITE_NOT_SUPPORTED" ||
                result.error?.code === "APPROVAL_REQUIRED"
              ? 403
              : 400;
      return NextResponse.json(result, { status });
    }

    return NextResponse.json(result);
  } catch (error) {
    return handleFileRouteError("apply", error);
  }
}
