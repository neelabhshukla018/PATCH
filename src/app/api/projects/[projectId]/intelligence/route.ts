import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    const latest = await getLatestProjectIntelligence(
      session.user.id,
      projectId
    );

    if (!latest) {
      return NextResponse.json({
        status: "not_scanned",
        scan: null,
        intelligence: null,
      });
    }

    return NextResponse.json({
      status: latest.status,
      scan: latest,
      intelligence: latest.intelligence,
    });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/intelligence] Failed to load intelligence:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load project intelligence." },
      { status: 500 }
    );
  }
}
