"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileCode2,
  GitBranch,
  History,
  ListChecks,
  Loader2,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { EngineeringPlanSections } from "@/components/workspace/engineering-plan-sections";
import { approveAndRunPlan } from "@/lib/agent/engine/approve-and-run-client";
import type { AgentExecutionDetailDTO } from "@/lib/agent/engine/execution-types";
import {
  PLAN_STATUS_HUMAN_META,
  RISK_EXPLANATIONS,
} from "@/lib/agent/engine/status-presentation";
import type {
  AgentTaskDTO,
  AgentTaskPlanDetailDTO,
  AgentTaskPlanSummaryDTO,
  TaskCategory,
  TaskComplexity,
  TaskFileStatus,
  TaskPriority,
  TaskStatus,
} from "@/lib/agent/planning/task-types";

interface TaskPlanPanelProps {
  projectId: string;
  conversationId?: string | null;
  initialPlanId?: string | null;
  onOpenFile: (filePath: string) => void;
  onExecutionStarted?: (execution: AgentExecutionDetailDTO) => void;
  onPlanUpdated?: (plan: AgentTaskPlanDetailDTO) => void;
  onSwitchToChat?: () => void;
  refreshToken?: number;
}

const TASK_STATUS_META: Record<
  TaskStatus,
  { label: string; className: string }
