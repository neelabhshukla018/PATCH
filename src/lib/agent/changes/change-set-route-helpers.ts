import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ProjectSessionError } from "@/lib/projects/types";
import { FileOperationError } from "@/lib/agent/tools/types/file-operation-types";
import { ChangeSetError } from "@/lib/agent/changes/change-set-types";
import { ReviewError } from "@/lib/agent/changes/review-types";
import { uuidSchema } from "@/lib/agent/changes/change-set-schema";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";

export async function requireAuthorizedChangeSetRequest(context: {
  params: Promise<{ projectId: string; changeSetId?: string }>;
}): Promise<
  | { ok: true; userId: string; projectId: string; changeSetId: string }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth;

  const { changeSetId } = await context.params;
  if (!changeSetId || !uuidSchema.safeParse(changeSetId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Change Set not found.", code: "CHANGE_SET_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: auth.userId,
    projectId: auth.projectId,
    changeSetId,
  };
}

export function handleChangeSetRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof ReviewError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ChangeSetError) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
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
    `[change-sets/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    { error: "Unable to complete Change Set operation right now.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
