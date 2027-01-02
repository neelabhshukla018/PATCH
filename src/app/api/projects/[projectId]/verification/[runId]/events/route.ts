import { NextRequest } from "next/server";
import { getVerificationRun } from "@/lib/agent/verification/verification-service";
import { subscribeVerificationEvents } from "@/lib/agent/verification/verification-events";
import { isTerminalRunStatus } from "@/lib/agent/verification/verification-lifecycle";
import {
  handleVerificationRouteError,
  requireAuthorizedVerificationRequest,
} from "@/lib/agent/verification/verification-route-helpers";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ projectId: string; runId: string }> }
) {
  const auth = await requireAuthorizedVerificationRequest(context);
  if (!auth.ok) return auth.response;

  let initialRun;
  try {
    initialRun = await getVerificationRun({
      userId: auth.userId,
      projectId: auth.projectId,
      runId: auth.runId,
    });
  } catch (error) {
    return handleVerificationRouteError("events", error);
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          closed = true;
        }
      };

      send("snapshot", { status: initialRun.status, runId: initialRun.id });

      if (isTerminalRunStatus(initialRun.status)) {
        send("done", { status: initialRun.status });
        closed = true;
        controller.close();
        return;
      }

      const unsubscribe = subscribeVerificationEvents(initialRun.id, (evt) => {
        send(evt.type, evt);
        if (evt.type === "run.completed" || evt.type === "run.cancelled") {
          unsubscribe();
          clearInterval(keepalive);
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          }
        }
      });

      const keepalive = setInterval(() => {
        if (closed) {
          clearInterval(keepalive);
          return;
        }
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          closed = true;
          clearInterval(keepalive);
          unsubscribe();
        }
      }, 15_000);

      request.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(keepalive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
