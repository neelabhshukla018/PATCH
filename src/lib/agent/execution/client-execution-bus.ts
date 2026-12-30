import {
  isDependencyInstallCommand,
  type CommandExecutionDetailDTO,
  type CommandExecutionStatus,
  type ExecutionProgressStage,
  type ExecutionStreamEvent,
} from "@/lib/agent/execution/execution-types";

export interface LiveProgressEntry {
  stage: ExecutionProgressStage;
  label: string;
  detail?: string;
  timestamp: string;
}

export interface LiveExecutionSnapshot {
  executionId: string;
  projectId: string;
  conversationId: string | null;
  displayCommand: string;
  status: CommandExecutionStatus;
  requiresApproval: boolean;
  approvedAt: string | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  exitCode: number | null;
  durationMs: number | null;
  timeoutMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  cacheSaved: boolean | null;
  verifiedPackageCount: number | null;
  progress: LiveProgressEntry[];
  lastSeq: number;
  createdAt: string;
  completedAt: string | null;
  updatedAt: string;
}

type BusListener = () => void;

interface ProjectBusState {
  snapshots: Map<string, LiveExecutionSnapshot>;
  listeners: Set<BusListener>;
  readinessListeners: Set<BusListener>;
  cachedList: LiveExecutionSnapshot[];
}

const projectStates = new Map<string, ProjectBusState>();
const EMPTY_EXECUTIONS: LiveExecutionSnapshot[] = [];

function getOrCreateProjectState(projectId: string): ProjectBusState {
  let state = projectStates.get(projectId);
  if (!state) {
    state = {
      snapshots: new Map(),
      listeners: new Set(),
      readinessListeners: new Set(),
      cachedList: [],
    };
    projectStates.set(projectId, state);
  }
  return state;
}

