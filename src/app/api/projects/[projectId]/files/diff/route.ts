import { NextResponse } from "next/server";
import { generateDiffSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { previewProjectFileDiffOp } from "@/lib/agent/tools/services/file-operation-service";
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
    const parsed = generateDiffSchema.parse(body);

    const result = await previewProjectFileDiffOp({
      userId: auth.userId,
      projectId: auth.projectId,
      path: parsed.path,
      newPath: parsed.newPath,
      operation: parsed.operation,
      originalContent: parsed.originalContent,
      proposedContent: parsed.proposedContent,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleFileRouteError("diff", error);
  }
}
