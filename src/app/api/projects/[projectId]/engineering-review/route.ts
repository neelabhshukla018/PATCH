import { NextRequest, NextResponse } from "next/server";
import { requireAuthorizedProjectRequest } from "@/lib/agent/tools/services/route-helpers";
import {
  generateReportSchema,
  listReportsQuerySchema,
} from "@/lib/agent/review/review-schema";
import {
  generateEngineeringReport,
  listEngineeringReports,
} from "@/lib/agent/review/engineering-review-service";
import { handleEngineeringReviewRouteError } from "@/lib/agent/review/review-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const query = listReportsQuerySchema.parse({
      operationType: url.searchParams.get("operationType") ?? undefined,
      readinessStatus: url.searchParams.get("readinessStatus") ?? undefined,
      changeSetId: url.searchParams.get("changeSetId") ?? undefined,
      executionId: url.searchParams.get("executionId") ?? undefined,
      planId: url.searchParams.get("planId") ?? undefined,
      includeStale: url.searchParams.get("includeStale") ?? undefined,
      limit: url.searchParams.get("limit") ?? undefined,
      offset: url.searchParams.get("offset") ?? undefined,
    });

    const result = await listEngineeringReports({
      userId: auth.userId,
      projectId: auth.projectId,
      ...query,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return handleEngineeringReviewRouteError("list", error);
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
    const payload = generateReportSchema.parse(body);

    const report = await generateEngineeringReport({
      userId: auth.userId,
      projectId: auth.projectId,
      ...payload,
    });

    return NextResponse.json({ report }, { status: 201 });
  } catch (error) {
    return handleEngineeringReviewRouteError("generate", error);
  }
}
