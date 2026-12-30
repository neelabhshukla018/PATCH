import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getServerSession } from "@/lib/session";
import { ProjectSessionError } from "@/lib/projects/types";
import { FileOperationError } from "@/lib/agent/tools/types/file-operation-types";
import { uuidSchema } from "@/lib/agent/tools/types/file-operation-schema";

export async function requireAuthorizedProjectRequest(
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

  const { projectId } = await context.params;
  if (!uuidSchema.safeParse(projectId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Project not found.", code: "NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return { ok: true, userId: session.user.id, projectId };
}

export function handleFileRouteError(label: string, error: unknown): NextResponse {
  if (error instanceof FileOperationError) {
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
        error: error.issues[0]?.message ?? "Invalid request payload.",
        code: "INVALID_PAYLOAD",
      },
      { status: 400 }
    );
  }
  console.error(
    `[files/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    { error: "Unable to complete file operation right now.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
