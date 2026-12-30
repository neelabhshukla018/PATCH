import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { getAgentConfigurationStatus } from "@/lib/agent/agent-config";
import {
  createProjectConversation,
  listProjectConversations,
} from "@/lib/agent/conversations/conversation-service";
import { AgentError } from "@/lib/agent/types";
import { ProjectSessionError } from "@/lib/projects/types";

const createConversationSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
  })
  .optional();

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
    const conversations = await listProjectConversations(
      session.user.id,
      projectId
    );
    const providerStatus = getAgentConfigurationStatus();

    return NextResponse.json({
      conversations,
      providerStatus,
    });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/conversations] Failed to list conversations:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load agent conversations." },
      { status: 500 }
    );
  }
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
    const parsed = createConversationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid conversation payload." },
        { status: 400 }
      );
    }

    const conversation = await createProjectConversation(
      session.user.id,
      projectId,
      parsed.data?.title
    );

    return NextResponse.json({ conversation }, { status: 201 });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/conversations] Failed to create conversation:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to create conversation." },
      { status: 500 }
    );
  }
}
