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
import { approveAndRunPlan } from "@/lib/agent/engine/approve-and-run-client";
import type {
  AgentExecutionDetailDTO,
  AgentExecutionSummaryDTO,
  ExecutionEventDTO,
} from "@/lib/agent/engine/execution-types";
import {
  computeExecutionElapsedMs,
  computeProgressDisplayCounts,
  computeRecoveryAttemptCount,
  formatActivityMessage,
  formatElapsedDuration,
  formatExecutionHistoryLabel,
  formatExecutionStartTime,
  getDisplayExecutionStatus,
  getExecutionStatusMeta,
  getTaskStatusMeta,
  getVerificationPhaseSummary,
  isExecutionActivelyRunning,
  mergeUniqueExecutionEvents,
  resolveExecutionStartTimestamp,
  resolveWorkflowEmptyState,
  VERIFICATION_STATUS_META,
  type StatusPresentation,
} from "@/lib/agent/engine/status-presentation";
import type { AgentTaskPlanSummaryDTO } from "@/lib/agent/planning/task-types";
import type {
  AgentFileMutationEvent,
  AgentFileMutationTool,
} from "@/lib/projects/explorer-sync";

const AGENT_FILE_MUTATION_TOOLS = new Set<string>([
  "create_file",
  "edit_file",
  "rename_file",
  "delete_file",
  "create_directory",
]);

interface ExecutionEnginePanelProps {
  projectId: string;
  projectName: string;
  initialExecutionId?: string | null;
  plans?: AgentTaskPlanSummaryDTO[];
  onOpenFile?: (filePath: string) => void;
  onReviewPlan?: (planId: string) => void;
  onSwitchToChat?: () => void;
  onExecutionChange?: (execution: AgentExecutionDetailDTO | null) => void;
  onFileMutated?: (mutation: AgentFileMutationEvent) => void;
  onExplorerRefreshNeeded?: () => void;
}

function StatusIcon({
  kind,
  className = "h-3.5 w-3.5 shrink-0",
}: {
  kind: StatusPresentation["iconKind"];
  className?: string;
}) {
  switch (kind) {
    case "working":
      return <Loader2 className={`${className} animate-spin`} />;
    case "success":
      return <CheckCircle2 className={className} />;
    case "partial":
      return <AlertTriangle className={className} />;
    case "error":
      return <AlertCircle className={className} />;
    case "approval":
      return <ShieldAlert className={className} />;
    case "paused":
      return <Pause className={className} />;
    case "cancelled":
      return <Ban className={className} />;
    default:
      return <Clock className={className} />;
  }
}