> = {
  pending: { label: "pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  ready: { label: "ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  blocked: { label: "blocked", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  approved: { label: "approved", className: "bg-[#edf5e4] text-[#3f6b18]" },
  skipped: { label: "skipped", className: "bg-[#f3f2ed] text-[#8b8980] line-through" },
  completed: { label: "completed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

const PRIORITY_META: Record<TaskPriority, string> = {
  critical: "bg-[#fbeceb] text-[#8f2d27]",
  high: "bg-[#fcf2dc] text-[#8a5d00]",
  medium: "bg-[#eef3ff] text-[#294c9e]",
  low: "bg-[#f3f2ed] text-[#5c5b55]",
};

const FILE_STATUS_META: Record<
  TaskFileStatus,
  { label: string; className: string }
> = {
  verified_existing: {
    label: "existing",
    className: "bg-[#edf5e4] text-[#3f6b18]",
  },
  potentially_affected: {
    label: "affected",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  newly_proposed: {
    label: "proposed",
    className: "bg-[#eef3ff] text-[#294c9e]",
  },
  unavailable: {
    label: "unavailable",
    className: "bg-[#fbeceb] text-[#8f2d27]",
  },
};

const CATEGORIES: TaskCategory[] = [
  "investigation",
  "frontend",
  "backend",
  "database",
  "api",
  "authentication",
  "testing",
  "configuration",
  "refactoring",
  "documentation",
  "infrastructure",
];

const PRIORITIES: TaskPriority[] = ["critical", "high", "medium", "low"];
const COMPLEXITIES: TaskComplexity[] = ["small", "medium", "large", "unknown"];

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function TaskPlanPanel({
  projectId,
  conversationId,
  initialPlanId,
  onOpenFile,
  onExecutionStarted,
  onPlanUpdated,
  onSwitchToChat,
  refreshToken = 0,
}: TaskPlanPanelProps) {
  const [plans, setPlans] = useState<AgentTaskPlanSummaryDTO[]>([]);
  const [activePlanId, setActivePlanId] = useState<string | null>(
    initialPlanId ?? null
  );
  const [activePlan, setActivePlan] =
    useState<AgentTaskPlanDetailDTO | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [retryableExecution, setRetryableExecution] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [showAdvancedPlan, setShowAdvancedPlan] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<
    "engineering" | "tasks" | "deps" | "history"
  >("tasks");
  const [showEngPlanner, setShowEngPlanner] = useState(false);
  const [engRequest, setEngRequest] = useState("");
  const [generatingEngPlan, setGeneratingEngPlan] = useState(false);
  const [expandedTaskKeys, setExpandedTaskKeys] = useState<Set<string>>(
    new Set()
  );
  const approveRunLockRef = useRef(false);

  // Approval / rejection UI states
  const [showApproveConfirm, setShowApproveConfirm] = useState(false);
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [rejectReason, setRejectReason] = useState("");

  // Edit task state
  const [editingTaskKey, setEditingTaskKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    description: string;
    category: TaskCategory;
    priority: TaskPriority;
    complexity: TaskComplexity;
    dependencies: string;
    acceptanceCriteria: string;
    verification: string;
  } | null>(null);

  // Add task state
  const [showAddTask, setShowAddTask] = useState(false);
  const [newTaskDraft, setNewTaskDraft] = useState({
    title: "",
    description: "",
    category: "backend" as TaskCategory,
    priority: "medium" as TaskPriority,
    complexity: "medium" as TaskComplexity,
    dependencies: "",
    verification: "",
  });

  const loadPlans = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/agent/plans`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        plans?: AgentTaskPlanSummaryDTO[];
        error?: string;
      } | null;
      if (!res.ok) {
        setError(data?.error || "Unable to load task plans.");
        return;
      }
      const list = data?.plans ?? [];
      setPlans(list);
      setActivePlanId((prev) => {
        if (initialPlanId && list.some((p) => p.id === initialPlanId)) {
          return initialPlanId;
        }
        if (prev && list.some((p) => p.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch {
      setError("Network error while loading task plans.");
    } finally {
      setLoadingList(false);
    }
  }, [projectId, initialPlanId]);

  const [prevInitialPlanId, setPrevInitialPlanId] = useState(initialPlanId);
  if (initialPlanId !== prevInitialPlanId) {
    setPrevInitialPlanId(initialPlanId);
    if (initialPlanId) {
      setActivePlanId(initialPlanId);
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/agent/plans`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          plans?: AgentTaskPlanSummaryDTO[];
          error?: string;
        } | null;
        if (cancelled) return;
        if (!res.ok) {
          setError(data?.error || "Unable to load task plans.");
          return;
        }
        const list = data?.plans ?? [];
        setPlans(list);
        setActivePlanId((prev) => {
          if (initialPlanId && list.some((p) => p.id === initialPlanId)) {
            return initialPlanId;
          }
          if (prev && list.some((p) => p.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      })
      .catch(() => {
        if (!cancelled) setError("Network error while loading task plans.");
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, initialPlanId, refreshToken]);

  useEffect(() => {
    if (!activePlanId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/agent/plans/${activePlanId}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          plan?: AgentTaskPlanDetailDTO;
          error?: string;
        } | null;
        if (cancelled) return;
        if (!res.ok || !data?.plan) {
          setError(data?.error || "Unable to load task plan.");
          return;
        }
        setActivePlan(data.plan);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Network error while loading task plan details.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPlan(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, activePlanId]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const canEdit =
    activePlan !== null &&
    (activePlan.status === "draft" || activePlan.status === "awaiting_review");

  const patchPlan = async (payload: Record<string, unknown>, label: string) => {
    if (!activePlan) return false;
    setBusyAction(label);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/plans/${activePlan.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedVersion: activePlan.version,
            ...payload,
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        plan?: AgentTaskPlanDetailDTO;
        error?: string;
      } | null;
      if (!res.ok || !data?.plan) {
        setError(data?.error || "Unable to update task plan.");
        return false;
      }
      setActivePlan(data.plan);
      void loadPlans();
      return true;
    } catch {
      setError("Network error while saving plan changes.");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleApproveAndRun = async (planOverride?: AgentTaskPlanDetailDTO) => {
    const targetPlan = planOverride ?? activePlan;
    if (!targetPlan || approveRunLockRef.current) return;
    approveRunLockRef.current = true;
    setBusyAction("approve_and_run");
    setError(null);
    setErrorDetails(null);
    setRetryableExecution(false);
    setShowErrorDetails(false);

    try {
      const result = await approveAndRunPlan({
        projectId,
        plan: targetPlan,
      });

      if (result.ok) {
        if (result.plan) {
          setActivePlan(result.plan);
          setActivePlanId(result.plan.id);
          onPlanUpdated?.(result.plan);
          void loadPlans();
        }
        setShowApproveConfirm(false);
        setShowRejectBox(false);
        if (result.startError) {
          setError("Plan approved, but execution could not start.");
          setErrorDetails(result.startError);
          setRetryableExecution(true);
        } else {
          flashNotice(
            result.reusedExisting
              ? "Opening existing execution for this plan."
              : "Plan approved — starting execution."
          );
        }
        onExecutionStarted?.(result.execution);
      } else {
        if (result.approvedPlan) {
          setActivePlan(result.approvedPlan);
          setActivePlanId(result.approvedPlan.id);
          onPlanUpdated?.(result.approvedPlan);
          void loadPlans();
        }
        setShowApproveConfirm(false);
        setError(result.error);
        setErrorDetails(result.details ?? null);
        setRetryableExecution(result.phase === "execution");
      }
    } finally {
      approveRunLockRef.current = false;
      setBusyAction(null);
    }
  };

  const handlePlanAction = async (
    action: "approve" | "reject" | "cancel" | "duplicate" | "revise",
    body: Record<string, unknown> = {}
  ) => {
    if (!activePlan) return;
    setBusyAction(action);
    setError(null);
    setErrorDetails(null);
    setRetryableExecution(false);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/plans/${activePlan.id}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        plan?: AgentTaskPlanDetailDTO;
        error?: string;
      } | null;
      if (!res.ok || !data?.plan) {
        setError(data?.error || `Unable to ${action} plan.`);
        return;
      }
      setActivePlan(data.plan);
      setActivePlanId(data.plan.id);
      onPlanUpdated?.(data.plan);
      setShowApproveConfirm(false);
      setShowRejectBox(false);
      setRejectReason("");
      await loadPlans();
      if (action === "approve") {
        flashNotice("Plan approved and ready to execute.");
      } else if (action === "revise") {
        flashNotice("Created revised draft plan awaiting your review.");
      } else if (action === "duplicate") {
        flashNotice("Duplicated plan as a new draft.");
      } else if (action === "reject") {
        flashNotice("Plan declined.");
      } else {
        flashNotice("Plan cancelled.");
      }
    } catch {
      setError(`Network error while attempting to ${action} plan.`);
    } finally {
      setBusyAction(null);
    }
  };

  const openEditTask = (task: AgentTaskDTO) => {
    setEditingTaskKey(task.taskKey);
    setEditDraft({
      title: task.title,
      description: task.description,
      category: task.category,
      priority: task.priority,
      complexity: task.complexity,
      dependencies: task.dependencies.join(", "),
      acceptanceCriteria: task.acceptanceCriteria.join("\n"),
      verification: task.verification,
    });
    setExpandedTaskKeys((prev) => new Set(prev).add(task.taskKey));
  };

  const handleSaveTaskEdit = async (taskKey: string) => {
    if (!editDraft) return;
    const deps = editDraft.dependencies
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const criteria = editDraft.acceptanceCriteria
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await patchPlan(
      {
        updateTasks: [
          {
            taskKey,
            title: editDraft.title,
            description: editDraft.description,
            category: editDraft.category,
            priority: editDraft.priority,
            complexity: editDraft.complexity,
            dependencies: deps,
            acceptanceCriteria: criteria,
            verification: editDraft.verification,
          },
        ],
      },
      `edit-${taskKey}`
    );
    if (ok) {
      setEditingTaskKey(null);
      setEditDraft(null);
      flashNotice(`Updated ${taskKey}.`);
    }
  };

  const handleGenerateEngineeringPlan = async () => {
    const trimmed = engRequest.trim();
    if (trimmed.length < 3 || generatingEngPlan) return;
    setGeneratingEngPlan(true);
    setError(null);
    setErrorDetails(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/agent/plans/engineering`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            request: trimmed,
            persist: true,
            ...(conversationId ? { conversationId } : {}),
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Unable to generate engineering plan.");
        return;
      }
      if (data?.plan) {
        await loadPlans();
        setActivePlanId(data.plan.id);
        setActivePlan(data.plan);
        onPlanUpdated?.(data.plan);
        setSubTab("engineering");
        setShowEngPlanner(false);
        setEngRequest("");
        flashNotice("Stage 10.2 engineering plan generated (read-only).");
      }
    } catch {
      setError("Network error while generating engineering plan.");
    } finally {
      setGeneratingEngPlan(false);
    }
  };

  const handleAddTask = async () => {
    if (!newTaskDraft.title.trim() || !newTaskDraft.description.trim()) {
      setError("Please enter both a task title and description.");
      return;
    }
    const deps = newTaskDraft.dependencies
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await patchPlan(
      {
        addTasks: [
          {
            title: newTaskDraft.title.trim(),
            description: newTaskDraft.description.trim(),
            category: newTaskDraft.category,
            priority: newTaskDraft.priority,
            complexity: newTaskDraft.complexity,
            dependencies: deps,
            verification: newTaskDraft.verification.trim(),
            fileReferences: [],
            acceptanceCriteria: [],
            expectedOutcome: "",
            riskLevel: "medium",
          },
        ],
      },
      "add-task"
    );
    if (ok) {
      setShowAddTask(false);
      setNewTaskDraft({
        title: "",
        description: "",
        category: "backend",
        priority: "medium",
        complexity: "medium",
        dependencies: "",
        verification: "",
      });
      flashNotice("Added new task.");
    }
  };

  const handleReorder = async (index: number, direction: -1 | 1) => {
    if (!activePlan) return;
    const keys = activePlan.tasks.map((t) => t.taskKey);
    const target = index + direction;
    if (target < 0 || target >= keys.length) return;
    [keys[index], keys[target]] = [keys[target], keys[index]];
    await patchPlan({ reorderTaskKeys: keys }, "reorder");
  };

  if (loadingList) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        <div className="h-16 animate-pulse rounded-2xl bg-[#f3f2ed]" />
        <div className="h-24 animate-pulse rounded-2xl bg-[#f3f2ed]" />
        <div className="h-24 animate-pulse rounded-2xl bg-[#f3f2ed]" />
      </div>
    );
  }

  if (plans.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f3f2ed] text-[#5c5b55]">
          <ListChecks className="h-6 w-6" />
        </div>
        <h3 className="mt-4 text-[18px] font-semibold text-[#111110]">
          No plans yet
        </h3>
        <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-[#5c5b55]">
          Start by describing what you want PATCH to build or change. Your plan
          will appear here automatically for review and approval.
        </p>
        {onSwitchToChat && (
          <button
            type="button"
            onClick={onSwitchToChat}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2"
          >
            Describe a Task
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="patch-scroll flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-4 text-[14px]">
      {/* Plan selector + Stage 10.2 Engineering Planner trigger */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Select task plan"
          value={activePlanId ?? ""}
          onChange={(e) => {
            setActivePlanId(e.target.value);
            setShowApproveConfirm(false);
            setShowRejectBox(false);
            setEditingTaskKey(null);
            setRetryableExecution(false);
            setError(null);
            setErrorDetails(null);
          }}
          className="min-w-0 flex-1 truncate rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3 py-2 text-[13.5px] font-medium text-[#111110] focus:border-[#111110] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
        >
          {plans.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} (v{p.version} · {PLAN_STATUS_HUMAN_META[p.status].label})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setShowEngPlanner((v) => !v)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3 py-2 text-[12px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          New Engineering Plan
        </button>
      </div>

      {showEngPlanner && (
        <div className="mb-3 space-y-2 rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-3">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[#8b8980]">
            Stage 10.2 Engineering Planner (Read-Only)
          </div>
          <textarea
            rows={2}
            value={engRequest}
            onChange={(e) => setEngRequest(e.target.value)}
            placeholder="Describe the change (e.g. Add authentication middleware to /api/status, protect the route, and add tests for missing, malformed, expired and valid tokens)..."
            className="w-full rounded-xl border border-[#e8e6df] bg-white px-3 py-2 text-[12.5px] text-[#111110] placeholder:text-[#8b8980] focus:border-[#111110] focus:outline-none"
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generatingEngPlan || engRequest.trim().length < 3}
              onClick={() => void handleGenerateEngineeringPlan()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-3.5 py-1.5 text-[11.5px] font-medium text-[#faf9f6] disabled:opacity-40"
            >
              {generatingEngPlan ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generatingEngPlan ? "Analyzing & Planning..." : "Generate Plan"}
            </button>
            <button
              type="button"
              onClick={() => setShowEngPlanner(false)}
              className="rounded-full border border-[#e8e6df] bg-white px-3 py-1.5 text-[11.5px] text-[#5c5b55]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-3 space-y-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-3 text-[13.5px] text-[#84251f]"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 flex-1 break-words font-medium">{error}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {retryableExecution && activePlan?.status === "approved" && (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleApproveAndRun(activePlan)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111110] px-3.5 py-1.5 text-[12.5px] font-medium text-[#faf9f6] hover:bg-[#2a2a28] disabled:opacity-50"
              >
                {busyAction === "approve_and_run" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Retry Execution
              </button>
            )}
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

      {notice && (
        <div className="mb-2.5 flex items-center gap-1.5 rounded-xl border border-[#cfe3b8] bg-[#edf5e4] px-3 py-2 text-[11.5px] text-[#3f6b18]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {loadingPlan || !activePlan ? (
        <div className="space-y-2.5" aria-busy="true">
          <div className="h-24 animate-pulse rounded-2xl bg-[#f3f2ed]" />
          <div className="h-20 animate-pulse rounded-2xl bg-[#f3f2ed]" />
        </div>
      ) : (
        <div className="space-y-3">
          {/* Overview card */}
          <div className="space-y-3 rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium ${PLAN_STATUS_HUMAN_META[activePlan.status].className}`}
                  >
                    {PLAN_STATUS_HUMAN_META[activePlan.status].label}
                  </span>
                  <span className="text-[12px] text-[#6d6b63]">
                    Revision {activePlan.version}
                  </span>
                </div>
                <h3 className="mt-2 break-words text-[19px] font-semibold leading-snug text-[#111110]">
                  {activePlan.title}
                </h3>
                <p className="mt-1.5 break-words text-[14.5px] leading-relaxed text-[#4a4942]">
                  {activePlan.objective}
                </p>
                <p className="mt-1 text-[13px] text-[#6d6b63]">
                  {PLAN_STATUS_HUMAN_META[activePlan.status].description}
                </p>
              </div>
            </div>

            {/* Risk explanation summary */}
            {(() => {
              const highestRisk = activePlan.tasks.some(
                (t) => t.riskLevel === "high"
              )
                ? "high"
                : activePlan.tasks.some((t) => t.riskLevel === "medium")
                  ? "medium"
                  : "low";
              const riskMeta = RISK_EXPLANATIONS[highestRisk];
              return (
                <div
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[13px] ${riskMeta.className}`}
                >
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <span className="font-semibold">{riskMeta.label}:</span>{" "}
                    <span>{riskMeta.explanation}</span>
                  </div>
                </div>
              );
            })()}

            {/* Source warnings */}
            {activePlan.sourceContext?.requiresReconnect && (
              <div className="flex items-start gap-2 rounded-xl border border-[#f2dca8] bg-[#fcf7e8] px-3 py-2 text-[13px] text-[#705008]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  Local folder handle is disconnected. Reconnect the folder to
                  verify file references.
                </span>
              </div>
            )}

            {/* Primary & secondary workflow controls */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#eceae2] pt-3">
              {activePlan.status === "awaiting_review" && (
                <>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleApproveAndRun(activePlan)}
                    className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2 disabled:opacity-50"
                  >
                    {busyAction === "approve_and_run" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    {busyAction === "approve_and_run"
                      ? "Starting…"
                      : "Approve & Run"}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => {
                      setShowRejectBox((v) => !v);
                      setShowApproveConfirm(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3.5 py-2 text-[13px] font-medium text-[#84251f] hover:bg-[#fbeceb] disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject Plan
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() =>
                      void handlePlanAction("cancel", {
                        expectedVersion: activePlan.version,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3.5 py-2 text-[13px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-50"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                </>
              )}

              {activePlan.status === "approved" && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleApproveAndRun(activePlan)}
                  className="inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[14.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110] focus-visible:ring-offset-2 disabled:opacity-50"
                >
                  {busyAction === "approve_and_run" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {busyAction === "approve_and_run"
                    ? "Starting…"
                    : retryableExecution
                      ? "Retry Execution"
                      : "Start Execution"}
                </button>
              )}

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handlePlanAction("duplicate")}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#3b3a36] hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                <Copy className="h-3 w-3" />
                Duplicate
              </button>

              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handlePlanAction("revise")}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#3b3a36] hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                Revise Plan
              </button>

              <button
                type="button"
                onClick={() => setShowAdvancedPlan((v) => !v)}
                className="ml-auto text-[12px] font-medium text-[#6d6b63] hover:text-[#111110]"
              >
                {showAdvancedPlan ? "Hide details" : "Advanced details"}
              </button>
            </div>

            {showAdvancedPlan && (
              <div className="space-y-2 rounded-xl border border-[#e8e6df] bg-white p-3 text-[12px] text-[#5c5b55]">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div>
                    <div className="text-[11px] text-[#8b8980]">Tasks</div>
                    <div className="font-semibold text-[#111110]">
                      {activePlan.taskCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8b8980]">Complexity</div>
                    <div className="font-semibold capitalize text-[#111110]">
                      {activePlan.overallComplexity}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8b8980]">Created</div>
                    <div className="truncate font-medium text-[#111110]">
                      {formatDate(activePlan.createdAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#8b8980]">Approved</div>
                    <div className="truncate font-medium text-[#111110]">
                      {activePlan.approvedAt
                        ? formatDate(activePlan.approvedAt)
                        : "Not yet"}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[10.5px]">
                  {(["critical", "high", "medium", "low"] as const).map((p) => (
                    <span
                      key={p}
                      className={`rounded-full px-2 py-0.5 ${PRIORITY_META[p]}`}
                    >
                      {p}: {activePlan.priorityCounts[p]}
                    </span>
                  ))}
                </div>
                <div className="font-mono text-[10.5px] text-[#8b8980]">
                  Plan ID: {activePlan.id} · Status: {activePlan.status} · v{activePlan.version}
                </div>
              </div>
            )}

            {showApproveConfirm && (
              <div className="space-y-2 rounded-xl border border-[#cfe3b8] bg-[#edf5e4]/80 p-3 text-[13px] text-[#2c4b11]">
                <p className="font-semibold">
                  Confirm approval for revision {activePlan.version}?
                </p>
                <p className="text-[12.5px] leading-relaxed">
                  PATCH will approve this plan and start executing the tasks
                  using the Stage 8 execution engine.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleApproveAndRun(activePlan)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#3f6b18] px-4 py-1.5 font-medium text-white hover:bg-[#2f5211] disabled:opacity-50"
                  >
                    {busyAction === "approve_and_run" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    Approve & Run
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowApproveConfirm(false)}
                    className="rounded-full border border-[#bfd4a5] bg-white px-3 py-1.5 text-[#3f6b18]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {showRejectBox && (
              <div className="space-y-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb]/70 p-3 text-[13px]">
                <textarea
                  rows={2}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Optional reason for declining this plan..."
                  className="w-full resize-none rounded-lg border border-[#e8e6df] bg-white px-2.5 py-2 text-[13px] text-[#111110] focus:outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyAction === "reject"}
                    onClick={() =>
                      void handlePlanAction("reject", {
                        expectedVersion: activePlan.version,
                        reason: rejectReason,
                      })
                    }
                    className="rounded-full bg-[#8f2d27] px-4 py-1.5 font-medium text-white disabled:opacity-50"
                  >
                    Confirm Reject
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRejectBox(false)}
                    className="rounded-full border border-[#e8e6df] bg-white px-3 py-1.5 text-[#5c5b55]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceae2] pb-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ...(activePlan.engineeringPlan
                    ? [
                        {
                          id: "engineering" as const,
                          label: "Engineering",
                          icon: Sparkles,
                        },
                      ]
                    : []),
                  { id: "tasks" as const, label: `Tasks (${activePlan.tasks.length})`, icon: ListChecks },
                  { id: "deps" as const, label: "Dependencies", icon: GitBranch },
                  { id: "history" as const, label: `History (${activePlan.revisions.length})`, icon: History },
                ]
              ).map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSubTab(t.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      subTab === t.id
                        ? "bg-[#111110] text-[#faf9f6]"
                        : "text-[#5c5b55] hover:bg-[#f3f2ed]"
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    {t.label}
                  </button>
                );
              })}
            </div>
            {canEdit && subTab === "tasks" && (
              <button
                type="button"
                onClick={() => setShowAddTask((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full border border-[#e8e6df] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
              >
                <Plus className="h-3 w-3" />
                Add task
              </button>
            )}
          </div>

          {/* Stage 10.2 Engineering Plan Overview */}
          {subTab === "engineering" && activePlan.engineeringPlan && (
            <EngineeringPlanSections
              projectId={projectId}
              plan={activePlan.engineeringPlan}
              onOpenFile={onOpenFile}
              onDecisionResolved={(
                decisionId,
                action,
                selectedOptionId,
                authoritativeDecision
              ) => {
                setActivePlan((prev) => {
                  if (!prev || !prev.engineeringPlan) return prev;
                  const nextUserDecisions = prev.engineeringPlan.userDecisions.map(
                    (dec) => {
                      if (dec.id !== decisionId) return dec;
                      if (authoritativeDecision) {
                        return {
                          ...dec,
                          agentDecisionId: authoritativeDecision.id,
                          status: authoritativeDecision.status,
                          selectedOptionId:
                            authoritativeDecision.selectedOptionId ?? null,
                          userResponse:
                            authoritativeDecision.userResponse ?? null,
                          submittedAt:
                            authoritativeDecision.submittedAt ?? null,
                        };
                      }
                      return {
                        ...dec,
                        status:
                          action === "skip"
                            ? ("skipped" as const)
                            : ("submitted" as const),
                        selectedOptionId: selectedOptionId ?? null,
                      };
                    }
                  );
                  const updatedPlan: AgentTaskPlanDetailDTO = {
                    ...prev,
                    engineeringPlan: {
                      ...prev.engineeringPlan,
                      userDecisions: nextUserDecisions,
                    },
                  };
                  onPlanUpdated?.(updatedPlan);
                  return updatedPlan;
                });
                flashNotice(
                  authoritativeDecision?.status === "skipped" || action === "skip"
                    ? "Decision skipped."
                    : "Decision saved."
                );
              }}
            />
          )}

          {/* Add task form */}
          {showAddTask && canEdit && subTab === "tasks" && (
            <div className="space-y-2 rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-3">
              <input
                placeholder="Task title"
                value={newTaskDraft.title}
                onChange={(e) =>
                  setNewTaskDraft((d) => ({ ...d, title: e.target.value }))
                }
                className="w-full rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5 text-[12px] text-[#111110] focus:outline-none"
              />
              <textarea
                rows={2}
                placeholder="Detailed description"
                value={newTaskDraft.description}
                onChange={(e) =>
                  setNewTaskDraft((d) => ({ ...d, description: e.target.value }))
                }
                className="w-full resize-none rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5 text-[12px] text-[#111110] focus:outline-none"
              />
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                <select
                  value={newTaskDraft.category}
                  onChange={(e) =>
                    setNewTaskDraft((d) => ({
                      ...d,
                      category: e.target.value as TaskCategory,
                    }))
                  }
                  className="rounded-lg border border-[#e8e6df] bg-white px-2 py-1 text-[11.5px]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={newTaskDraft.priority}
                  onChange={(e) =>
                    setNewTaskDraft((d) => ({
                      ...d,
                      priority: e.target.value as TaskPriority,
                    }))
                  }
                  className="rounded-lg border border-[#e8e6df] bg-white px-2 py-1 text-[11.5px]"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={newTaskDraft.complexity}
                  onChange={(e) =>
                    setNewTaskDraft((d) => ({
                      ...d,
                      complexity: e.target.value as TaskComplexity,
                    }))
                  }
                  className="rounded-lg border border-[#e8e6df] bg-white px-2 py-1 text-[11.5px]"
                >
                  {COMPLEXITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <input
                placeholder="Dependencies (comma-separated, e.g. TASK-1, TASK-2)"
                value={newTaskDraft.dependencies}
                onChange={(e) =>
                  setNewTaskDraft((d) => ({
                    ...d,
                    dependencies: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#111110] focus:outline-none"
              />
              <input
                placeholder="Verification approach (optional)"
                value={newTaskDraft.verification}
                onChange={(e) =>
                  setNewTaskDraft((d) => ({
                    ...d,
                    verification: e.target.value,
                  }))
                }
                className="w-full rounded-lg border border-[#e8e6df] bg-white px-2.5 py-1.5 text-[11.5px] text-[#111110] focus:outline-none"
              />
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled={busyAction === "add-task"}
                  onClick={() => void handleAddTask()}
                  className="rounded-full bg-[#111110] px-3 py-1 text-[11.5px] font-medium text-[#faf9f6] disabled:opacity-50"
                >
                  Save Task
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddTask(false)}
                  className="rounded-full border border-[#e8e6df] bg-white px-2.5 py-1 text-[11.5px] text-[#5c5b55]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Tasks list */}
          {subTab === "tasks" && (
            <div className="space-y-2">
              {activePlan.tasks.map((task, idx) => {
                const expanded = expandedTaskKeys.has(task.taskKey);
                const isEditing = editingTaskKey === task.taskKey && editDraft;
                const toggleExpand = () => {
                  setExpandedTaskKeys((prev) => {
                    const next = new Set(prev);
                    if (next.has(task.taskKey)) next.delete(task.taskKey);
                    else next.add(task.taskKey);
                    return next;
                  });
                };

                return (
                  <div
                    key={task.taskKey}
                    className={`rounded-2xl border bg-white p-3 ${
                      task.status === "skipped"
                        ? "border-[#eceae2] opacity-75"
                        : "border-[#e4e2da]"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        onClick={toggleExpand}
                        aria-label={`Toggle ${task.taskKey} details`}
                        className="mt-0.5 shrink-0 text-[#8b8980] hover:text-[#111110]"
                      >
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[10px] font-semibold text-[#8b8980]">
                            {idx + 1}. {task.taskKey}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium ${TASK_STATUS_META[task.status].className}`}
                          >
                            {TASK_STATUS_META[task.status].label}
                          </span>
                          <span
                            className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${PRIORITY_META[task.priority]}`}
                          >
                            {task.priority}
                          </span>
                          <span className="rounded-full bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[9.5px] text-[#5c5b55]">
                            {task.category}
                          </span>
                          <span className="rounded-full bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[9.5px] text-[#5c5b55]">
                            {task.complexity}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={toggleExpand}
                          className="mt-1 block w-full break-words text-left text-[12.5px] font-medium text-[#111110]"
                        >
                          {task.title}
                        </button>
                        {task.dependencies.length > 0 && (
                          <div className="mt-1 font-mono text-[10px] text-[#8b8980]">
                            Depends on: {task.dependencies.join(", ")}
                          </div>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-2.5 space-y-2 border-t border-[#f0eee8] pt-2.5">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              value={editDraft.title}
                              onChange={(e) =>
                                setEditDraft((d) =>
                                  d ? { ...d, title: e.target.value } : d
                                )
                              }
                              className="w-full rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 text-[12px]"
                            />
                            <textarea
                              rows={3}
                              value={editDraft.description}
                              onChange={(e) =>
                                setEditDraft((d) =>
                                  d ? { ...d, description: e.target.value } : d
                                )
                              }
                              className="w-full resize-none rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 text-[12px]"
                            />
                            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                              <select
                                value={editDraft.category}
                                onChange={(e) =>
                                  setEditDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          category: e.target.value as TaskCategory,
                                        }
                                      : d
                                  )
                                }
                                className="rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 text-[11px]"
                              >
                                {CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editDraft.priority}
                                onChange={(e) =>
                                  setEditDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          priority: e.target.value as TaskPriority,
                                        }
                                      : d
                                  )
                                }
                                className="rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 text-[11px]"
                              >
                                {PRIORITIES.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editDraft.complexity}
                                onChange={(e) =>
                                  setEditDraft((d) =>
                                    d
                                      ? {
                                          ...d,
                                          complexity: e.target
                                            .value as TaskComplexity,
                                        }
                                      : d
                                  )
                                }
                                className="rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 text-[11px]"
                              >
                                {COMPLEXITIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              placeholder="Dependencies (comma-separated)"
                              value={editDraft.dependencies}
                              onChange={(e) =>
                                setEditDraft((d) =>
                                  d ? { ...d, dependencies: e.target.value } : d
                                )
                              }
                              className="w-full rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 font-mono text-[11px]"
                            />
                            <textarea
                              rows={2}
                              placeholder="Acceptance criteria (one per line)"
                              value={editDraft.acceptanceCriteria}
                              onChange={(e) =>
                                setEditDraft((d) =>
                                  d
                                    ? {
                                        ...d,
                                        acceptanceCriteria: e.target.value,
                                      }
                                    : d
                                )
                              }
                              className="w-full resize-none rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 text-[11.5px]"
                            />
                            <input
                              placeholder="Verification approach"
                              value={editDraft.verification}
                              onChange={(e) =>
                                setEditDraft((d) =>
                                  d ? { ...d, verification: e.target.value } : d
                                )
                              }
                              className="w-full rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1.5 text-[11.5px]"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  void handleSaveTaskEdit(task.taskKey)
                                }
                                className="rounded-full bg-[#111110] px-3 py-1 text-[11px] font-medium text-[#faf9f6]"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTaskKey(null);
                                  setEditDraft(null);
                                }}
                                className="rounded-full border border-[#e8e6df] px-2.5 py-1 text-[11px] text-[#5c5b55]"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="break-words leading-relaxed text-[#5c5b55]">
                              {task.description}
                            </p>

                            {task.fileReferences.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {task.fileReferences.map((f, fIdx) => {
                                  const meta = FILE_STATUS_META[f.status];
                                  return (
                                    <button
                                      key={`${f.path}-${fIdx}`}
                                      type="button"
                                      onClick={() => {
                                        if (
                                          f.status !== "newly_proposed" &&
                                          f.status !== "unavailable"
                                        ) {
                                          onOpenFile(f.path);
                                        }
                                      }}
                                      title={f.reason}
                                      className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10.5px] text-[#111110] hover:bg-[#f3f2ed]"
                                    >
                                      <FileCode2 className="h-3 w-3 shrink-0 text-[#8b8980]" />
                                      <span className="truncate">{f.path}</span>
                                      <span
                                        className={`shrink-0 rounded px-1 text-[9.5px] font-medium ${meta.className}`}
                                      >
                                        {meta.label}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {task.acceptanceCriteria.length > 0 && (
                              <div className="space-y-0.5 text-[11px] text-[#3b3a36]">
                                <div className="font-mono text-[9.5px] uppercase text-[#8b8980]">
                                  Acceptance criteria
                                </div>
                                {task.acceptanceCriteria.map((c, cIdx) => (
                                  <div key={cIdx} className="flex items-start gap-1.5">
                                    <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#4f7e21]" />
                                    <span>{c}</span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {task.verification && (
                              <div className="text-[11px] text-[#5c5b55]">
                                <span className="font-medium text-[#3b3a36]">
                                  Verification:
                                </span>{" "}
                                {task.verification}
                              </div>
                            )}

                            {canEdit && (
                              <div className="flex flex-wrap items-center gap-1 pt-1">
                                <button
                                  type="button"
                                  onClick={() => openEditTask(task)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 text-[10.5px] text-[#111110] hover:bg-[#f3f2ed]"
                                >
                                  <Pencil className="h-2.5 w-2.5" />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    void patchPlan(
                                      {
                                        updateTasks: [
                                          {
                                            taskKey: task.taskKey,
                                            skipped: task.status !== "skipped",
                                          },
                                        ],
                                      },
                                      `skip-${task.taskKey}`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#e8e6df] bg-[#faf9f6] px-2 py-1 text-[10.5px] text-[#5c5b55] hover:bg-[#f3f2ed]"
                                >
                                  <SkipForward className="h-2.5 w-2.5" />
                                  {task.status === "skipped" ? "Restore" : "Skip"}
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === 0 || busyAction !== null}
                                  onClick={() => void handleReorder(idx, -1)}
                                  aria-label={`Move ${task.taskKey} up`}
                                  className="rounded-lg border border-[#e8e6df] bg-[#faf9f6] p-1 text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-35"
                                >
                                  <ArrowUp className="h-2.5 w-2.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    idx === activePlan.tasks.length - 1 ||
                                    busyAction !== null
                                  }
                                  onClick={() => void handleReorder(idx, 1)}
                                  aria-label={`Move ${task.taskKey} down`}
                                  className="rounded-lg border border-[#e8e6df] bg-[#faf9f6] p-1 text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-35"
                                >
                                  <ArrowDown className="h-2.5 w-2.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    void patchPlan(
                                      {
                                        removeTaskKeys: [
                                          { taskKey: task.taskKey },
                                        ],
                                      },
                                      `remove-${task.taskKey}`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#f2d0cd] bg-white px-2 py-1 text-[10.5px] text-[#8f2d27] hover:bg-[#fbeceb]"
                                >
                                  <Trash2 className="h-2.5 w-2.5" />
                                  Remove
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Lightweight DAG dependency visualization */}
          {subTab === "deps" && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                <span className="rounded-full bg-[#eef3ff] px-2 py-0.5 text-[#294c9e]">
                  Independent: {activePlan.dependencyGraph.independentTaskIds.length}
                </span>
                <span className="rounded-full bg-[#edf5e4] px-2 py-0.5 text-[#3f6b18]">
                  Ready: {activePlan.dependencyGraph.readyTaskIds.length}
                </span>
                <span className="rounded-full bg-[#fcf2dc] px-2 py-0.5 text-[#8a5d00]">
                  Blocked: {activePlan.dependencyGraph.blockedTaskIds.length}
                </span>
              </div>

              {activePlan.dependencyGraph.criticalPath &&
                activePlan.dependencyGraph.criticalPath.length > 0 && (
                  <div className="rounded-xl border border-[#e4e2da] bg-[#faf9f6] px-3 py-2 font-mono text-[10.5px] text-[#3b3a36]">
                    <span className="font-semibold text-[#111110]">
                      Critical path:{" "}
                    </span>
                    <span className="break-all">
                      {activePlan.dependencyGraph.criticalPath.join(" → ")}
                    </span>
                  </div>
                )}

              {activePlan.dependencyGraph.levels.map((levelKeys, levelIdx) => (
                <div
                  key={levelIdx}
                  className="rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-3"
                >
                  <div className="mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                    <span>Stage {levelIdx + 1}</span>
                    {levelKeys.length > 1 && (
                      <span className="rounded-full bg-[#eef3ff] px-1.5 py-0.5 text-[9.5px] normal-case text-[#294c9e]">
                        Parallelizable ({levelKeys.length})
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {levelKeys.map((key) => {
                      const task = activePlan.tasks.find(
                        (t) => t.taskKey === key
                      );
                      if (!task) return null;
                      return (
                        <div
                          key={key}
                          className="rounded-xl border border-[#e8e6df] bg-white px-2.5 py-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-mono text-[10.5px] font-semibold text-[#111110]">
                              {task.taskKey}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] ${TASK_STATUS_META[task.status].className}`}
                            >
                              {TASK_STATUS_META[task.status].label}
                            </span>
                          </div>
                          <div className="mt-0.5 break-words text-[11.5px] text-[#3b3a36]">
                            {task.title}
                          </div>
                          {task.dependencies.length > 0 && (
                            <div className="mt-1 font-mono text-[10px] text-[#8b8980]">
                              ← requires {task.dependencies.join(", ")}
                            </div>
                          )}
                          {activePlan.dependencyGraph.dependencyExplanations?.[
                            task.taskKey
                          ] && (
                            <div className="mt-0.5 text-[10.5px] text-[#6d6c66]">
                              {
                                activePlan.dependencyGraph
                                  .dependencyExplanations[task.taskKey]
                              }
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Plan history / audit log */}
          {subTab === "history" && (
            <div className="space-y-2">
              {activePlan.revisions.map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5 font-mono text-[10px] text-[#8b8980]">
                    <span>
                      v{rev.version} · {rev.actorType} · {rev.action}
                    </span>
                    <span>{formatDate(rev.createdAt)}</span>
                  </div>
                  <p className="mt-1 break-words text-[11.5px] text-[#3b3a36]">
                    {rev.summary}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
