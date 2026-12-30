import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import {
  cancelProjectScan,
  getProjectScanById,
} from "@/lib/codebase/scan-service";
import { ProjectSessionError } from "@/lib/projects/types";

const uuidSchema = z.string().uuid();

interface RouteContext {
  params: Promise<{ projectId: string; scanId: string }>;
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

    const { projectId, scanId } = await context.params;
    if (!uuidSchema.safeParse(scanId).success) {
      return NextResponse.json({ error: "Scan not found." }, { status: 404 });
    }

    const scan = await getProjectScanById(session.user.id, projectId, scanId);
    return NextResponse.json({ scan, intelligence: scan.intelligence });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/scans/id] Failed to fetch scan:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load scan result." },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId, scanId } = await context.params;
    if (!uuidSchema.safeParse(scanId).success) {
      return NextResponse.json({ error: "Scan not found." }, { status: 404 });
    }

    const scan = await cancelProjectScan(session.user.id, projectId, scanId);
    return NextResponse.json({ scan });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/scans/id] Failed to cancel scan:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to cancel scan." },
      { status: 500 }
    );
  }
}
