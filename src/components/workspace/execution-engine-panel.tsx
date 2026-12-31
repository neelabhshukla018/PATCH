"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileCode2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import type {
  AgentExecutionDetailDTO,
  AgentExecutionStatus,
  AgentExecutionSummaryDTO,
  AgentExecutionTaskStatus,
  AgentVerificationStatus,
  ExecutionEventDTO,
} from "@/lib/agent/engine/execution-types";

interface ExecutionEnginePanelProps {
  projectId: string;
  projectName: string;
  initialExecutionId?: string | null;
  onOpenFile?: (filePath: string) => void;
}

const EXEC_STATUS_META: Record<
  AgentExecutionStatus,
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  planning: { label: "Planning", className: "bg-[#eef3ff] text-[#294c9e]" },
  awaiting_approval: {
    label: "Awaiting approval",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  approved: { label: "Approved", className: "bg-[#edf5e4] text-[#3f6b18]" },
  running: { label: "Running", className: "bg-[#eef3ff] text-[#294c9e]" },
  paused: { label: "Paused", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  recovering: { label: "Recovering", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  completed: { label: "Completed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  partially_completed: {
    label: "Partial",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  cancelled: { label: "Cancelled", className: "bg-[#f3f2ed] text-[#8b8980]" },
};

const TASK_STATUS_META: Record<
  AgentExecutionTaskStatus,
  { label: string; className: string }
> = {
  pending: { label: "pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  ready: { label: "ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  running: { label: "running", className: "bg-[#eef3ff] text-[#294c9e]" },
  completed: { label: "completed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  skipped: {
    label: "skipped",
    className: "bg-[#f3f2ed] text-[#8b8980] line-through",
  },
  blocked: { label: "blocked", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  awaiting_approval: {
    label: "approval",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
};

const VERIFY_STATUS_META: Record<
  AgentVerificationStatus,
  { label: string; className: string }
> = {
  pending: { label: "unverified", className: "bg-[#f3f2ed] text-[#8b8980]" },
  running: { label: "verifying…", className: "bg-[#eef3ff] text-[#294c9e]" },
  passed: { label: "verified", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "verify failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  not_available: {
    label: "no checks",
    className: "bg-[#f3f2ed] text-[#5c5b55]",
  },
  skipped: { label: "skipped", className: "bg-[#f3f2ed] text-[#8b8980]" },
};

function formatDuration(startedAt: string | null, completedAt: string | null) {
  if (!startedAt) return "—";
  const start = new Date(startedAt).getTime();
  const end = completedAt ? new Date(completedAt).getTime() : Date.now();
  const secs = Math.max(0, Math.floor((end - start) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  return `${mins}m ${secs % 60}s`;
}

function formatEventMessage(evt: ExecutionEventDTO): string {
  const p = evt.payload ?? {};
  switch (evt.type) {
    case "execution.created":
      return `Execution created (${String(p.taskCount ?? 0)} tasks)`;
    case "execution.awaiting_approval":
      return "Waiting for human approval before proceeding";
    case "execution.approved":
      return "Execution plan approved by user";
    case "execution.started":
      return "Execution started";
    case "execution.paused":
      return "Execution paused by user";
    case "execution.resumed":
      return "Execution resumed";
    case "execution.cancelled":
      return "Execution cancelled";
    case "execution.completed":
      return "All tasks completed";
    case "execution.partially_completed":
      return "Execution finished with partial results";
    case "execution.failed":
      return `Execution failed${p.error ? `: ${String(p.error)}` : ""}`;
    case "task.started":
      return `Started ${String(p.taskKey ?? "task")} (attempt ${String(p.attempt ?? 1)})`;
    case "task.progress":
      return `Calling ${String(p.toolName ?? "tool")} (${String(p.step ?? 1)}/${String(p.maxToolCalls ?? "?")})`;
    case "task.completed":
      return `Completed ${String(p.taskKey ?? "task")} — ${String(p.verificationStatus ?? "unverified")}`;
    case "task.failed":
      return `Failed ${String(p.taskKey ?? "task")}: ${String(p.errorMessage ?? "")}`;
    case "task.skipped":
      return `Skipped ${String(p.taskKey ?? "task")}`;
    case "tool.started":
      return `Running tool ${String(p.toolName ?? "")}`;
    case "tool.completed":
      return `Tool ${String(p.toolName ?? "")} completed (${String(p.durationMs ?? 0)}ms)`;
    case "tool.failed":
      return `Tool ${String(p.toolName ?? "")} failed: ${String(p.error ?? "")}`;
    case "verification.started":
      return `Verifying with ${String(p.command ?? "check")}`;
    case "verification.completed":
      return `Verification ${String(p.status ?? "")}${p.command ? ` (${String(p.command)})` : ""}`;
    case "recovery.started":
      return `Recovery attempt #${String(p.recoveryAttempt ?? 1)} for ${String(p.taskKey ?? "task")}`;
    case "approval.required":
      return `Approval required: ${String(p.toolName ?? p.kind ?? "operation")}`;
    case "approval.resolved":
      return `Approval ${String(p.decision ?? "resolved")}`;
    default:
      return evt.type;
  }
}

export function ExecutionEnginePanel({
  projectId,
  projectName,
  initialExecutionId,
  onOpenFile,
}: ExecutionEnginePanelProps) {
  const [executions, setExecutions] = useState<AgentExecutionSummaryDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialExecutionId ?? null
  );
  const [detail, setDetail] = useState<AgentExecutionDetailDTO | null>(null);
  const [events, setEvents] = useState<ExecutionEventDTO[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newRequest, setNewRequest] = useState("");
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(
    new Set()
  );
  const [streamConnected, setStreamConnected] = useState(false);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const lastSeqRef = useRef<number>(0);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/agent/executions`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load executions.");
      const list = (data.executions ?? []) as AgentExecutionSummaryDTO[];
      setExecutions(list);
      setSelectedId((prev) => prev ?? list[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load executions.");
    } finally {
      setLoadingList(false);
    }
  }, [projectId]);

  const loadDetail = useCallback(
    async (execId: string) => {
      setLoadingDetail(true);
      try {
        const res = await fetch(
          `/api/projects/${projectId}/agent/executions/${execId}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load execution.");
        const loaded = data.execution as AgentExecutionDetailDTO;
        setDetail(loaded);
        seenSeqsRef.current = new Set(loaded.events.map((e) => e.seq));
        lastSeqRef.current = loaded.lastEventSeq;
        setEvents(loaded.events);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load execution.");
      } finally {
        setLoadingDetail(false);
      }
    },
    [projectId]
  );

  const detailStatus = detail?.status ?? null;

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/agent/executions`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load executions.");
        if (!active) return;
        const list = (data.executions ?? []) as AgentExecutionSummaryDTO[];
        setExecutions(list);
        setSelectedId((prev) => prev ?? list[0]?.id ?? null);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load executions.");
        }
      } finally {
        if (active) setLoadingList(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      return () => {
        active = false;
      };
    }
    const run = async () => {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/agent/executions/${selectedId}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load execution.");
        if (!active) return;
        const loaded = data.execution as AgentExecutionDetailDTO;
        setDetail(loaded);
        seenSeqsRef.current = new Set(loaded.events.map((e) => e.seq));
        lastSeqRef.current = loaded.lastEventSeq;
        setEvents(loaded.events);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load execution.");
        }
      } finally {
        if (active) setLoadingDetail(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [projectId, selectedId]);

  // Live SSE subscription with reconnect & deduplication by sequence number
  useEffect(() => {
    if (!selectedId || !detailStatus) return;
    if (
      detailStatus === "completed" ||
      detailStatus === "cancelled" ||
      detailStatus === "failed" ||
      detailStatus === "partially_completed"
    ) {
      return;
    }

    const url = `/api/projects/${projectId}/agent/executions/${selectedId}/events?afterSeq=${lastSeqRef.current}`;
    const source = new EventSource(url);

    source.onopen = () => setStreamConnected(true);
    source.onerror = () => setStreamConnected(false);

    source.onmessage = (msg) => {
      try {
        const evt = JSON.parse(msg.data) as ExecutionEventDTO;
        if (seenSeqsRef.current.has(evt.seq)) return;
        seenSeqsRef.current.add(evt.seq);
        if (evt.seq > lastSeqRef.current) lastSeqRef.current = evt.seq;
        setEvents((prev) => [...prev, evt]);

        if (
          evt.type.startsWith("execution.") ||
          evt.type.startsWith("task.completed") ||
          evt.type.startsWith("task.failed") ||
          evt.type.startsWith("task.skipped") ||
          evt.type.startsWith("approval.")
        ) {
          void loadDetail(selectedId);
          void loadList();
        }
      } catch {
        // ignore malformed event chunk
      }
    };

    return () => {
      source.close();
      setStreamConnected(false);
    };
  }, [projectId, selectedId, detailStatus, loadDetail, loadList]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRequest.trim();
    if (!trimmed) return;
    setActionBusy("create");
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/agent/executions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to create execution.");
      const created = data.execution as AgentExecutionDetailDTO;
      setNewRequest("");
      setSelectedId(created.id);
      setDetail(created);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create execution.");
    } finally {
      setActionBusy(null);
    }
  };

  const runAction = async (
    label: string,
    path: string,
    body?: Record<string, unknown>
  ) => {
    if (!detail) return;
    setActionBusy(label);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/executions/${detail.id}${path}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${label}.`);
      if (data.execution) {
        setDetail(data.execution as AgentExecutionDetailDTO);
      } else {
        await loadDetail(detail.id);
      }
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${label}.`);
    } finally {
      setActionBusy(null);
    }
  };

  const toggleTask = (id: string) => {
    setExpandedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const pendingApprovals =
    detail?.approvals.filter((a) => a.decision === "pending") ?? [];
  const totalTasks = detail?.taskCounts.total ?? 0;
  const doneTasks =
    (detail?.taskCounts.completed ?? 0) + (detail?.taskCounts.skipped ?? 0);
  const progressPct =
    totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#faf9f6]">
      {/* Top form to start a new controlled execution */}
      <form
        onSubmit={handleCreate}
        className="border-b border-[#f0eee8] bg-white px-3 py-2.5"
      >
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={newRequest}
            onChange={(e) => setNewRequest(e.target.value)}
            placeholder="Describe a coding task to run…"
            className="min-w-0 flex-1 rounded-lg border border-[#e5e2d9] bg-[#faf9f6] px-2.5 py-1.5 text-[12px] text-[#111110] placeholder:text-[#a29f95] focus:border-[#111110] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newRequest.trim() || actionBusy === "create"}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111110] px-2.5 py-1.5 text-[11px] font-medium text-[#faf9f6] transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {actionBusy === "create" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            Queue
          </button>
        </div>
      </form>

      {/* Execution selector */}
      {executions.length > 0 && (
        <div className="flex items-center gap-1.5 border-b border-[#f0eee8] bg-white px-3 py-1.5">
          <select
            value={selectedId ?? ""}
            onChange={(e) => setSelectedId(e.target.value || null)}
            className="min-w-0 flex-1 rounded-md border border-[#e5e2d9] bg-[#faf9f6] px-2 py-1 text-[11px] text-[#111110] focus:outline-none"
          >
            {executions.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({EXEC_STATUS_META[ex.status].label})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              void loadList();
              if (selectedId) void loadDetail(selectedId);
            }}
            className="rounded p-1 text-[#5c5b55] hover:bg-[#f3f2ed]"
            title="Refresh executions"
          >
            <RefreshCw className="h-3 w-3" />
          </button>
        </div>
      )}

      {error && (
        <div className="mx-3 mt-2 flex items-start gap-2 rounded-lg border border-[#f2d0ce] bg-[#fbeceb] px-2.5 py-2 text-[11px] text-[#8f2d27]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <div className="patch-scroll min-h-0 flex-1 overflow-y-auto p-3 space-y-3">
        {loadingList || loadingDetail ? (
          <div className="flex items-center justify-center py-10 text-[12px] text-[#8b8980]">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading execution…
          </div>
        ) : !detail ? (
          <div className="rounded-xl border border-dashed border-[#ddd9ce] bg-white p-5 text-center">
            <Activity className="mx-auto mb-2 h-5 w-5 text-[#8b8980]" />
            <p className="text-[12px] font-medium text-[#111110]">
              No agent executions yet
            </p>
            <p className="mt-1 text-[11px] text-[#8b8980]">
              Queue a coding request above or run an approved plan from the Plans tab.
            </p>
          </div>
        ) : (
          <>
            {/* Overview card */}
            <div className="rounded-xl border border-[#e5e2d9] bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${EXEC_STATUS_META[detail.status].className}`}
                    >
                      {EXEC_STATUS_META[detail.status].label}
                    </span>
                    {streamConnected && (
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#3f6b18]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#3f6b18]" />
                        live
                      </span>
                    )}
                  </div>
                  <h4 className="mt-1.5 truncate text-[12px] font-semibold text-[#111110]">
                    {detail.title}
                  </h4>
                  <p className="text-[10px] text-[#8b8980]">
                    {projectName} · {formatDuration(detail.startedAt, detail.completedAt)}
                  </p>
                </div>
              </div>

              {/* Progress bar */}
              <div className="mt-2.5">
                <div className="mb-1 flex justify-between font-mono text-[10px] text-[#5c5b55]">
                  <span>
                    {detail.taskCounts.completed} done ·{" "}
                    {detail.taskCounts.failed} failed ·{" "}
                    {detail.taskCounts.pending + detail.taskCounts.ready + detail.taskCounts.blocked} pending
                  </span>
                  <span>{progressPct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#f0eee8]">
                  <div
                    className="h-full rounded-full bg-[#111110] transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Controls */}
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {(detail.status === "running" || detail.status === "recovering") && (
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void runAction("pause", "/pause")}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#e5e2d9] bg-white px-2 py-1 text-[11px] text-[#111110] hover:bg-[#f3f2ed]"
                  >
                    <Pause className="h-3 w-3" /> Pause
                  </button>
                )}
                {(detail.status === "paused" ||
                  detail.status === "approved" ||
                  detail.status === "partially_completed" ||
                  detail.status === "failed") && (
                  <button
                    type="button"
                    disabled={actionBusy !== null}
                    onClick={() => void runAction("resume", "/resume")}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#111110] px-2 py-1 text-[11px] text-[#faf9f6] hover:opacity-90"
                  >
                    <Play className="h-3 w-3" />{" "}
                    {detail.status === "approved" ? "Start" : "Resume"}
                  </button>
                )}
                {detail.status !== "completed" &&
                  detail.status !== "cancelled" &&
                  detail.status !== "partially_completed" && (
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() => void runAction("cancel", "/cancel")}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#f2d0ce] bg-[#fbeceb] px-2 py-1 text-[11px] text-[#8f2d27] hover:opacity-90"
                    >
                      <Ban className="h-3 w-3" /> Cancel
                    </button>
                  )}
              </div>
            </div>

            {/* Pending approvals */}
            {pendingApprovals.map((approval) => (
              <div
                key={approval.id}
                className="rounded-xl border border-[#ebd7a7] bg-[#fcf2dc]/60 p-3"
              >
                <div className="flex items-start gap-2">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#8a5d00]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-[#111110]">
                      {approval.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#5c5b55]">
                      {approval.reason}
                    </p>
                    {approval.command && (
                      <code className="mt-1.5 block rounded bg-white px-2 py-1 font-mono text-[10px] text-[#111110]">
                        {approval.command}
                      </code>
                    )}
                    {approval.affectedFiles.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {approval.affectedFiles.map((f) => (
                          <span
                            key={f}
                            className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55]"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                    {approval.risks.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-4 text-[10px] text-[#8a5d00]">
                        {approval.risks.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-2.5 flex gap-1.5">
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() =>
                          void runAction("approve", "/approve", {
                            approvalId: approval.id,
                            confirmApproval: true,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#3f6b18] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                      >
                        <Check className="h-3 w-3" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() =>
                          void runAction("reject", "/reject", {
                            approvalId: approval.id,
                            reason: "Rejected by user",
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#e5e2d9] bg-white px-2.5 py-1 text-[11px] text-[#5c5b55] hover:bg-[#f3f2ed]"
                      >
                        <X className="h-3 w-3" /> Reject
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {/* Task Timeline */}
            <div className="space-y-1.5">
              <h5 className="px-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                Tasks ({detail.tasks.length})
              </h5>
              {detail.tasks.map((task) => {
                const expanded = expandedTaskIds.has(task.id);
                return (
                  <div
                    key={task.id}
                    className="rounded-xl border border-[#e5e2d9] bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => toggleTask(task.id)}
                      className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
                    >
                      {expanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                      )}
                      <span className="font-mono text-[10px] text-[#8b8980]">
                        {task.taskKey}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#111110]">
                        {task.title}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] ${TASK_STATUS_META[task.status].className}`}
                      >
                        {TASK_STATUS_META[task.status].label}
                      </span>
                    </button>

                    {expanded && (
                      <div className="space-y-2 border-t border-[#f0eee8] px-3 py-2 text-[11px]">
                        <p className="text-[#5c5b55]">{task.description}</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] ${VERIFY_STATUS_META[task.verificationStatus].className}`}
                          >
                            {VERIFY_STATUS_META[task.verificationStatus].label}
                          </span>
                          {task.dependencies.length > 0 && (
                            <span className="font-mono text-[9px] text-[#8b8980]">
                              deps: {task.dependencies.join(", ")}
                            </span>
                          )}
                          <span className="font-mono text-[9px] text-[#8b8980]">
                            attempts: {task.attemptCount}
                          </span>
                        </div>
                        {task.errorMessage && (
                          <div className="rounded-lg bg-[#fbeceb] px-2 py-1.5 text-[10px] text-[#8f2d27]">
                            {task.errorMessage}
                          </div>
                        )}
                        {task.output && typeof task.output.summary === "string" && (
                          <div className="rounded-lg bg-[#faf9f6] px-2 py-1.5 text-[10px] text-[#5c5b55]">
                            {task.output.summary}
                          </div>
                        )}
                        <div className="flex gap-1.5">
                          {task.status === "failed" && (
                            <button
                              type="button"
                              onClick={() =>
                                void runAction("retry", `/tasks/${task.id}/retry`)
                              }
                              className="inline-flex items-center gap-1 rounded border border-[#e5e2d9] px-2 py-0.5 text-[10px] text-[#111110] hover:bg-[#f3f2ed]"
                            >
                              <RotateCcw className="h-2.5 w-2.5" /> Retry
                            </button>
                          )}
                          {(task.status === "failed" ||
                            task.status === "blocked" ||
                            task.status === "pending" ||
                            task.status === "ready") && (
                            <button
                              type="button"
                              onClick={() =>
                                void runAction("skip", `/tasks/${task.id}/skip`)
                              }
                              className="inline-flex items-center gap-1 rounded border border-[#e5e2d9] px-2 py-0.5 text-[10px] text-[#5c5b55] hover:bg-[#f3f2ed]"
                            >
                              <SkipForward className="h-2.5 w-2.5" /> Skip
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Live activity feed */}
            {events.length > 0 && (
              <div className="space-y-1.5">
                <h5 className="px-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                  Activity ({events.length})
                </h5>
                <div className="max-h-44 overflow-y-auto rounded-xl border border-[#e5e2d9] bg-white p-2 space-y-1">
                  {events.slice(-40).map((evt) => (
                    <div
                      key={evt.id}
                      className="flex items-start gap-1.5 text-[10px] text-[#5c5b55]"
                    >
                      <Clock className="mt-0.5 h-2.5 w-2.5 shrink-0 text-[#a29f95]" />
                      <span className="min-w-0 flex-1">
                        {formatEventMessage(evt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Final Report (Verified Facts separated from AI Explanation) */}
            {detail.summary && (
              <div className="rounded-xl border border-[#e5e2d9] bg-white p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#111110]">
                  {detail.status === "completed" ? (
                    <CheckCircle2 className="h-4 w-4 text-[#3f6b18]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[#8a5d00]" />
                  )}
                  Execution Report
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                  <div className="rounded bg-[#faf9f6] px-2 py-1">
                    Completed: {detail.summary.verifiedFacts.tasksCompleted}
                  </div>
                  <div className="rounded bg-[#faf9f6] px-2 py-1">
                    Failed: {detail.summary.verifiedFacts.tasksFailed}
                  </div>
                  <div className="rounded bg-[#faf9f6] px-2 py-1">
                    Skipped: {detail.summary.verifiedFacts.tasksSkipped}
                  </div>
                  <div className="rounded bg-[#faf9f6] px-2 py-1">
                    Blocked: {detail.summary.verifiedFacts.tasksBlocked}
                  </div>
                </div>
                {(detail.summary.verifiedFacts.filesCreated.length > 0 ||
                  detail.summary.verifiedFacts.filesModified.length > 0 ||
                  detail.summary.verifiedFacts.filesDeleted.length > 0) && (
                  <div className="space-y-1">
                    <span className="font-mono text-[9px] uppercase text-[#8b8980]">
                      Verified File Changes
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {detail.summary.verifiedFacts.filesCreated.map((f) => (
                        <button
                          key={`c-${f}`}
                          type="button"
                          onClick={() => onOpenFile?.(f)}
                          className="inline-flex items-center gap-1 rounded bg-[#edf5e4] px-1.5 py-0.5 font-mono text-[10px] text-[#3f6b18]"
                        >
                          <FileCode2 className="h-2.5 w-2.5" /> +{f}
                        </button>
                      ))}
                      {detail.summary.verifiedFacts.filesModified.map((f) => (
                        <button
                          key={`m-${f}`}
                          type="button"
                          onClick={() => onOpenFile?.(f)}
                          className="inline-flex items-center gap-1 rounded bg-[#eef3ff] px-1.5 py-0.5 font-mono text-[10px] text-[#294c9e]"
                        >
                          <FileCode2 className="h-2.5 w-2.5" /> ~{f}
                        </button>
                      ))}
                      {detail.summary.verifiedFacts.filesDeleted.map((f) => (
                        <span
                          key={`d-${f}`}
                          className="rounded bg-[#fbeceb] px-1.5 py-0.5 font-mono text-[10px] text-[#8f2d27]"
                        >
                          -{f}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {detail.summary.verifiedFacts.verifications.length > 0 && (
                  <div className="space-y-1">
                    <span className="font-mono text-[9px] uppercase text-[#8b8980]">
                      Verification Checks
                    </span>
                    {detail.summary.verifiedFacts.verifications.map((v, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-1.5 rounded bg-[#faf9f6] px-2 py-1 font-mono text-[10px]"
                      >
                        <Terminal className="h-3 w-3 text-[#8b8980]" />
                        <span className="truncate flex-1">{v.command}</span>
                        <span className={VERIFY_STATUS_META[v.status].className + " rounded px-1"}>
                          {VERIFY_STATUS_META[v.status].label}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
