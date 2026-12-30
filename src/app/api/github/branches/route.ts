import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { listRepositoryBranches } from "@/lib/github-app";

const querySchema = z.object({
  installationDbId: z.string().uuid(),
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(120),
});

export async function GET(request: Request) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      installationDbId: url.searchParams.get("installationDbId"),
      owner: url.searchParams.get("owner"),
      repo: url.searchParams.get("repo"),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid repository parameters." },
        { status: 400 }
      );
    }

    const installation = await prisma.gitHubInstallation.findFirst({
      where: {
        id: parsed.data.installationDbId,
        userId: session.user.id,
      },
      select: { installationId: true },
    });

    if (!installation) {
      return NextResponse.json(
        { error: "GitHub installation not found for this account." },
        { status: 404 }
      );
    }

    const branches = await listRepositoryBranches(
      installation.installationId,
      parsed.data.owner,
      parsed.data.repo
    );

    return NextResponse.json({ branches });
  } catch (error) {
    console.error(
      "[github] Branch lookup failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load branches for this repository." },
      { status: 500 }
    );
  }
}
