import { NextResponse } from "next/server";
import { loadOwnedProject } from "@/lib/projects/adapters/adapter-helpers";
import {
  listProjectFileOperationHistory,
  recordFileOperation,
} from "@/lib/agent/tools/history/change-history";
import {
  recordLocalOperationSchema,
  uuidSchema,
} from "@/lib/agent/tools/types/file-operation-schema";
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
    await loadOwnedProject(auth.projectId, auth.userId);
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get("limit") ?? "50");
    const planId = url.searchParams.get("planId")?.trim() || undefined;

    if (planId && !uuidSchema.safeParse(planId).success) {
      return NextResponse.json(
        { error: "Invalid plan identifier.", code: "INVALID_PLAN_CONTEXT" },
        { status: 400 }
      );
    }

    const history = await listProjectFileOperationHistory({
      userId: auth.userId,
      projectId: auth.projectId,
      limit: Number.isFinite(limitParam) ? limitParam : 50,
      planId,
    });

    return NextResponse.json({ history });
  } catch (error) {
    return handleFileRouteError("history", error);
  }
}

/**
 * Records metadata-only audit events for browser-side LOCAL project operations.
 * File contents are NEVER accepted or persisted here.
 */
export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const project = await loadOwnedProject(auth.projectId, auth.userId);
    if (project.source !== "LOCAL") {
      return NextResponse.json(
        {
          error: "Client audit logging is only permitted for local browser projects.",
          code: "INVALID_SOURCE",
        },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = recordLocalOperationSchema.parse(body);

    const record = await recordFileOperation({
      projectId: project.id,
      userId: auth.userId,
      source: project.source,
      planId: parsed.planId ?? null,
      taskId: parsed.taskId ?? null,
      operation: parsed.operation,
      status: parsed.status,
      path: parsed.path,
      newPath: parsed.newPath ?? null,
      summary: parsed.summary ?? null,
      previousFingerprint: parsed.previousFingerprint ?? null,
      newFingerprint: parsed.newFingerprint ?? null,
      previousSize: parsed.previousSize ?? null,
      newSize: parsed.newSize ?? null,
      diffStats: parsed.diffStats ?? null,
      errorCode: parsed.errorCode ?? null,
      errorMessage: parsed.errorMessage ?? null,
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (error) {
    return handleFileRouteError("history-record", error);
  }
}
