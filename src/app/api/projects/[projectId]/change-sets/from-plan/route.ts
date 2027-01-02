import { NextResponse } from "next/server";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import { handleChangeSetRouteError } from "@/lib/agent/changes/change-set-route-helpers";
import { prepareFromPlanSchema } from "@/lib/agent/changes/change-set-schema";
import { prepareChangeSetFromPlan } from "@/lib/agent/changes/change-set-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = prepareFromPlanSchema.parse(body);

    const { changeSet, deduplicated } = await prepareChangeSetFromPlan({
      userId: auth.userId,
      projectId: auth.projectId,
      planId: parsed.planId,
      title: parsed.title,
      description: parsed.description,
      idempotencyKey: parsed.idempotencyKey,
    });

    return NextResponse.json(
      { changeSet, deduplicated },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (error) {
    return handleChangeSetRouteError("from-plan", error);
  }
}
