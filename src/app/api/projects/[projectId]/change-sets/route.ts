import { NextResponse } from "next/server";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import { handleChangeSetRouteError } from "@/lib/agent/changes/change-set-route-helpers";
import { createChangeSetSchema } from "@/lib/agent/changes/change-set-schema";
import {
  createChangeSet,
  listChangeSets,
} from "@/lib/agent/changes/change-set-service";
import type { ChangeSetStatus } from "@/lib/agent/changes/change-set-types";

const VALID_STATUSES = new Set<ChangeSetStatus>([
  "draft",
  "ready",
  "awaiting_approval",
  "approved",
  "applying",
  "applied",
  "partially_applied",
  "conflict",
  "failed",
  "rejected",
  "cancelled",
  "rolled_back",
]);

export async function GET(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const planId = url.searchParams.get("planId") ?? undefined;
    const rawStatus = url.searchParams.get("status") ?? undefined;
    const status =
      rawStatus && VALID_STATUSES.has(rawStatus as ChangeSetStatus)
        ? (rawStatus as ChangeSetStatus)
        : undefined;

    const changeSets = await listChangeSets({
      userId: auth.userId,
      projectId: auth.projectId,
      planId,
      status,
    });

    return NextResponse.json({ changeSets });
  } catch (error) {
    return handleChangeSetRouteError("list", error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = createChangeSetSchema.parse(body);

    const { changeSet, deduplicated } = await createChangeSet({
      userId: auth.userId,
      projectId: auth.projectId,
      title: parsed.title,
      description: parsed.description,
      planId: parsed.planId,
      conversationId: parsed.conversationId,
      executionId: parsed.executionId,
      idempotencyKey: parsed.idempotencyKey,
      items: parsed.items,
      runImpactAnalysis: parsed.runImpactAnalysis,
    });

    return NextResponse.json(
      { changeSet, deduplicated },
      { status: deduplicated ? 200 : 201 }
    );
  } catch (error) {
    return handleChangeSetRouteError("create", error);
  }
}
