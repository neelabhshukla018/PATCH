import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { runImpactAnalysis } from "@/lib/agent/intelligence/impact-analyzer";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

const impactSchema = z
  .object({
    targetFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
    topic: z.string().trim().min(1).max(200).optional(),
  })
  .refine(
    (data) =>
      (data.targetFiles && data.targetFiles.length > 0) ||
      Boolean(data.topic && data.topic.length > 0),
    { message: "Provide targetFiles or a topic for impact analysis." }
  );

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = impactSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid impact analysis request.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { projectId } = await context.params;
    const latest = await getLatestProjectIntelligence(
      session.user.id,
      projectId
    );
    if (!latest?.intelligence) {
      return NextResponse.json(
        { error: "Project has not been scanned yet." },
        { status: 404 }
      );
    }

    const report = runImpactAnalysis({
      intelligence: latest.intelligence,
      targetFiles: parsed.data.targetFiles,
      topic: parsed.data.topic,
    });

    return NextResponse.json({ report });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/intelligence/impact] Failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to compute impact analysis." },
      { status: 500 }
    );
  }
}
