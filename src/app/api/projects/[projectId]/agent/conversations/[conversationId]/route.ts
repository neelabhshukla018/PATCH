import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import {
  deleteProjectConversation,
  getProjectConversation,
  renameProjectConversation,
} from "@/lib/agent/conversations/conversation-service";
import { AgentError } from "@/lib/agent/types";
import { ProjectSessionError } from "@/lib/projects/types";

const renameSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(100),
});

interface RouteContext {
  params: Promise<{ projectId: string; conversationId: string }>;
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

    const { projectId, conversationId } = await context.params;
    const conversation = await getProjectConversation(
      session.user.id,
      projectId,
      conversationId
    );

    return NextResponse.json({ conversation });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/conversations/id] Failed to load conversation:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to load conversation." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const { projectId, conversationId } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = renameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid title payload." },
        { status: 400 }
      );
    }

    const conversation = await renameProjectConversation(
      session.user.id,
      projectId,
      conversationId,
      parsed.data.title
    );

    return NextResponse.json({ conversation });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/conversations/id] Failed to rename conversation:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to rename conversation." },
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

    const { projectId, conversationId } = await context.params;
    await deleteProjectConversation(
      session.user.id,
      projectId,
      conversationId
    );

    return NextResponse.json({ deleted: true, conversationId });
  } catch (error) {
    if (error instanceof ProjectSessionError || error instanceof AgentError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error(
      "[agent/conversations/id] Failed to delete conversation:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      { error: "Unable to delete conversation." },
      { status: 500 }
    );
  }
}
