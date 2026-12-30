import { NextResponse } from "next/server";
import {
  getApprovedPlanFileContext,
  getProjectFileCapabilities,
  readProjectDirectoryOp,
  searchProjectFilesOp,
} from "@/lib/agent/tools/services/file-operation-service";
import {
  handleFileRouteError,
  requireAuthorizedProjectRequest,
} from "@/lib/agent/tools/services/route-helpers";
import { uuidSchema } from "@/lib/agent/tools/types/file-operation-schema";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedProjectRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(request.url);
    const query = url.searchParams.get("q")?.trim();
    const dirPath = url.searchParams.get("path")?.trim() ?? "";
    const planId = url.searchParams.get("planId")?.trim();

    if (planId) {
      if (!uuidSchema.safeParse(planId).success) {
        return NextResponse.json(
          { error: "Invalid plan identifier.", code: "INVALID_PLAN_CONTEXT" },
          { status: 400 }
        );
      }
      const planContext = await getApprovedPlanFileContext({
        userId: auth.userId,
        projectId: auth.projectId,
        planId,
      });
      return NextResponse.json(planContext);
    }

    const capabilities = await getProjectFileCapabilities(
      auth.userId,
      auth.projectId
    );

    if (query) {
      const searchResult = await searchProjectFilesOp({
        userId: auth.userId,
        projectId: auth.projectId,
        query,
      });
      return NextResponse.json({
        capabilities,
        search: searchResult,
      });
    }

    const directory = await readProjectDirectoryOp({
      userId: auth.userId,
      projectId: auth.projectId,
      path: dirPath,
    });

    return NextResponse.json({
      capabilities,
      directory,
    });
  } catch (error) {
    return handleFileRouteError("list", error);
  }
}
