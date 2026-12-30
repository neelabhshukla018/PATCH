import { NextResponse } from "next/server";
import { rollbackSchema } from "@/lib/agent/tools/types/file-operation-schema";
import { rollbackFileOperation } from "@/lib/agent/tools/history/rollback-service";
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
    const parsed = rollbackSchema.parse(body);

    const result = await rollbackFileOperation({
      userId: auth.userId,
      projectId: auth.projectId,
      operationId: parsed.operationId,
      confirmRollback: parsed.confirmRollback,
      expectedCurrentFingerprint: parsed.expectedCurrentFingerprint,
    });

    return NextResponse.json(result);
  } catch (error) {
    return handleFileRouteError("rollback", error);
  }
}
