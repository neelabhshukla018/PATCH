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
        let polling = false;
        let pollTicks = 0;
        let highestSeq = initialAfterSeq;
        const timers: {
          poll?: ReturnType<typeof setInterval>;
          heartbeat?: ReturnType<typeof setInterval>;
        } = {};
        let unsubscribe: () => void = () => {};
        const buffered: Array<{ seq: number; [key: string]: unknown }> = [];

        const cleanup = () => {
          if (timers.poll) clearInterval(timers.poll);
          if (timers.heartbeat) clearInterval(timers.heartbeat);
          unsubscribe();
        };

        const closeStream = () => {
          if (closed) return;
          closed = true;
          cleanup();
          try {
            controller.close();
          } catch {
            // ignore already closed stream
          }
        };

        const send = (payload: { seq: number; [key: string]: unknown }) => {
          if (closed || seenSeqs.has(payload.seq)) return;
          seenSeqs.add(payload.seq);
          if (payload.seq > highestSeq) {
            highestSeq = payload.seq;
          }
          try {
            controller.enqueue(
              encoder.encode(`id: ${payload.seq}\ndata: ${JSON.stringify(payload)}\n\n`)
            );
          } catch {
            closed = true;
            cleanup();
          }
        };

        // Subscribe before reading DB replay so events emitted during replay are never dropped.
        // Duplicates are prevented by `seenSeqs`.
        unsubscribe = subscribeExecutionEvents(execution.id, (evt) => {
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
          closeStream();
          return;
        }

        // 2. Multi-instance DB replay cursor: ensures events persisted by another server
        //    instance are delivered in sequence order without duplicates.
        timers.poll = setInterval(async () => {
          if (closed || polling) return;
          polling = true;
          pollTicks += 1;
          try {
            const nextEvents = await listExecutionEventsAfter(
              execution.id,
              highestSeq
            );
            for (const evt of nextEvents) {
              send(evt as unknown as { seq: number; [key: string]: unknown });
            }

            const sawTerminalEvent = nextEvents.some((evt) => {
              const type = String(evt.type);
              return (
                type === "execution.completed" ||
                type === "execution.failed" ||
                type === "execution.cancelled" ||
                type === "execution.partially_completed"
              );
            });

            if (sawTerminalEvent || pollTicks % 5 === 0) {
              const current = await getOwnedAgentExecution(
                auth.userId,
                auth.projectId,
                execution.id
              );
              if (isTerminalExecutionStatus(current.status)) {
                const tail = await listExecutionEventsAfter(
                  execution.id,
                  highestSeq
                );
                for (const evt of tail) {
                  send(evt as unknown as { seq: number; [key: string]: unknown });
                }
                closeStream();
              }
            }
          } catch {
            // Transient DB poll failure; keep stream open for next poll tick.
          } finally {
            polling = false;
          }
        }, 1_000);

        // 3. Keep-alive heartbeat for live stream
        timers.heartbeat = setInterval(() => {
          if (closed) {
            cleanup();
            return;
          }
          try {
            controller.enqueue(encoder.encode(": keep-alive\n\n"));
          } catch {
            closed = true;
            cleanup();
          }
        }, 15_000);

        request.signal.addEventListener("abort", () => {
          closeStream();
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
