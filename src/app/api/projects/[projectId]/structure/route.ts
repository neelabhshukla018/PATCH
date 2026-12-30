import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import {
  getProjectSessionStructure,
  refreshProjectSessionStructure,
} from "@/lib/projects/project-service";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    const url = new URL(request.url);
    const shouldRefresh = url.searchParams.get("refresh") === "true";
    const structure = shouldRefresh
      ? await refreshProjectSessionStructure(session.user.id, projectId)
      : await getProjectSessionStructure(session.user.id, projectId);

    return NextResponse.json(
      { structure },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects/structure] Failed to load project structure:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load project structure." },
      { status: 500 }
    );
  }
}
