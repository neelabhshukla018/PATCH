import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ProjectSessionError } from "@/lib/projects/types";
import { VerificationError } from "@/lib/agent/verification/verification-types";
import { uuidSchema } from "@/lib/agent/verification/verification-schema";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";

export async function requireAuthorizedVerificationRequest(context: {
  params: Promise<{ projectId: string; runId?: string }>;
}): Promise<
  | { ok: true; userId: string; projectId: string; runId: string }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth;

  const { runId } = await context.params;
  if (!runId || !uuidSchema.safeParse(runId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Verification run not found.", code: "VERIFICATION_RUN_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: auth.userId,
    projectId: auth.projectId,
    runId,
  };
}

export function handleVerificationRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof VerificationError) {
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
    `[verification/${label}] Unexpected error:`,
    error instanceof Error ? error.message : "unknown error"
  );
  return NextResponse.json(
    {
      error: "Unable to complete verification operation right now.",
      code: "INTERNAL_ERROR",
    },
    { status: 500 }
  );
}
