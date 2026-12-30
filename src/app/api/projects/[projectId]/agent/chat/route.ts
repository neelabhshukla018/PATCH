import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerSession } from "@/lib/session";
import { runAgentChatStream } from "@/lib/agent/agent-service";
import type { AgentStreamEvent } from "@/lib/agent/types";
import { AgentError } from "@/lib/agent/types";
import { ProjectSessionError } from "@/lib/projects/types";

const localFileSchema = z.object({
  path: z.string().trim().min(1).max(500),
  content: z.string().max(48 * 1024),
  truncated: z.boolean().optional(),
  size: z.number().int().min(0).optional(),
});

const chatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Please enter a message.")
    .max(8_000, "Message is too long (8,000 character limit)."),
  conversationId: z.string().uuid().optional(),
  model: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9._-]+$/, "Invalid model identifier.")
    .optional(),
  localHandleActive: z.boolean().optional(),
  localFiles: z.array(localFileSchema).max(12).optional(),
  attachedFiles: z.array(localFileSchema).max(8).optional(),
});

// Lightweight in-memory per-user rate limit (20 requests / minute)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || now >= bucket.resetAt) {
    rateBuckets.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX) {
    return false;
  }
  bucket.count += 1;
  return true;
}

interface RouteContext {
  params: Promise<{ projectId: string }>;
}

function encodeSseEvent(event: AgentStreamEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

export async function POST(request: Request, context: RouteContext) {
  const session = await getServerSession();
  if (!session?.user?.id) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  if (!checkRateLimit(session.user.id)) {
    return NextResponse.json(
      {
        error: "Too many agent requests. Please wait a moment and try again.",
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  const { projectId } = await context.params;
  const rawBody = await request.json().catch(() => null);
  const parsed = chatRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Invalid chat request.",
        code: "INVALID_REQUEST",
      },
      { status: 400 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AgentStreamEvent) => {
        try {
          controller.enqueue(encoder.encode(encodeSseEvent(event)));
        } catch {
          // Stream already closed by client
        }
      };

      try {
        for await (const event of runAgentChatStream({
          userId: session.user.id,
          projectId,
          conversationId: parsed.data.conversationId,
          model: parsed.data.model,
          message: parsed.data.message,
          localFiles: parsed.data.localFiles,
          attachedFiles: parsed.data.attachedFiles,
          localHandleActive: parsed.data.localHandleActive,
          signal: request.signal,
        })) {
          send(event);
        }
      } catch (error) {
        if (error instanceof ProjectSessionError || error instanceof AgentError) {
          send({
            type: "error",
            code: error.code,
            message: error.message,
            status: error.status,
          });
        } else if (request.signal.aborted) {
          send({
            type: "error",
            code: "REQUEST_CANCELLED",
            message: "Generation stopped.",
            status: 499,
          });
        } else {
          console.error(
            "[agent/chat] Unexpected error:",
            error instanceof Error ? error.message : "unknown error"
          );
          send({
            type: "error",
            code: "AGENT_INTERNAL_ERROR",
            message: "Unable to complete agent response.",
            status: 500,
          });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Ignore close errors
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
