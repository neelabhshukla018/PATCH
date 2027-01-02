import { NextRequest, NextResponse } from "next/server";
import { getEngineeringReport } from "@/lib/agent/review/engineering-review-service";
import {
  exportReportAsJSON,
  exportReportAsMarkdown,
} from "@/lib/agent/review/report-export";
import { exportFormatSchema } from "@/lib/agent/review/review-schema";
import {
  handleEngineeringReviewRouteError,
  requireAuthorizedEngineeringReviewRequest,
} from "@/lib/agent/review/review-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; reportId: string }> }
) {
  const auth = await requireAuthorizedEngineeringReviewRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const format = exportFormatSchema.parse(url.searchParams.get("format") ?? "json");

    const report = await getEngineeringReport({
      userId: auth.userId,
      projectId: auth.projectId,
      reportId: auth.reportId,
      checkFreshness: true,
    });

    if (format === "markdown") {
      const md = exportReportAsMarkdown(report);
      return new NextResponse(md, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="engineering-report-${report.id.slice(0, 8)}-v${report.version}.md"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const exported = exportReportAsJSON(report);
    return NextResponse.json(exported, {
      status: 200,
      headers: {
        "Content-Disposition": `attachment; filename="engineering-report-${report.id.slice(0, 8)}-v${report.version}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleEngineeringReviewRouteError("export", error);
  }
}
