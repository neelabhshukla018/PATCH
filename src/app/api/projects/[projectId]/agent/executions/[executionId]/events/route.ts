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
        let closed = false;
        let replaying = true;
        const buffered: Array<{ seq: number; [key: string]: unknown }> = [];

        const send = (payload: { seq: number; [key: string]: unknown }) => {
          if (closed || seenSeqs.has(payload.seq)) return;
          seenSeqs.add(payload.seq);
          try {
            controller.enqueue(
              encoder.encode(`id: ${payload.seq}\ndata: ${JSON.stringify(payload)}\n\n`)
            );
          } catch {
            closed = true;
          }
        };

        // Subscribe before reading DB replay so events emitted during replay are never dropped.
        // Duplicates are prevented by `seenSeqs`.
        const unsubscribe = subscribeExecutionEvents(execution.id, (evt) => {
          const payload = evt as unknown as { seq: number; [key: string]: unknown };
          if (replaying) {
            buffered.push(payload);
            return;
          }
          send(payload);
        });

        // 1. Replay missed persisted events for reconnect/refresh recovery
        const missed = await listExecutionEventsAfter(
          execution.id,
          initialAfterSeq
        );
        for (const evt of missed) {
          send(evt as unknown as { seq: number; [key: string]: unknown });
        }

        // Flush any live events captured during replay in sequence order
        replaying = false;
        buffered.sort((a, b) => a.seq - b.seq);
        for (const evt of buffered) {
          send(evt);
        }
        buffered.length = 0;

        if (isTerminalExecutionStatus(execution.status)) {
          unsubscribe();
          if (!closed) {
            closed = true;
            controller.close();
          }
          return;
        }

        // 2. Keep-alive heartbeat for live stream
        const heartbeat = setInterval(() => {
          if (closed) {
            clearInterval(heartbeat);
            unsubscribe();
            return;
          }
          try {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
          } catch {
            closed = true;
            clearInterval(heartbeat);
            unsubscribe();
          }
        }, 15_000);

        request.signal.addEventListener("abort", () => {
          closed = true;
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
