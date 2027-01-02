// Lightweight in-process event bus for Stage 10.5 Verification SSE streams.

export interface VerificationStreamEvent {
  type:
    | "run.updated"
    | "check.started"
    | "check.completed"
    | "run.completed"
    | "run.cancelled";
  runId: string;
  timestamp: string;
  payload?: Record<string, unknown>;
}

type Listener = (event: VerificationStreamEvent) => void;

const busState = globalThis as unknown as {
  __patchVerificationListeners?: Map<string, Set<Listener>>;
};

function getListenersMap(): Map<string, Set<Listener>> {
  if (!busState.__patchVerificationListeners) {
    busState.__patchVerificationListeners = new Map();
  }
  return busState.__patchVerificationListeners;
}

export function subscribeVerificationEvents(
  runId: string,
  listener: Listener
): () => void {
  const map = getListenersMap();
  let set = map.get(runId);
  if (!set) {
    set = new Set();
    map.set(runId, set);
  }
  set.add(listener);
  return () => {
    const current = map.get(runId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) map.delete(runId);
  };
}

export function emitVerificationEvent(event: VerificationStreamEvent): void {
  const listeners = getListenersMap().get(event.runId);
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}
