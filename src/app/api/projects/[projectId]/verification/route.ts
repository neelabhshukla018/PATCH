import { NextRequest, NextResponse } from "next/server";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import {
  createVerificationRunSchema,
  listVerificationRunsQuerySchema,
} from "@/lib/agent/verification/verification-schema";
import {
  createVerificationRun,
  listVerificationRuns,
} from "@/lib/agent/verification/verification-service";
import { handleVerificationRouteError } from "@/lib/agent/verification/verification-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const query = listVerificationRunsQuerySchema.parse({
      changeSetId: url.searchParams.get("changeSetId") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
    });

    const runs = await listVerificationRuns({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: query.changeSetId,
      limit: query.limit,
    });

    return NextResponse.json({ runs }, { status: 200 });
  } catch (error) {
    return handleVerificationRouteError("list", error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const payload = createVerificationRunSchema.parse(body);

    const run = await createVerificationRun({
      userId: auth.userId,
      projectId: auth.projectId,
      title: payload.title,
      changeSetId: payload.changeSetId,
      baselineRunId: payload.baselineRunId,
      changedFiles: payload.changedFiles,
      idempotencyKey: payload.idempotencyKey,
      maxConcurrency: payload.maxConcurrency,
      previousFailureKeys: payload.previousFailureKeys,
      engineeringPlanRequirements: payload.engineeringPlanRequirements,
      autoStart: payload.autoStart,
      approvalPlanId: payload.approvalPlanId,
      approvalPlanVersion: payload.approvalPlanVersion,
      approvalDecisionId: payload.approvalDecisionId,
    });

    return NextResponse.json({ run }, { status: 201 });
  } catch (error) {
    return handleVerificationRouteError("create", error);
  }
}
