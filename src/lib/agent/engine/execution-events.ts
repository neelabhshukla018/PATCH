import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { scrubSecretsFromValue } from "@/lib/agent/engine/execution-policy";
import type {
  ExecutionEventDTO,
  ExecutionEventType,
} from "@/lib/agent/engine/execution-types";

type EventSubscriber = (event: ExecutionEventDTO) => void;

const globalSubscribers =
  (globalThis as unknown as { __patchEngineEventSubs?: Map<string, Set<EventSubscriber>> })
    .__patchEngineEventSubs ?? new Map<string, Set<EventSubscriber>>();

(globalThis as unknown as { __patchEngineEventSubs?: Map<string, Set<EventSubscriber>> })
  .__patchEngineEventSubs = globalSubscribers;

export function subscribeExecutionEvents(
  executionId: string,
  listener: EventSubscriber
): () => void {
  let set = globalSubscribers.get(executionId);
  if (!set) {
    set = new Set();
    globalSubscribers.set(executionId, set);
  }
  set.add(listener);
  return () => {
    const current = globalSubscribers.get(executionId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      globalSubscribers.delete(executionId);
    }
  };
}

/**
 * Atomically increments `lastEventSeq` on AgentExecution, persists the scrubbed
 * event row, and notifies live SSE subscribers.
 */
export async function emitExecutionEvent(input: {
  executionId: string;
  type: ExecutionEventType;
  taskId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<ExecutionEventDTO> {
  const safePayload = scrubSecretsFromValue(
    input.payload ?? {}
  ) as Record<string, unknown>;

  const row = await prisma.$transaction(async (tx) => {
    const updated = await tx.agentExecution.update({
      where: { id: input.executionId },
      data: { lastEventSeq: { increment: 1 } },
      select: { lastEventSeq: true },
    });

    return tx.agentExecutionEvent.create({
      data: {
        executionId: input.executionId,
        seq: updated.lastEventSeq,
        type: input.type,
        taskId: input.taskId ?? null,
        payload: safePayload as Prisma.InputJsonValue,
      },
    });
  });

  const dto: ExecutionEventDTO = {
    id: row.id,
    executionId: row.executionId,
    seq: row.seq,
    type: row.type as ExecutionEventType,
    taskId: row.taskId,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  };

  const subs = globalSubscribers.get(input.executionId);
  if (subs) {
    for (const listener of subs) {
      try {
        listener(dto);
      } catch {
        // never let a disconnected SSE subscriber break execution
      }
    }
  }

  return dto;
}

export async function listExecutionEventsAfter(
  executionId: string,
  afterSeq = 0,
  limit = 500
): Promise<ExecutionEventDTO[]> {
  const rows = await prisma.agentExecutionEvent.findMany({
    where: {
      executionId,
      seq: { gt: afterSeq },
    },
    orderBy: { seq: "asc" },
    take: Math.min(Math.max(limit, 1), 1000),
  });

  return rows.map((row) => ({
    id: row.id,
    executionId: row.executionId,
    seq: row.seq,
    type: row.type as ExecutionEventType,
    taskId: row.taskId,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    createdAt: row.createdAt.toISOString(),
  }));
}
