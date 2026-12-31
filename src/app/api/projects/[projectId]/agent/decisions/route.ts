import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { createDecisionSchema } from "@/lib/agent/decisions/decision-types";
import {
  createAgentDecision,
  listConversationDecisions,
} from "@/lib/agent/decisions/decision-service";
import { AgentError } from "@/lib/agent/types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

const uuidSchema = z.string().uuid();

export async function GET(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { projectId } = await context.params;
  const url = new URL(request.url);
  const conversationId = url.searchParams.get("conversationId");
  if (!conversationId || !uuidSchema.safeParse(conversationId).success) {
    return NextResponse.json(
      { error: "Valid conversationId query parameter is required." },
      { status: 400 }
    );
  }

  try {
    const decisions = await listConversationDecisions(
      session.user.id,
      projectId,
      conversationId
    );
    return NextResponse.json({ decisions });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("[agent/decisions GET] Error:", error);
    return NextResponse.json(
      { error: "Unable to load decisions." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { projectId } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = createDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Invalid decision payload.",
        code: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  try {
    const decision = await createAgentDecision({
      userId: session.user.id,
      projectId,
      ...parsed.data,
    });
    return NextResponse.json({ decision }, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("[agent/decisions POST] Error:", error);
    return NextResponse.json(
      { error: "Unable to create decision." },
      { status: 500 }
    );
  }
}
