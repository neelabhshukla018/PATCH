import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ProjectSessionError } from "@/lib/projects/types";
import { RecoveryError } from "@/lib/agent/recovery/recovery-types";
import { uuidSchema } from "@/lib/agent/recovery/recovery-schema";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import { redactRecoverySecrets } from "@/lib/agent/recovery/recovery-conflicts";

export async function requireAuthorizedRecoveryRequest(context: {
  params: Promise<{ projectId: string; recoveryId?: string }>;
}): Promise<
  | { ok: true; userId: string; projectId: string; recoveryId: string }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth;

  const { recoveryId } = await context.params;
  if (!recoveryId || !uuidSchema.safeParse(recoveryId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Recovery run not found.", code: "RECOVERY_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: auth.userId,
    projectId: auth.projectId,
    recoveryId,
  };
}

export function handleRecoveryRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof RecoveryError) {
    return NextResponse.json(
      {
        error: redactRecoverySecrets(error.message),
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ProjectSessionError) {
    return NextResponse.json(
      { error: redactRecoverySecrets(error.message), code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: error.issues[0]?.message ?? "Invalid request payload.",
        code: "INVALID_PAYLOAD",
        details: { issues: error.issues },
      },
      { status: 400 }
    );
  }

  const message =
    error instanceof Error
      ? redactRecoverySecrets(error.message)
      : "Unexpected recovery error.";
  console.error(`[recovery:${label}]`, message);
  return NextResponse.json(
    { error: "Internal recovery error.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
