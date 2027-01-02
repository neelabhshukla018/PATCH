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
      let polling = false;
      let eventSeq = 0;
      const seenKeys = new Set<string>();
      const timers: {
        poll?: ReturnType<typeof setInterval>;
        keepalive?: ReturnType<typeof setInterval>;
      } = {};
      let unsubscribe: () => void = () => {};

      const cleanup = () => {
        if (timers.poll) clearInterval(timers.poll);
        if (timers.keepalive) clearInterval(timers.keepalive);
        unsubscribe();
      };

      const closeStream = () => {
        if (closed) return;
        closed = true;
        cleanup();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const send = (event: string, data: unknown, dedupeKey?: string) => {
        if (closed) return;
        if (dedupeKey) {
          if (seenKeys.has(dedupeKey)) return;
          seenKeys.add(dedupeKey);
        }
        eventSeq += 1;
        try {
          controller.enqueue(
            encoder.encode(
              `id: ${eventSeq}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`
            )
          );
        } catch {
          closed = true;
          cleanup();
        }
      };

      const emitFromRunSnapshot = (run: typeof initialRun) => {
        const nowIso = new Date().toISOString();
        const terminal = isTerminalRunStatus(run.status);

        // Emit non-terminal run status before checks so clients see "running" first.
        if (!terminal) {
          send(
            "run.updated",
            {
              type: "run.updated",
              runId: run.id,
              timestamp: run.updatedAt ?? nowIso,
              payload: { status: run.status },
            },
            `run.status:${run.status}`
          );
        }

        for (const check of run.checks ?? []) {
          if (
            check.status === "running" ||
            check.status === "passed" ||
            check.status === "failed" ||
            check.status === "skipped" ||
            check.status === "cancelled" ||
            check.status === "timed_out" ||
            check.status === "not_available" ||
            check.status === "blocked"
          ) {
            send(
              "check.started",
              {
                type: "check.started",
                runId: run.id,
                timestamp: check.startedAt ?? nowIso,
                payload: {
                  checkKey: check.checkKey,
                  command: check.displayCommand,
                },
              },
              `check.started:${check.checkKey}`
            );
          }

          if (
            check.status === "passed" ||
            check.status === "failed" ||
            check.status === "skipped" ||
            check.status === "cancelled" ||
            check.status === "timed_out" ||
            check.status === "not_available" ||
            check.status === "blocked"
          ) {
            send(
              "check.completed",
              {
                type: "check.completed",
                runId: run.id,
                timestamp: check.completedAt ?? nowIso,
                payload: {
                  checkKey: check.checkKey,
                  status: check.status,
                  exitCode: check.exitCode,
                  durationMs: check.durationMs,
                },
              },
              `check.completed:${check.checkKey}:${check.status}`
            );
          }
        }

        if (terminal) {
          send(
            "run.updated",
            {
              type: "run.updated",
              runId: run.id,
              timestamp: run.updatedAt ?? nowIso,
              payload: { status: run.status },
            },
            `run.status:${run.status}`
          );
          const terminalEvent =
            run.status === "cancelled" ? "run.cancelled" : "run.completed";
          send(
            terminalEvent,
            {
              type: terminalEvent,
              runId: run.id,
              timestamp: run.completedAt ?? run.cancelledAt ?? nowIso,
              payload: { status: run.status, durationMs: run.durationMs },
            },
            `run.terminal:${run.status}`
          );
          return true;
        }
        return false;
      };

      send("snapshot", { status: initialRun.status, runId: initialRun.id });

      if (isTerminalRunStatus(initialRun.status)) {
        emitFromRunSnapshot(initialRun);
        send("done", { status: initialRun.status });
        closeStream();
        return;
      }

      // Seed current in-flight state so reconnects immediately receive persisted check progress
      emitFromRunSnapshot(initialRun);

      // Fast-path in-process listener (same instance)
      unsubscribe = subscribeVerificationEvents(initialRun.id, (evt) => {
        const key =
          evt.type === "check.started"
            ? `check.started:${String(evt.payload?.checkKey ?? "")}`
            : evt.type === "check.completed"
              ? `check.completed:${String(evt.payload?.checkKey ?? "")}:${String(evt.payload?.status ?? "")}`
              : evt.type === "run.updated"
                ? `run.status:${String(evt.payload?.status ?? "")}`
                : evt.type === "run.completed" || evt.type === "run.cancelled"
                  ? `run.terminal:${String(evt.payload?.status ?? evt.type)}`
                  : undefined;

        send(evt.type, evt, key);
        if (evt.type === "run.completed" || evt.type === "run.cancelled") {
          closeStream();
        }
      });

      // Multi-instance DB poll fallback so events persisted on another server instance
      // are delivered without relying on process-local memory.
      timers.poll = setInterval(async () => {
        if (closed || polling) return;
        polling = true;
        try {
          const latest = await getVerificationRun({
            userId: auth.userId,
            projectId: auth.projectId,
            runId: initialRun.id,
          });
          const terminal = emitFromRunSnapshot(latest);
          if (terminal) {
            send("done", { status: latest.status });
            closeStream();
          }
        } catch {
          // Transient DB poll failure; keep stream open for next poll tick.
        } finally {
          polling = false;
        }
      }, 1_000);

      timers.keepalive = setInterval(() => {
        if (closed) {
          cleanup();
          return;
        }
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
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
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
