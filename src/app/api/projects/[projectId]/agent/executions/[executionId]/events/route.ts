import { getOwnedAgentExecution } from "@/lib/agent/engine/execution-manager";
import {
  listExecutionEventsAfter,
  subscribeExecutionEvents,
} from "@/lib/agent/engine/execution-events";
import { isTerminalExecutionStatus } from "@/lib/agent/engine/execution-state";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getOwnedAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );

    const url = new URL(request.url);
    const afterSeqParam = Number.parseInt(url.searchParams.get("afterSeq") ?? "0", 10);
    const lastEventIdHeader = Number.parseInt(
      request.headers.get("last-event-id") ?? "0",
      10
    );
    const initialAfterSeq = Math.max(
      0,
      Number.isFinite(afterSeqParam) ? afterSeqParam : 0,
      Number.isFinite(lastEventIdHeader) ? lastEventIdHeader : 0
    );

    const encoder = new TextEncoder();
    const seenSeqs = new Set<number>();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (payload: { seq: number; [key: string]: unknown }) => {
          if (seenSeqs.has(payload.seq)) return;
          seenSeqs.add(payload.seq);
          controller.enqueue(
            encoder.encode(`id: ${payload.seq}\ndata: ${JSON.stringify(payload)}\n\n`)
          );
        };

        // 1. Replay missed persisted events for reconnect/refresh recovery
        const missed = await listExecutionEventsAfter(
          execution.id,
          initialAfterSeq
        );
        for (const evt of missed) {
          send(evt as unknown as { seq: number; [key: string]: unknown });
        }

        if (isTerminalExecutionStatus(execution.status)) {
          controller.close();
          return;
        }

        // 2. Subscribe to live events with keep-alive heartbeat
        const unsubscribe = subscribeExecutionEvents(execution.id, (evt) => {
          try {
            send(evt as unknown as { seq: number; [key: string]: unknown });
          } catch {
            unsubscribe();
          }
        });

        const heartbeat = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
          } catch {
            clearInterval(heartbeat);
            unsubscribe();
          }
        }, 15_000);

        request.signal.addEventListener("abort", () => {
          clearInterval(heartbeat);
          unsubscribe();
          try {
            controller.close();
          } catch {
            // ignore already closed stream
          }
        });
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
  } catch (error) {
    return handleEngineRouteError("events", error);
  }
}
