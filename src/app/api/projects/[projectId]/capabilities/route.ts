import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/session";
import { getProjectSessionCapabilities } from "@/lib/projects/project-service";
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
    const result = await getProjectSessionCapabilities(
      session.user.id,
      projectId
    );

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[projects/capabilities] Failed to load project capabilities:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load project capabilities." },
      { status: 500 }
    );
  }
}
