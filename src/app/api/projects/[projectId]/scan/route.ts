import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { startProjectScan } from "@/lib/codebase/scan-service";
import type { ProjectIntelligence } from "@/lib/codebase/types";
import { ProjectSessionError } from "@/lib/projects/types";

const scanRequestSchema = z
  .object({
    force: z.boolean().optional(),
    maxFiles: z.number().int().min(10).max(5000).optional(),
    maxContentFiles: z.number().int().min(1).max(500).optional(),
    clientIntelligence: z.record(z.string(), z.unknown()).optional(),
  })
  .optional();

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    const parsed = scanRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid scan request payload." },
        { status: 400 }
      );
    }

    const data = parsed.data ?? {};
    let validatedClientIntel: ProjectIntelligence | undefined;
    if (data.clientIntelligence) {
      const candidate = data.clientIntelligence as unknown as ProjectIntelligence;
      if (
        candidate.projectId !== projectId ||
        candidate.source !== "local" ||
        !Array.isArray(candidate.files) ||
        !candidate.statistics ||
        typeof candidate.completeness !== "string"
      ) {
        return NextResponse.json(
          { error: "Invalid client intelligence snapshot." },
          { status: 400 }
        );
      }
      validatedClientIntel = candidate;
    }

    const result = await startProjectScan(session.user.id, projectId, {
      force: data.force,
      limits: {
        ...(data.maxFiles !== undefined ? { maxFiles: data.maxFiles } : {}),
        ...(data.maxContentFiles !== undefined
          ? { maxContentFiles: data.maxContentFiles }
          : {}),
      },
      clientIntelligence: validatedClientIntel,
    });

    return NextResponse.json(
      {
        scanId: result.scan.id,
        status: result.scan.status,
        completeness: result.scan.completeness,
        reusedActive: result.reusedActive,
        reusedCached: result.reusedCached,
        scan: result.scan,
        intelligence: result.scan.intelligence,
      },
      { status: result.reusedActive ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof ProjectSessionError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[codebase/scan] Scan failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to complete project scan." },
      { status: 500 }
    );
  }
}
