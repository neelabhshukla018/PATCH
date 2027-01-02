import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ProjectSessionError } from "@/lib/projects/types";
import { EngineeringReviewError } from "@/lib/agent/review/review-types";
import { uuidSchema } from "@/lib/agent/review/review-schema";
import { redactReviewText } from "@/lib/agent/review/review-redaction";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";

export async function requireAuthorizedEngineeringReviewRequest(context: {
  params: Promise<{ projectId: string; reportId?: string }>;
}): Promise<
  | { ok: true; userId: string; projectId: string; reportId: string }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth;

  const { reportId } = await context.params;
  if (!reportId || !uuidSchema.safeParse(reportId).success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Engineering report not found.", code: "REPORT_NOT_FOUND" },
        { status: 404 }
      ),
    };
  }

  return {
    ok: true,
    userId: auth.userId,
    projectId: auth.projectId,
    reportId,
  };
}

export function handleEngineeringReviewRouteError(
  label: string,
  error: unknown
): NextResponse {
  if (error instanceof EngineeringReviewError) {
    return NextResponse.json(
      {
        error: redactReviewText(error.message),
        code: error.code,
        ...(error.details ? { details: error.details } : {}),
      },
      { status: error.status }
    );
  }
  if (error instanceof ProjectSessionError) {
    return NextResponse.json(
      { error: redactReviewText(error.message), code: error.code },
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
      ? redactReviewText(error.message)
      : "Unexpected engineering review error.";
  console.error(`[engineering-review:${label}]`, message);
  return NextResponse.json(
    { error: "Internal engineering review error.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