export function ExecutionEnginePanel({
  projectId,
  projectName,
  initialExecutionId,
  plans = [],
  onOpenFile,
  onReviewPlan,
  onSwitchToChat,
  onExecutionChange,
  onFileMutated,
  onExplorerRefreshNeeded,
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
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [showActivityLog, setShowActivityLog] = useState(false);
  const [showAdvancedExec, setShowAdvancedExec] = useState(false);
  const [expandedVerificationIds, setExpandedVerificationIds] = useState<Set<string>>(
    new Set()
  );
  const [newRequest, setNewRequest] = useState("");
  const [expandedTaskIds, setExpandedTaskIds] = useState<Set<string>>(
    new Set()
  );
  const [streamConnected, setStreamConnected] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [fetchedPlans, setFetchedPlans] = useState<AgentTaskPlanSummaryDTO[]>([]);
  const localPlans = plans.length > 0 ? plans : fetchedPlans;

  const seenSeqsRef = useRef<Set<number>>(new Set());
  const lastSeqRef = useRef<number>(0);
  const hadMutationsRef = useRef<boolean>(false);

  // Sync external initialExecutionId updates
  const [prevInitialExecId, setPrevInitialExecId] = useState(initialExecutionId);
  if (initialExecutionId !== prevInitialExecId) {
    setPrevInitialExecId(initialExecutionId);
    if (initialExecutionId) {
      setSelectedId(initialExecutionId);
    }
  }

  // Load plans from DB only when parent did not pass them
  useEffect(() => {
    if (plans.length > 0) return;
    let active = true;
    fetch(`/api/projects/${projectId}/agent/plans`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok || !active) return;
        const data = (await res.json().catch(() => null)) as {
          plans?: AgentTaskPlanSummaryDTO[];
        } | null;
        if (active && Array.isArray(data?.plans)) {
          setFetchedPlans(data.plans);
        }
      })
      .catch(() => {
        // non-fatal for empty state hint
      });
    return () => {
      active = false;
    };
  }, [projectId, plans.length]);

  const loadList = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}/agent/executions`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        executions?: AgentExecutionSummaryDTO[];
        error?: string;
        code?: string;
      } | null;
      if (!res.ok) {
        setError(data?.error || "Unable to load agent executions.");
        setErrorDetails(
          `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
        );
        return;
      }
      const list = data?.executions ?? [];
      setExecutions(list);
      setSelectedId((prev) => {
        if (initialExecutionId && list.some((e) => e.id === initialExecutionId)) {
          return initialExecutionId;
        }
        if (prev && list.some((e) => e.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError("Unable to load agent executions.");
      setErrorDetails(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoadingList(false);
    }
  }, [projectId, initialExecutionId]);

  const loadDetail = useCallback(
    async (execId: string) => {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/agent/executions/${execId}`,
          { cache: "no-store" }
        );
        const data = (await res.json().catch(() => null)) as {
          execution?: AgentExecutionDetailDTO;
          error?: string;
          code?: string;
        } | null;
        if (!res.ok || !data?.execution) {
          setError(data?.error || "Unable to load execution details.");
          setErrorDetails(
            `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
          );
          return;
        }
        const loaded = data.execution;
        setDetail((prev) => {
          // Prevent stale snapshot from overwriting newer event state
          if (prev && prev.id === loaded.id && prev.lastEventSeq > loaded.lastEventSeq) {
            return prev;
          }
          return loaded;
        });
        onExecutionChange?.(loaded);
        seenSeqsRef.current = new Set(loaded.events.map((e) => e.seq));
        lastSeqRef.current = Math.max(
          lastSeqRef.current,
          loaded.lastEventSeq
        );
        hadMutationsRef.current =
          hadMutationsRef.current ||
          loaded.tasks.some((t) => t.changesApplied) ||
          loaded.toolCalls.some(
            (c) =>
              c.status === "completed" &&
              AGENT_FILE_MUTATION_TOOLS.has(c.toolName)
          );
        setEvents((prev) => mergeUniqueExecutionEvents(prev, loaded.events));
      } catch (err) {
        setError("Unable to load execution details.");
        setErrorDetails(err instanceof Error ? err.message : "Network error");
      } finally {
        setLoadingDetail(false);
      }
    },
    [projectId, onExecutionChange]
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}/agent/executions`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          executions?: AgentExecutionSummaryDTO[];
          error?: string;
          code?: string;
        } | null;
        if (!active) return;
        if (!res.ok) {
          setError(data?.error || "Unable to load agent executions.");
          setErrorDetails(
            `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
          );
          return;
        }
        const list = data?.executions ?? [];
        setExecutions(list);
        setSelectedId((prev) => {
          if (initialExecutionId && list.some((e) => e.id === initialExecutionId)) {
            return initialExecutionId;
          }
          if (prev && list.some((e) => e.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      })
      .catch((err) => {
        if (!active) return;
        setError("Unable to load agent executions.");
        setErrorDetails(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, initialExecutionId]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    seenSeqsRef.current = new Set();
    lastSeqRef.current = 0;
    hadMutationsRef.current = false;
    fetch(`/api/projects/${projectId}/agent/executions/${selectedId}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          execution?: AgentExecutionDetailDTO;
          error?: string;
          code?: string;
        } | null;
        if (!active) return;
        if (!res.ok || !data?.execution) {
          setError(data?.error || "Unable to load execution details.");
          setErrorDetails(
            `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
          );
          return;
        }
        const loaded = data.execution;
        setDetail((prev) => {
          if (prev && prev.id === loaded.id && prev.lastEventSeq > loaded.lastEventSeq) {
            return prev;
          }
          return loaded;
        });
        onExecutionChange?.(loaded);
        seenSeqsRef.current = new Set(loaded.events.map((e) => e.seq));
        lastSeqRef.current = Math.max(lastSeqRef.current, loaded.lastEventSeq);
        hadMutationsRef.current =
          loaded.tasks.some((t) => t.changesApplied) ||
          loaded.toolCalls.some(
            (c) =>
              c.status === "completed" &&
              AGENT_FILE_MUTATION_TOOLS.has(c.toolName)
          );
        setEvents((prev) => mergeUniqueExecutionEvents(prev, loaded.events));
      })
      .catch((err) => {
        if (!active) return;
        setError("Unable to load execution details.");
        setErrorDetails(err instanceof Error ? err.message : "Network error");
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, selectedId, onExecutionChange]);

  const detailStatus = detail?.status ?? null;

  // Single live elapsed-time ticker — runs ONLY while execution is active.
  useEffect(() => {
    if (!isExecutionActivelyRunning(detailStatus)) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [detailStatus]);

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
        setEvents((prev) => mergeUniqueExecutionEvents(prev, [evt]));

        if (
          evt.type === "tool.completed" &&
          evt.payload?.mutatedFile === true &&
          typeof evt.payload.toolName === "string" &&
          AGENT_FILE_MUTATION_TOOLS.has(evt.payload.toolName)
        ) {
          hadMutationsRef.current = true;
          onFileMutated?.({
            toolName: evt.payload.toolName as AgentFileMutationTool,
            success: true,
            path: typeof evt.payload.path === "string" ? evt.payload.path : undefined,
            oldPath:
              typeof evt.payload.oldPath === "string" ? evt.payload.oldPath : undefined,
            newPath:
              typeof evt.payload.newPath === "string" ? evt.payload.newPath : undefined,
            entryType:
              evt.payload.entryType === "dir" || evt.payload.entryType === "file"
                ? evt.payload.entryType
                : undefined,
            size: typeof evt.payload.size === "number" ? evt.payload.size : undefined,
            eventSeq: evt.seq,
            toolCallId:
              typeof evt.payload.toolCallId === "string"
                ? evt.payload.toolCallId
                : undefined,
          });
        }

        if (
          (evt.type === "task.completed" || evt.type === "task.failed") &&
          evt.payload?.changesApplied === true
        ) {
          hadMutationsRef.current = true;
        }

        if (
          evt.type === "execution.completed" ||
          evt.type === "execution.partially_completed" ||
          (evt.type === "execution.failed" &&
            (hadMutationsRef.current || evt.payload?.hasChangesApplied === true))
        ) {
          onExplorerRefreshNeeded?.();
        }

        if (
          evt.type.startsWith("execution.") ||
          evt.type === "task.completed" ||
          evt.type === "task.failed" ||
          evt.type === "task.skipped" ||
          evt.type.startsWith("approval.") ||
          evt.type === "verification.completed"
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
  }, [
    projectId,
    selectedId,
    detailStatus,
    loadDetail,
    loadList,
    onFileMutated,
    onExplorerRefreshNeeded,
  ]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRequest.trim();
    if (!trimmed) return;
    setActionBusy("create");
    setError(null);
    setErrorDetails(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/agent/executions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: trimmed }),
      });
      const data = (await res.json().catch(() => null)) as {
        execution?: AgentExecutionDetailDTO;
        error?: string;
        code?: string;
      } | null;
      if (!res.ok || !data?.execution) {
        setError(data?.error || "Unable to create execution request.");
        setErrorDetails(
          `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
        );
        return;
      }
      setNewRequest("");
      setSelectedId(data.execution.id);
      setDetail(data.execution);
      onExecutionChange?.(data.execution);
      await loadList();
    } catch (err) {
      setError("Unable to create execution request.");
      setErrorDetails(err instanceof Error ? err.message : "Network error");
    } finally {
      setActionBusy(null);
    }
  };

  const handleStartApprovedPlan = async (
    planId: string,
    options?: { rerun?: boolean; rerunOfExecutionId?: string }
  ) => {
    const plan = localPlans.find((p) => p.id === planId);
    if (!plan && !options?.rerun) return;
    setActionBusy(options?.rerun ? "rerun" : "start-plan");
    setError(null);
    setErrorDetails(null);
    try {
      const result = await approveAndRunPlan({
        projectId,
        plan: {
          id: plan?.id ?? planId,
          status: plan?.status ?? "approved",
          version: plan?.version ?? detail?.planVersion ?? 1,
        },
        rerun: options?.rerun,
        rerunOfExecutionId: options?.rerunOfExecutionId,
      });
      if (result.ok) {
        setSelectedId(result.execution.id);
        setDetail(result.execution);
        onExecutionChange?.(result.execution);
        await loadList();
        if (result.startError) {
          setError("Plan approved, but execution could not start.");
          setErrorDetails(result.startError);
        }
      } else {
        setError(result.error);
        setErrorDetails(result.details ?? null);
      }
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
    setErrorDetails(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/executions/${detail.id}${path}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        }
      );
      const data = (await res.json().catch(() => null)) as {
        execution?: AgentExecutionDetailDTO;
        error?: string;
        code?: string;
      } | null;
      if (!res.ok) {
        setError(data?.error || `Unable to ${label}.`);
        setErrorDetails(
          `HTTP ${res.status}${data?.code ? ` (${data.code})` : ""}`
        );
        return;
      }
      if (data?.execution) {
        setDetail(data.execution);
        onExecutionChange?.(data.execution);
      } else {
        await loadDetail(detail.id);
      }
      setConfirmCancel(false);
      await loadList();
    } catch (err) {
      setError(`Unable to ${label}.`);
      setErrorDetails(err instanceof Error ? err.message : "Network error");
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
  const progressCounts = detail
    ? computeProgressDisplayCounts(detail.taskCounts)
    : {
        total: 0,
        completed: 0,
        running: 0,
        awaitingApproval: 0,
        waiting: 0,
        failed: 0,
        skipped: 0,
        done: 0,
        progressPct: 0,
      };
  const progressPct = progressCounts.progressPct;
  const isTerminalExec =
    detail?.status === "completed" ||
    detail?.status === "partially_completed" ||
    detail?.status === "failed" ||
    detail?.status === "cancelled";

  const latestEvent = events.length > 0 ? events[events.length - 1] : null;
  const currentActivity = latestEvent
    ? formatActivityMessage(latestEvent)
    : detail
      ? getExecutionStatusMeta(detail.status).description
      : null;

  const emptyState = resolveWorkflowEmptyState({
    plans: localPlans,
    executions,
  });

  const changedFiles = detail?.summary
    ? [
        ...detail.summary.verifiedFacts.filesCreated,
        ...detail.summary.verifiedFacts.filesModified,
      ]
    : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#faf9f6]">
      {/* Execution selector */}
      {executions.length > 0 && (
        <div className="flex items-center gap-2 border-b border-[#f0eee8] bg-white px-4 py-2.5">
          <select
            aria-label="Select agent execution"
            value={selectedId ?? ""}
            onChange={(e) => {
              setSelectedId(e.target.value || null);
              setConfirmCancel(false);
            }}
            className="min-w-0 flex-1 rounded-xl border border-[#e5e2d9] bg-[#faf9f6] px-3 py-1.5 text-[13px] font-medium text-[#111110] focus:border-[#111110] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
          >
            {executions.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {formatExecutionHistoryLabel(ex)}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setError(null);
              void loadList();
              if (selectedId) void loadDetail(selectedId);
            }}
            className="rounded-lg p-1.5 text-[#5c5b55] hover:bg-[#f3f2ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]"
            title="Refresh executions"
            aria-label="Refresh executions"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 space-y-2 rounded-xl border border-[#f2d0ce] bg-[#fbeceb] px-3.5 py-3 text-[13px] text-[#84251f]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 font-medium">{error}</span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setErrorDetails(null);
              }}
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              onClick={() => {
                setError(null);
                void loadList();
                if (selectedId) void loadDetail(selectedId);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[#111110] px-3 py-1 text-[12px] font-medium text-[#faf9f6] hover:bg-[#2a2a28]"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
            {errorDetails && (
              <button
                type="button"
                onClick={() => setShowErrorDetails((v) => !v)}
                className="text-[12px] font-medium underline underline-offset-2"
              >
                {showErrorDetails ? "Hide advanced details" : "Advanced details"}
              </button>
            )}
          </div>
          {showErrorDetails && errorDetails && (
            <pre className="ml-6 overflow-x-auto rounded-lg bg-white/80 p-2 font-mono text-[11px] text-[#5c5b55]">
              {errorDetails}
            </pre>
          )}
        </div>
      )}

      <div
        className="patch-scroll min-h-0 flex-1 overflow-y-auto p-4 space-y-4"
        aria-live="polite"
      >
        {loadingList || loadingDetail ? (
          <div className="flex items-center justify-center py-12 text-[14px] text-[#6d6b63]">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Loading execution status…
          </div>
        ) : !detail ? (
          <div className="rounded-2xl border border-dashed border-[#ddd9ce] bg-white p-6 text-center">
            <Activity className="mx-auto mb-3 h-7 w-7 text-[#6d6b63]" />
            <h3 className="text-[18px] font-semibold text-[#111110]">
              {emptyState.title}
            </h3>
            <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-[#5c5b55]">
              {emptyState.description}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {emptyState.kind === "approved_ready" && emptyState.planId && (
                <button
                  type="button"
                  disabled={actionBusy !== null}
                  onClick={() => void handleStartApprovedPlan(emptyState.planId!)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {actionBusy === "start-plan" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Start Execution
                </button>
              )}
              {emptyState.kind === "awaiting_approval" && emptyState.planId && (
                <button
                  type="button"
                  onClick={() => onReviewPlan?.(emptyState.planId!)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2"
                >
                  Review Plan
                </button>
              )}
              {emptyState.kind === "no_plan" && onSwitchToChat && (
                <button
                  type="button"
                  onClick={onSwitchToChat}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2"
                >
                  <Sparkles className="h-4 w-4" />
                  Describe a Task
                </button>
              )}
            </div>

            {/* Optional quick request box for direct execution queuing */}
            <form
              onSubmit={handleCreate}
              className="mx-auto mt-6 max-w-md border-t border-[#f0eee8] pt-4 text-left"
            >
              <label
                htmlFor="quick-exec-request"
                className="mb-1.5 block text-[12px] font-medium text-[#6d6b63]"
              >
                Or queue a quick task directly
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="quick-exec-request"
                  type="text"
                  value={newRequest}
                  onChange={(e) => setNewRequest(e.target.value)}
                  placeholder="Describe a coding task…"
                  className="min-w-0 flex-1 rounded-xl border border-[#e5e2d9] bg-[#faf9f6] px-3 py-2 text-[13.5px] text-[#111110] placeholder:text-[#a29f95] focus:border-[#111110] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newRequest.trim() || actionBusy === "create"}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#111110] px-3.5 py-2 text-[13px] font-medium text-[#faf9f6] hover:opacity-90 disabled:opacity-40"
                >
                  {actionBusy === "create" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Queue Task
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            {/* Status & Progress Overview */}
            {(() => {
              const displayStatus = getDisplayExecutionStatus({
                status: detail.status,
                verifications: detail.verifications,
              });
              const meta = getExecutionStatusMeta(displayStatus);
              const startIso = resolveExecutionStartTimestamp(detail);
              const startTimeLabel = formatExecutionStartTime(startIso);
              const elapsedLabel = formatElapsedDuration(
                computeExecutionElapsedMs(detail, nowMs)
              );
              const recoveryCount = computeRecoveryAttemptCount({
                tasks: detail.tasks,
                events,
              });
              const verificationPhase = getVerificationPhaseSummary({
                verifications: detail.verifications,
              });
              return (
                <div className="rounded-2xl border border-[#e5e2d9] bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium ${meta.className}`}
                        >
                          <StatusIcon kind={meta.iconKind} />
                          {meta.label}
                        </span>
                        {streamConnected && (
                          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#355c13]">
                            <span className="h-2 w-2 rounded-full bg-[#355c13]" />
                            Live updates
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 break-words text-[18px] font-semibold leading-snug text-[#111110]">
                        {detail.title}
                      </h3>
                      <p className="mt-1 text-[13.5px] text-[#5c5b55]">
                        {meta.description}
                      </p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#6d6b63]">
                        <span>{projectName}</span>
                        {startTimeLabel && <span>· Started {startTimeLabel}</span>}
                        <span className="font-mono tabular-nums">
                          · Elapsed {elapsedLabel}
                        </span>
                        {verificationPhase.status !== null && (
                          <span>· Check: {verificationPhase.label}</span>
                        )}
                        {recoveryCount > 0 && (
                          <span>· Recovery: {recoveryCount}</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Current activity */}
                  {currentActivity && (
                    <div className="flex items-center gap-2 rounded-xl bg-[#faf9f6] px-3 py-2 text-[13px] text-[#3b3a36]">
                      <StatusIcon
                        kind={meta.iconKind}
                        className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {currentActivity}
                      </span>
                    </div>
                  )}

                  {/* Overall progress */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap justify-between gap-2 text-[12.5px] text-[#4a4942]">
                      <span>
                        {progressCounts.completed} completed ·{" "}
                        {progressCounts.running} in progress ·{" "}
                        {progressCounts.awaitingApproval > 0
                          ? `${progressCounts.awaitingApproval} awaiting approval · `
                          : ""}
                        {progressCounts.waiting} waiting ·{" "}
                        {progressCounts.failed} failed
                        {progressCounts.skipped > 0
                          ? ` · ${progressCounts.skipped} skipped`
                          : ""}
                      </span>
                      <span className="font-semibold text-[#111110]">
                        {progressPct}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Execution progress"
                      className="h-2 overflow-hidden rounded-full bg-[#f0eee8]"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          detail.status === "failed"
                            ? "bg-[#8f2d27]"
                            : detail.status === "completed"
                              ? "bg-[#3f6b18]"
                              : "bg-[#111110]"
                        }`}
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Execution controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {(detail.status === "running" ||
                      detail.status === "recovering") && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() => void runAction("pause", "/pause")}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-white px-4 py-2 text-[13px] font-medium text-[#111110] hover:bg-[#f3f2ed] disabled:opacity-50"
                      >
                        <Pause className="h-3.5 w-3.5" /> Pause Execution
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
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-4 py-2 text-[13.5px] font-medium text-[#faf9f6] hover:bg-[#2a2a28] disabled:opacity-50"
                      >
                        {actionBusy === "resume" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {detail.status === "approved"
                          ? "Start Execution"
                          : detail.status === "failed"
                            ? "Retry Execution"
                            : "Resume Execution"}
                      </button>
                    )}
                    {detail.status !== "completed" &&
                      detail.status !== "cancelled" &&
                      detail.status !== "partially_completed" &&
                      !confirmCancel && (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => setConfirmCancel(true)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[#f2d0ce] bg-[#fbeceb] px-4 py-2 text-[13px] font-medium text-[#84251f] hover:opacity-90 disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" /> Cancel Execution
                        </button>
                      )}
                    {confirmCancel && (
                      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#f2d0ce] bg-[#fbeceb] px-3 py-1.5 text-[12.5px] text-[#84251f]">
                        <span>Cancel this execution?</span>
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() => void runAction("cancel", "/cancel")}
                          className="rounded-full bg-[#8f2d27] px-3 py-1 font-medium text-white"
                        >
                          Yes, Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancel(false)}
                          className="rounded-full border border-[#f2d0ce] bg-white px-2.5 py-1 text-[#5c5b55]"
                        >
                          Keep Running
                        </button>
                      </div>
                    )}
                    {isTerminalExec && detail.planId && (
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() =>
                          void handleStartApprovedPlan(detail.planId!, {
                            rerun: true,
                            rerunOfExecutionId: detail.id,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-white px-4 py-2 text-[13px] font-medium text-[#111110] hover:bg-[#f3f2ed] disabled:opacity-50 whitespace-nowrap"
                      >
                        {actionBusy === "rerun" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5" />
                        )}
                        Run Again
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowAdvancedExec((v) => !v)}
                      className="ml-auto text-[12px] font-medium text-[#6d6b63] hover:text-[#111110]"
                    >
                      {showAdvancedExec ? "Hide details" : "Advanced details"}
                    </button>
                  </div>

                  {showAdvancedExec && (
                    <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-3 font-mono text-[11px] text-[#5c5b55] space-y-1">
                      <div>Execution ID: {detail.id}</div>
                      {detail.planId && (
                        <div>
                          Plan ID: {detail.planId} (v{detail.planVersion ?? "?"})
                        </div>
                      )}
                      <div>Internal status: {detail.status}</div>
                      <div>Last event seq: {detail.lastEventSeq}</div>
                      {detail.errorCode && <div>Error code: {detail.errorCode}</div>}
                      {detail.errorMessage && (
                        <div>Error message: {detail.errorMessage}</div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Pending approvals */}
            {pendingApprovals.map((approval) => (
              <div
                key={approval.id}
                className="rounded-2xl border border-[#ebd7a7] bg-[#fcf2dc]/70 p-4"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#7a5200]" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <p className="text-[14.5px] font-semibold text-[#111110]">
                        {approval.title}
                      </p>
                      <p className="mt-0.5 text-[13.5px] text-[#4a4942]">
                        {approval.reason}
                      </p>
                    </div>
                    {approval.command && (
                      <code className="block rounded-lg bg-white px-3 py-2 font-mono text-[12px] text-[#111110]">
                        {approval.command}
                      </code>
                    )}
                    {approval.affectedFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {approval.affectedFiles.map((f) => (
                          <span
                            key={f}
                            className="rounded-md bg-white px-2 py-0.5 font-mono text-[11.5px] text-[#4a4942]"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}
                    {approval.risks.length > 0 && (
                      <ul className="list-disc pl-5 text-[12.5px] text-[#7a5200]">
                        {approval.risks.map((r, idx) => (
                          <li key={idx}>{r}</li>
                        ))}
                      </ul>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() =>
                          void runAction("approve", "/approve", {
                            approvalId: approval.id,
                            confirmApproval: true,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#3f6b18] px-4 py-2 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve & Continue
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy !== null}
                        onClick={() =>
                          void runAction("reject", "/reject", {
                            approvalId: approval.id,
                            reason: "Declined by user",
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-white px-4 py-2 text-[13px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" /> Decline
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {/* Task list */}
            <div className="space-y-2">
              <h4 className="px-0.5 text-[14px] font-semibold text-[#111110]">
                Tasks ({detail.tasks.length})
              </h4>
              {detail.tasks.map((task) => {
                const expanded = expandedTaskIds.has(task.id);
                const tMeta = getTaskStatusMeta(task.status);
                const vMeta = VERIFICATION_STATUS_META[task.verificationStatus];
                return (
                  <div
                    key={task.id}
                    className="rounded-2xl border border-[#e5e2d9] bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => toggleTask(task.id)}
                      aria-expanded={expanded}
                      className="flex w-full items-center gap-2.5 px-3.5 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] rounded-2xl"
                    >
                      {expanded ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#6d6b63]" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#6d6b63]" />
                      )}
                      <StatusIcon
                        kind={tMeta.iconKind}
                        className="h-4 w-4 shrink-0 text-[#5c5b55]"
                      />
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-[#111110]">
                        {task.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ${tMeta.className}`}
                      >
                        {tMeta.label}
                      </span>
                    </button>

                    {expanded && (
                      <div className="space-y-2.5 border-t border-[#f0eee8] px-4 py-3 text-[13.5px]">
                        <p className="leading-relaxed text-[#4a4942]">
                          {task.description}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[12px]">
                          <span
                            className={`rounded-full px-2 py-0.5 font-medium ${vMeta.className}`}
                          >
                            Verification: {vMeta.label}
                          </span>
                          {task.dependencies.length > 0 && (
                            <span className="text-[#6d6b63]">
                              Waits for: {task.dependencies.join(", ")}
                            </span>
                          )}
                          <span className="text-[#6d6b63]">
                            Attempts: {task.attemptCount}
                          </span>
                        </div>
                        {task.errorMessage && (
                          <div className="rounded-xl bg-[#fbeceb] px-3 py-2 text-[12.5px] text-[#84251f]">
                            {task.errorMessage}
                          </div>
                        )}
                        {task.output && typeof task.output.summary === "string" && (
                          <div className="rounded-xl bg-[#faf9f6] px-3 py-2 text-[12.5px] text-[#4a4942]">
                            {task.output.summary}
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {task.status === "failed" && (
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() =>
                                void runAction("retry", `/tasks/${task.id}/retry`)
                              }
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
                            >
                              <RotateCcw className="h-3 w-3" /> Retry Task
                            </button>
                          )}
                          {(task.status === "failed" ||
                            task.status === "blocked" ||
                            task.status === "pending" ||
                            task.status === "ready") && (
                            <button
                              type="button"
                              disabled={actionBusy !== null}
                              onClick={() =>
                                void runAction("skip", `/tasks/${task.id}/skip`)
                              }
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#e5e2d9] bg-white px-3 py-1.5 text-[12px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed]"
                            >
                              <SkipForward className="h-3 w-3" /> Skip Task
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Final Report */}
            {detail.summary && (
              <div className="rounded-2xl border border-[#e5e2d9] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[16px] font-semibold text-[#111110]">
                    {detail.status === "completed" ? (
                      <CheckCircle2 className="h-5 w-5 text-[#355c13]" />
                    ) : (
                      <AlertTriangle className="h-5 w-5 text-[#7a5200]" />
                    )}
                    Final Report
                  </div>
                  {changedFiles.length > 0 && onOpenFile && (
                    <button
                      type="button"
                      onClick={() => onOpenFile(changedFiles[0])}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-3.5 py-1.5 text-[12.5px] font-medium text-[#faf9f6] hover:bg-[#2a2a28]"
                    >
                      <FileCode2 className="h-3.5 w-3.5" /> View Changes
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-4">
                  <div className="rounded-xl bg-[#faf9f6] px-3 py-2">
                    <div className="text-[11px] text-[#6d6b63]">Completed</div>
                    <div className="font-semibold text-[#111110]">
                      {detail.summary.verifiedFacts.tasksCompleted}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#faf9f6] px-3 py-2">
                    <div className="text-[11px] text-[#6d6b63]">Failed</div>
                    <div className="font-semibold text-[#111110]">
                      {detail.summary.verifiedFacts.tasksFailed}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#faf9f6] px-3 py-2">
                    <div className="text-[11px] text-[#6d6b63]">Skipped</div>
                    <div className="font-semibold text-[#111110]">
                      {detail.summary.verifiedFacts.tasksSkipped}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#faf9f6] px-3 py-2">
                    <div className="text-[11px] text-[#6d6b63]">Blocked</div>
                    <div className="font-semibold text-[#111110]">
                      {detail.summary.verifiedFacts.tasksBlocked}
                    </div>
                  </div>
                </div>

                {/* What changed */}
                <div className="space-y-1.5">
                  <h5 className="text-[13px] font-semibold text-[#111110]">
                    What changed
                  </h5>
                  {detail.summary.verifiedFacts.filesCreated.length === 0 &&
                  detail.summary.verifiedFacts.filesModified.length === 0 &&
                  detail.summary.verifiedFacts.filesDeleted.length === 0 ? (
                    <p className="text-[13px] text-[#6d6b63]">
                      No files were modified during this execution.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {detail.summary.verifiedFacts.filesCreated.map((f) => (
                        <button
                          key={`c-${f}`}
                          type="button"
                          onClick={() => onOpenFile?.(f)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#edf5e4] px-2.5 py-1 font-mono text-[12px] text-[#355c13]"
                        >
                          <FileCode2 className="h-3 w-3" /> Created: {f}
                        </button>
                      ))}
                      {detail.summary.verifiedFacts.filesModified.map((f) => (
                        <button
                          key={`m-${f}`}
                          type="button"
                          onClick={() => onOpenFile?.(f)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#eef3ff] px-2.5 py-1 font-mono text-[12px] text-[#22418a]"
                        >
                          <FileCode2 className="h-3 w-3" /> Updated: {f}
                        </button>
                      ))}
                      {detail.summary.verifiedFacts.filesDeleted.map((f) => (
                        <span
                          key={`d-${f}`}
                          className="rounded-lg bg-[#fbeceb] px-2.5 py-1 font-mono text-[12px] text-[#84251f]"
                        >
                          Deleted: {f}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Verification */}
                <div className="space-y-1.5">
                  <h5 className="text-[13px] font-semibold text-[#111110]">
                    Verification
                  </h5>
                  {detail.verifications.length === 0 &&
                  detail.summary.verifiedFacts.verifications.length === 0 ? (
                    <p className="text-[13px] text-[#6d6b63]">
                      Not run — no verification commands were executed.
                    </p>
                  ) : detail.verifications.length > 0 ? (
                    <div className="space-y-1.5">
                      {detail.verifications.map((v) => {
                        const isExpanded = expandedVerificationIds.has(v.id);
                        const hasOutput = Boolean(v.stdout || v.stderr || v.errorMessage);
                        return (
                          <div
                            key={v.id}
                            className="rounded-xl border border-[#eceae2] bg-[#faf9f6] px-3 py-2 text-[12.5px]"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <Terminal className="h-3.5 w-3.5 shrink-0 text-[#6d6b63]" />
                              <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#111110]">
                                {v.command === "none" ? v.checkType : v.command}
                              </span>
                              {v.exitCode !== null && (
                                <span className="font-mono text-[11px] text-[#5c5b55]">
                                  exit {v.exitCode}
                                </span>
                              )}
                              {v.durationMs !== null && (
                                <span className="font-mono text-[11px] text-[#6d6b63]">
                                  {v.durationMs}ms
                                </span>
                              )}
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${VERIFICATION_STATUS_META[v.status].className}`}
                              >
                                {VERIFICATION_STATUS_META[v.status].label}
                              </span>
                              {hasOutput && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedVerificationIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(v.id)) next.delete(v.id);
                                      else next.add(v.id);
                                      return next;
                                    })
                                  }
                                  className="text-[11px] font-medium text-[#4a4942] underline underline-offset-2"
                                >
                                  {isExpanded ? "Hide output" : "Output"}
                                </button>
                              )}
                            </div>
                            {v.summary && (
                              <p className="mt-1 text-[11.5px] text-[#5c5b55]">
                                {v.summary}
                              </p>
                            )}
                            {isExpanded && hasOutput && (
                              <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-[#141412] p-2.5 font-mono text-[11px] leading-relaxed text-[#eae8e1]">
                                {[v.stdout, v.stderr || v.errorMessage]
                                  .filter(Boolean)
                                  .join("\n")}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {detail.summary.verifiedFacts.verifications.map((v, i) => (
                        <div
                          key={i}
                          className="flex flex-wrap items-center gap-2 rounded-xl bg-[#faf9f6] px-3 py-2 text-[12.5px]"
                        >
                          <Terminal className="h-3.5 w-3.5 shrink-0 text-[#6d6b63]" />
                          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-[#111110]">
                            {v.command === "none" ? v.checkType : v.command}
                          </span>
                          {v.exitCode !== null && (
                            <span className="font-mono text-[11px] text-[#5c5b55]">
                              exit {v.exitCode}
                            </span>
                          )}
                          {v.durationMs !== null && (
                            <span className="font-mono text-[11px] text-[#6d6b63]">
                              {v.durationMs}ms
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${VERIFICATION_STATUS_META[v.status].className}`}
                          >
                            {VERIFICATION_STATUS_META[v.status].label}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Remaining issues */}
                {detail.summary.verifiedFacts.remainingIssues.length > 0 && (
                  <div className="space-y-1 rounded-xl bg-[#fbeceb] px-3 py-2.5 text-[12.5px] text-[#84251f]">
                    <div className="font-semibold">Remaining issues</div>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {detail.summary.verifiedFacts.remainingIssues.map(
                        (issue, i) => (
                          <li key={i}>{issue}</li>
                        )
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Expandable activity timeline */}
            {events.length > 0 && (
              <div className="rounded-2xl border border-[#e5e2d9] bg-white">
                <button
                  type="button"
                  onClick={() => setShowActivityLog((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-[13px] font-medium text-[#4a4942]"
                >
                  <span>Activity log ({events.length})</span>
                  {showActivityLog ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </button>
                {showActivityLog && (
                  <div className="max-h-52 space-y-1.5 overflow-y-auto border-t border-[#f0eee8] px-4 py-3">
                    {events.slice(-60).map((evt) => (
                      <div
                        key={evt.id}
                        className="flex items-start gap-2 text-[12.5px] text-[#4a4942]"
                      >
                        <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                        <span className="min-w-0 flex-1">
                          {formatActivityMessage(evt)}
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
