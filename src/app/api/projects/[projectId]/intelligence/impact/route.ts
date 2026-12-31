import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "@/lib/session";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { runImpactAnalysis } from "@/lib/agent/intelligence/impact-analyzer";
import { analyzeProjectWideChange } from "@/lib/agent/intelligence/change-understanding-engine";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import { ProjectSessionError, fromDbProjectSource } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

const impactSchema = z
  .object({
    request: z.string().trim().min(1).max(2000).optional(),
    targetFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
    topic: z.string().trim().min(1).max(200).optional(),
    maxDepth: z.number().int().min(1).max(8).optional(),
    maxNodes: z.number().int().min(10).max(500).optional(),
    maxEdges: z.number().int().min(10).max(1000).optional(),
    conversationId: z.string().uuid().optional(),
  })
  .refine(
    (data) =>
      Boolean(data.request && data.request.length > 0) ||
      (data.targetFiles && data.targetFiles.length > 0) ||
      Boolean(data.topic && data.topic.length > 0),
    { message: "Provide a request, targetFiles, or topic for impact analysis." }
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
        {
          error: "Invalid impact analysis request.",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { projectId } = await context.params;
    const userId = session.user.id;

    // Stage 10.1 Project-Wide Change Understanding mode (strictly read-only)
    if (parsed.data.request) {
      const project = await validateProjectOwnership(userId, projectId);
      const latest = await getLatestProjectIntelligence(userId, projectId);
      const recentFileOperations = await prisma.fileOperationRecord
        .findMany({
          where: {
            projectId,
            userId,
            status: { in: ["APPLIED", "ROLLED_BACK"] },
          },
          select: {
            path: true,
            createdAt: true,
            status: true,
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
        .catch(() => []);

      const analysis = analyzeProjectWideChange({
        projectId,
        projectSource: fromDbProjectSource(project.source),
        request: parsed.data.request,
        intelligence: latest?.intelligence ?? null,
        scanStatus: latest?.status ?? "not_scanned",
        recentFileOperations,
        targetFiles: parsed.data.targetFiles,
        limits: {
          ...(parsed.data.maxDepth !== undefined
            ? { maxDepth: parsed.data.maxDepth }
            : {}),
          ...(parsed.data.maxNodes !== undefined
            ? { maxNodes: parsed.data.maxNodes }
            : {}),
          ...(parsed.data.maxEdges !== undefined
            ? { maxEdges: parsed.data.maxEdges }
            : {}),
        },
      });

      const report = latest?.intelligence
        ? runImpactAnalysis({
            intelligence: latest.intelligence,
            targetFiles:
              parsed.data.targetFiles && parsed.data.targetFiles.length > 0
                ? parsed.data.targetFiles
                : analysis.directlyAffectedFiles.map((f) => f.filePath),
            topic: parsed.data.topic,
          })
        : null;

      return NextResponse.json({
        analysis,
        report,
      });
    }

    // Legacy Stage 9.3 targeted file / topic impact analysis
    const latest = await getLatestProjectIntelligence(userId, projectId);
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