function rebuildCachedList(state: ProjectBusState): void {
  state.cachedList = Array.from(state.snapshots.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

function notifyListeners(state: ProjectBusState): void {
  rebuildCachedList(state);
  for (const listener of state.listeners) {
    listener();
  }
}

export function isInstallExecutionDTO(
  execution: Pick<CommandExecutionDetailDTO, "command" | "arguments">
): boolean {
  return isDependencyInstallCommand(execution.command, execution.arguments);
}

function extractMetadataFlags(execution: CommandExecutionDetailDTO): {
  cacheSaved: boolean | null;
  verifiedPackageCount: number | null;
} {
  const meta = execution.metadata;
  if (!meta || typeof meta !== "object") {
    return { cacheSaved: null, verifiedPackageCount: null };
  }
  return {
    cacheSaved: typeof meta.cacheSaved === "boolean" ? meta.cacheSaved : null,
    verifiedPackageCount:
      typeof meta.verifiedPackageCount === "number"
        ? meta.verifiedPackageCount
        : null,
  };
}

/**
 * Pure reducer that merges an ExecutionStreamEvent into a snapshot with
 * sequence-number deduplication so SSE reconnects never duplicate output or stages.
 */
export function applyStreamEventToSnapshot(
  current: LiveExecutionSnapshot | undefined,
  event: ExecutionStreamEvent,
  projectId: string
): LiveExecutionSnapshot | null {
  const now = new Date().toISOString();

  if (event.type === "meta") {
    const exec = event.execution;
    if (!isInstallExecutionDTO(exec)) return current ?? null;
    const seq = event.seq ?? 0;
    if (current && seq > 0 && seq <= current.lastSeq) return current;
    const { cacheSaved, verifiedPackageCount } = extractMetadataFlags(exec);
    return {
      executionId: exec.id,
      projectId: exec.projectId || projectId,
      conversationId: exec.conversationId,
      displayCommand: exec.displayCommand,
      status: exec.status,
      requiresApproval: exec.requiresApproval,
      approvedAt: exec.approvedAt,
      stdout: exec.stdout || current?.stdout || "",
      stderr: exec.stderr || current?.stderr || "",
      stdoutTruncated: exec.stdoutTruncated,
      stderrTruncated: exec.stderrTruncated,
      exitCode: exec.exitCode,
      durationMs: exec.durationMs,
      timeoutMs: exec.timeoutMs,
      errorCode: exec.errorCode,
      errorMessage: exec.errorMessage,
      cacheSaved,
      verifiedPackageCount,
      progress: current?.progress ?? [],
      lastSeq: seq > 0 ? seq : current?.lastSeq ?? 0,
      createdAt: exec.createdAt,
      completedAt: exec.completedAt,
      updatedAt: now,
    };
  }

  if (!current) return null;

  const seq = event.seq ?? 0;
  if (seq > 0 && seq <= current.lastSeq) {
    return current;
  }

  if (event.type === "status") {
    return {
      ...current,
      status: event.status,
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  if (event.type === "progress") {
    const alreadyExists = current.progress.some(
      (p) => p.stage === event.stage && p.label === event.label
    );
    const nextProgress = alreadyExists
      ? current.progress
      : [
          ...current.progress,
          {
            stage: event.stage,
            label: event.label,
            detail: event.detail,
            timestamp: event.timestamp,
          },
        ];
    return {
      ...current,
      progress: nextProgress,
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  if (event.type === "stdout") {
    return {
      ...current,
      stdout: current.stdout + event.chunk,
      stdoutTruncated: current.stdoutTruncated || Boolean(event.truncated),
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  if (event.type === "stderr") {
    return {
      ...current,
      stderr: current.stderr + event.chunk,
      stderrTruncated: current.stderrTruncated || Boolean(event.truncated),
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  if (event.type === "done") {
    const exec = event.execution;
    const { cacheSaved, verifiedPackageCount } = extractMetadataFlags(exec);
    return {
      ...current,
      status: exec.status,
      requiresApproval: exec.requiresApproval,
      approvedAt: exec.approvedAt,
      stdout: exec.stdout,
      stderr: exec.stderr,
      stdoutTruncated: exec.stdoutTruncated,
      stderrTruncated: exec.stderrTruncated,
      exitCode: exec.exitCode,
      durationMs: exec.durationMs,
      errorCode: exec.errorCode,
      errorMessage: exec.errorMessage,
      cacheSaved,
      verifiedPackageCount,
      completedAt: exec.completedAt,
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  if (event.type === "error") {
    return {
      ...current,
      errorCode: event.code,
      errorMessage: event.message,
      lastSeq: seq > 0 ? seq : current.lastSeq,
      updatedAt: now,
    };
  }

  return current;
}

export function publishExecutionRecord(execution: CommandExecutionDetailDTO): void {
  if (!isInstallExecutionDTO(execution)) return;
  const state = getOrCreateProjectState(execution.projectId);
  const existing = state.snapshots.get(execution.id);
  const { cacheSaved, verifiedPackageCount } = extractMetadataFlags(execution);

  state.snapshots.set(execution.id, {
    executionId: execution.id,
    projectId: execution.projectId,
    conversationId: execution.conversationId,
    displayCommand: execution.displayCommand,
    status: execution.status,
    requiresApproval: execution.requiresApproval,
    approvedAt: execution.approvedAt,
    stdout: execution.stdout || existing?.stdout || "",
    stderr: execution.stderr || existing?.stderr || "",
    stdoutTruncated: execution.stdoutTruncated,
    stderrTruncated: execution.stderrTruncated,
    exitCode: execution.exitCode,
    durationMs: execution.durationMs,
    timeoutMs: execution.timeoutMs,
    errorCode: execution.errorCode,
    errorMessage: execution.errorMessage,
    cacheSaved: cacheSaved ?? existing?.cacheSaved ?? null,
    verifiedPackageCount:
      verifiedPackageCount ?? existing?.verifiedPackageCount ?? null,
    progress: existing?.progress ?? [],
    lastSeq: existing?.lastSeq ?? 0,
    createdAt: execution.createdAt,
    completedAt: execution.completedAt,
    updatedAt: new Date().toISOString(),
  });

  notifyListeners(state);

  if (execution.status === "completed") {
    for (const listener of state.readinessListeners) {
      listener();
    }
  }
}

export function publishExecutionStreamEvent(
  projectId: string,
  executionId: string | undefined,
  event: ExecutionStreamEvent
): void {
  const targetId =
    event.type === "meta" || event.type === "done"
      ? event.execution.id
      : event.executionId ?? executionId;
  if (!targetId) return;

  const state = getOrCreateProjectState(projectId);
  const current = state.snapshots.get(targetId);
  const next = applyStreamEventToSnapshot(current, event, projectId);
  if (!next || next === current) return;

  state.snapshots.set(targetId, next);
  notifyListeners(state);

  if (event.type === "done" && event.execution.status === "completed") {
    for (const listener of state.readinessListeners) {
      listener();
    }
  }
}

export function dismissLiveExecution(
  projectId: string,
  executionId: string
): void {
  const state = projectStates.get(projectId);
  if (!state || !state.snapshots.has(executionId)) return;
  state.snapshots.delete(executionId);
  notifyListeners(state);
}

export function getLiveInstallExecutions(
  projectId: string
): LiveExecutionSnapshot[] {
  const state = projectStates.get(projectId);
  return state ? state.cachedList : EMPTY_EXECUTIONS;
}

export function getServerLiveInstallExecutions(): LiveExecutionSnapshot[] {
  return EMPTY_EXECUTIONS;
}

export function subscribeLiveExecutions(
  projectId: string,
  listener: BusListener
): () => void {
  const state = getOrCreateProjectState(projectId);
  state.listeners.add(listener);
  return () => {
    state.listeners.delete(listener);
  };
}

export function subscribeReadinessRefresh(
  projectId: string,
  listener: BusListener
): () => void {
  const state = getOrCreateProjectState(projectId);
  state.readinessListeners.add(listener);
  return () => {
    state.readinessListeners.delete(listener);
  };
}

export async function consumeExecutionSseStream(
  response: Response,
  onEvent: (event: ExecutionStreamEvent) => void
): Promise<void> {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIndex = buffer.indexOf("\n\n");
    while (sepIndex !== -1) {
      const frame = buffer.slice(0, sepIndex).trim();
      buffer = buffer.slice(sepIndex + 2);
      if (frame.startsWith("data:")) {
        const json = frame.slice(5).trim();
        if (json) {
          try {
            const event = JSON.parse(json) as ExecutionStreamEvent;
            onEvent(event);
          } catch {
            // Skip malformed frame
          }
        }
      }
      sepIndex = buffer.indexOf("\n\n");
    }
  }
}
