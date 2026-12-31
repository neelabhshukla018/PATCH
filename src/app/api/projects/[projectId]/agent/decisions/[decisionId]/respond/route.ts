import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { respondDecisionSchema } from "@/lib/agent/decisions/decision-types";
import { respondToAgentDecision } from "@/lib/agent/decisions/decision-service";
import { AgentError } from "@/lib/agent/types";
import { ProjectSessionError } from "@/lib/projects/types";

interface RouteContext {
  params: Promise<{ projectId: string; decisionId: string }>;
}

const uuidSchema = z.string().uuid();

export async function POST(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { projectId, decisionId } = await context.params;
  if (!uuidSchema.safeParse(decisionId).success) {
    return NextResponse.json(
      { error: "Invalid decision ID.", code: "INVALID_DECISION_ID" },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = respondDecisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Invalid decision response.",
        code: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  try {
    const result = await respondToAgentDecision({
      userId: session.user.id,
      projectId,
      decisionId,
      action: parsed.data.action,
      selectedOptionId: parsed.data.selectedOptionId,
      note: parsed.data.note,
      submissionKey: parsed.data.submissionKey,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      const authoritativeDecision =
        error instanceof AgentError && error.details?.decision
          ? { decision: error.details.decision }
          : {};
      return NextResponse.json(
        { error: error.message, code: error.code, ...authoritativeDecision },
        { status: error.status }
      );
    }
    console.error("[agent/decisions/respond POST] Error:", error);
    return NextResponse.json(
      { error: "Unable to submit decision." },
      { status: 500 }
    );
  }
}
