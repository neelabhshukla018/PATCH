import "server-only";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { getServerSession } from "@/lib/session";
import { ProjectSessionError } from "@/lib/projects/types";
import { PreviewError } from "@/lib/agent/preview/preview-types";

const previewUuidSchema = z.string().uuid();

export async function requireAuthorizedPreviewRequest(
  context: { params: Promise<{ projectId: string }> }
): Promise<
  | { ok: true; userId: string; projectId: string }
  | { ok: false; response: NextResponse }
> {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required.", code: "UNAUTHORIZED" },
        { status: 401 }
      ),
    };
  }

  const params = await context.params;
  if (!previewUuidSchema.safeParse(params.projectId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Project not found.", code: "PROJECT_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: session.user.id,
    projectId: params.projectId,
  };
}

export function handlePreviewRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof PreviewError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ProjectSessionError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message ?? "Invalid preview request.",
        code: "INVALID_PAYLOAD",
      },
      { status: 400 }
    );
  }
  console.error(
    `[preview/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    {
      error: "Unable to complete preview server request right now.",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
