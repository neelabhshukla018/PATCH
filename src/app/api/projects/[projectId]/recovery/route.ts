import { NextRequest, NextResponse } from "next/server";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import {
  createRecoveryPlanSchema,
  listRecoveriesQuerySchema,
} from "@/lib/agent/recovery/recovery-schema";
import {
  createRecoveryPlan,
  listRecoveryRuns,
} from "@/lib/agent/recovery/recovery-service";
import { handleRecoveryRouteError } from "@/lib/agent/recovery/recovery-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const query = listRecoveriesQuerySchema.parse({
      changeSetId: url.searchParams.get("changeSetId") ?? undefined,
      executionId: url.searchParams.get("executionId") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
    });

    const recoveries = await listRecoveryRuns({
      userId: auth.userId,
      projectId: auth.projectId,
      changeSetId: query.changeSetId,
      executionId: query.executionId,
      status: query.status,
      limit: query.limit,
    });

    return NextResponse.json({ recoveries }, { status: 200 });
  } catch (error) {
    return handleRecoveryRouteError("list", error);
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
    const payload = createRecoveryPlanSchema.parse(body);

    const recovery = await createRecoveryPlan({
      userId: auth.userId,
      projectId: auth.projectId,
      targetType: payload.targetType,
      targetId: payload.targetId,
      reason: payload.reason,
      title: payload.title,
      idempotencyKey: payload.idempotencyKey,
      itemKeys: payload.itemKeys,
    });

    return NextResponse.json({ recovery }, { status: 201 });
  } catch (error) {
    return handleRecoveryRouteError("create", error);
  }
}
