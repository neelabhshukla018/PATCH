import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

const querySchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("neighborhood"),
    filePath: z.string().trim().min(1).max(512),
  }),
  z.object({
    mode: z.literal("symbols"),
    query: z.string().trim().min(1).max(160),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  z.object({
    mode: z.literal("topic"),
    topic: z.string().trim().min(1).max(160),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  z.object({
    mode: z.literal("tests"),
    filePaths: z.array(z.string().trim().min(1).max(512)).min(1).max(50),
  }),
]);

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
    const parsed = querySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid intelligence query.", details: parsed.error.flatten() },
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

    const graph = createRelationshipGraph(latest.intelligence);
    const q = parsed.data;

    if (q.mode === "neighborhood") {
      return NextResponse.json({
        mode: "neighborhood",
        result: graph.getNeighborhood(q.filePath),
      });
    }
    if (q.mode === "symbols") {
      return NextResponse.json({
        mode: "symbols",
        result: graph.searchSymbols(q.query, q.limit ?? 30),
      });
    }
    if (q.mode === "topic") {
      return NextResponse.json({
        mode: "topic",
        result: graph.findRelatedFilesByTopic(q.topic, q.limit ?? 40),
      });
    }
    return NextResponse.json({
      mode: "tests",
      result: graph.findTestsForFiles(q.filePaths),
    });
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/intelligence/query] Failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to query project intelligence graph." },
      { status: 500 }
    );
  }
}
