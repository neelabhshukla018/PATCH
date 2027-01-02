"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  FileDiff,
  FilePlus2,
  FilePenLine,
  FileX2,
  GitBranch,
  History,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  CHANGE_SET_STATUS_META,
  type ChangeSetDetailDTO,
  type ChangeSetItemStatus,
  type ChangeSetOperation,
  type ChangeSetSummaryDTO,
} from "@/lib/agent/changes/change-set-types";
import { applyLocalChangeSetInBrowser } from "@/lib/agent/changes/change-set-client";
import { ChangeSetDiffViewer } from "@/components/workspace/change-set-diff-viewer";
import type { AgentTaskPlanSummaryDTO } from "@/lib/agent/planning/task-types";

interface ChangeSetsPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
  refreshToken?: number;
  onOpenFile?: (filePath: string) => void;
  onApplied?: () => void;
}

const OP_META: Record<
  ChangeSetOperation,
  { label: string; className: string; icon: typeof FilePlus2 }
> = {
  create: {
    label: "Create",
    className: "bg-[#edf5e4] text-[#3f6b18]",
    icon: FilePlus2,
  },
  modify: {
    label: "Modify",
    className: "bg-[#eef3ff] text-[#294c9e]",
    icon: FilePenLine,
  },
  delete: {
    label: "Delete",
    className: "bg-[#fbeceb] text-[#8f2d27]",
    icon: FileX2,
  },
  rename: {
    label: "Rename",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
    icon: ArrowRight,
  },
};

const ITEM_STATUS_META: Record<
  ChangeSetItemStatus,
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  validated: { label: "Validated", className: "bg-[#eef3ff] text-[#294c9e]" },
  ready: { label: "Ready", className: "bg-[#eef3ff] text-[#294c9e]" },
  applied: { label: "Applied", className: "bg-[#edf5e4] text-[#3f6b18]" },
  skipped: { label: "Skipped", className: "bg-[#f3f2ed] text-[#8b8980]" },
  conflict: { label: "Conflict", className: "bg-[#fbeceb] text-[#8f2d27]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  rolled_back: { label: "Rolled back", className: "bg-[#eef3ff] text-[#294c9e]" },
};

function shortHash(hash: string | null): string {
  if (!hash) return "—";
  const clean = hash.replace(/^sha256:/, "");
  return clean.length > 10 ? `${clean.slice(0, 10)}…` : clean;
}

function formatTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

interface DraftOpRow {
  operation: ChangeSetOperation;
  path: string;
  newPath: string;
  summary: string;
  proposedContent: string;
}

export function ChangeSetsPanel({
  projectId,
  projectSource,
  refreshToken = 0,
  onOpenFile,
  onApplied,
}: ChangeSetsPanelProps) {
  const [changeSets, setChangeSets] = useState<ChangeSetSummaryDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChangeSetDetailDTO | null>(null);
  const [plans, setPlans] = useState<AgentTaskPlanSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reviewingItemKey, setReviewingItemKey] = useState<string | null | undefined>(undefined);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [createDescription, setCreateDescription] = useState("");
  const [createOps, setCreateOps] = useState<DraftOpRow[]>([
    { operation: "modify", path: "", newPath: "", summary: "", proposedContent: "" },
  ]);
  const [selectedPlanId, setSelectedPlanId] = useState("");

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [csRes, planRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/change-sets`, { cache: "no-store" }),
        fetch(`/api/projects/${projectId}/agent/plans`, { cache: "no-store" }),
      ]);
      const csData = await csRes.json().catch(() => null);
      if (!csRes.ok) {
        throw new Error(csData?.error || `Failed to load Change Sets (HTTP ${csRes.status}).`);
      }
      const list = Array.isArray(csData?.changeSets)
        ? (csData.changeSets as ChangeSetSummaryDTO[])
        : [];
      setChangeSets(list);
      setSelectedId((prev) =>
        prev && list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? null)
      );

      if (planRes.ok) {
        const planData = await planRes.json().catch(() => null);
        if (Array.isArray(planData?.plans)) {
          setPlans(planData.plans as AgentTaskPlanSummaryDTO[]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Change Sets.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const [csRes, planRes] = await Promise.all([
          fetch(`/api/projects/${projectId}/change-sets`, { cache: "no-store" }),
          fetch(`/api/projects/${projectId}/agent/plans`, { cache: "no-store" }),
        ]);
        const csData = await csRes.json().catch(() => null);
        if (cancelled) return;
        if (!csRes.ok) {
          throw new Error(
            csData?.error || `Failed to load Change Sets (HTTP ${csRes.status}).`
          );
        }
        const list = Array.isArray(csData?.changeSets)
          ? (csData.changeSets as ChangeSetSummaryDTO[])
          : [];
        setChangeSets(list);
        setSelectedId((prev) =>
          prev && list.some((c) => c.id === prev) ? prev : (list[0]?.id ?? null)
        );
        if (planRes.ok) {
          const planData = await planRes.json().catch(() => null);
          if (!cancelled && Array.isArray(planData?.plans)) {
            setPlans(planData.plans as AgentTaskPlanSummaryDTO[]);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load Change Sets."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedId) {
      return;
    }
    const run = async () => {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/change-sets/${selectedId}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(
            data?.error || `Failed to load Change Set (HTTP ${res.status}).`
          );
        }
        setDetail(data.changeSet as ChangeSetDetailDTO);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load Change Set."
          );
        }
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [projectId, selectedId]);

  const runAction = async (
    label: string,
    fn: () => Promise<ChangeSetDetailDTO | null>,
    successMsg?: string
  ) => {
    setActionBusy(label);
    setError(null);
    setNotice(null);
    try {
      const updated = await fn();
      if (updated) {
        setDetail(updated);
        setSelectedId(updated.id);
      }
      if (successMsg) setNotice(successMsg);
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Action "${label}" failed.`);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCreateChangeSet = async () => {
    const validOps = createOps.filter((op) => op.path.trim().length > 0);
    if (!createTitle.trim() || validOps.length === 0) {
      setError("Enter a title and at least one file path.");
      return;
    }

    await runAction(
      "create",
      async () => {
        const res = await fetch(`/api/projects/${projectId}/change-sets`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: createTitle.trim(),
            description: createDescription.trim() || undefined,
            items: validOps.map((op, i) => ({
              itemKey: `chg-${i + 1}`,
              operation: op.operation,
              path: op.path.trim(),
              newPath:
                op.operation === "rename" && op.newPath.trim()
                  ? op.newPath.trim()
                  : undefined,
              summary: op.summary.trim() || undefined,
              proposedContent:
                op.operation === "create" || op.operation === "modify"
                  ? op.proposedContent
                  : null,
            })),
          }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "Failed to create Change Set.");
        setShowCreate(false);
        setCreateTitle("");
        setCreateDescription("");
        setCreateOps([
          { operation: "modify", path: "", newPath: "", summary: "", proposedContent: "" },
        ]);
        return data.changeSet as ChangeSetDetailDTO;
      },
      "Change Set prepared."
    );
  };

  const handlePrepareFromPlan = async () => {
    if (!selectedPlanId) {
      setError("Select an engineering plan first.");
      return;
    }
    await runAction(
      "from-plan",
      async () => {
        const res = await fetch(`/api/projects/${projectId}/change-sets/from-plan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ planId: selectedPlanId }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || "Failed to prepare from plan.");
        setSelectedPlanId("");
        return data.changeSet as ChangeSetDetailDTO;
      },
      "Change Set prepared from engineering plan."
    );
  };

  const postTransition = async (endpoint: string, body?: Record<string, unknown>) => {
    if (!detail) return null;
    const res = await fetch(
      `/api/projects/${projectId}/change-sets/${detail.id}/${endpoint}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      }
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error || `Failed to ${endpoint} Change Set.`);
    return data.changeSet as ChangeSetDetailDTO;
  };

  const handleApply = async () => {
    if (!detail) return;
    if (projectSource === "GITHUB") {
      setError("GitHub projects are strictly read-only. Change Sets cannot modify remote repositories.");
      return;
    }

    const hasDelete = detail.items.some((i) => i.operation === "delete");
    if (projectSource === "LOCAL") {
      await runAction(
        "apply",
        async () => {
          const outcomes = await applyLocalChangeSetInBrowser({
            projectId,
            changeSet: detail,
          });
          const res = await fetch(
            `/api/projects/${projectId}/change-sets/${detail.id}/local-result`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ results: outcomes }),
            }
          );
          const data = await res.json().catch(() => null);
          if (!res.ok) {
            throw new Error(data?.error || "Failed to record local apply results.");
          }
          onApplied?.();
          return data.changeSet as ChangeSetDetailDTO;
        },
        "Applied Change Set to local workspace."
      );
      return;
    }

    await runAction(
      "apply",
      async () => {
        const updated = await postTransition("apply", {
          confirmApply: true,
          confirmDestructive: hasDelete,
          stopOnError: true,
        });
        onApplied?.();
        return updated;
      },
      "Change Set applied."
    );
  };

  const statusMeta = detail ? CHANGE_SET_STATUS_META[detail.status] : null;
  const hasDeleteItems = detail?.items.some((i) => i.operation === "delete") ?? false;

  if (detail && reviewingItemKey !== undefined) {
    return (
      <ChangeSetDiffViewer
        projectId={projectId}
        changeSetId={detail.id}
        initialItemKey={reviewingItemKey ?? undefined}
        onBack={() => setReviewingItemKey(undefined)}
        onReviewChanged={() => {
          void loadList();
        }}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#faf9f5] text-[#111110]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e1da] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-[#5c5b55]" />
          <h2 className="text-[14px] font-semibold">Change Sets</h2>
          <span className="rounded-md bg-[#f3f2ed] px-2 py-0.5 text-[11px] font-medium text-[#5c5b55]">
            {projectSource === "GITHUB"
              ? "GitHub (Read-Only)"
              : projectSource === "LOCAL"
                ? "Local Workspace"
                : "Created (Virtual DB)"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2a2a27]"
          >
            {showCreate ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {showCreate ? "Close" : "New Change Set"}
          </button>
        </div>
      </div>

      {/* Notices & Errors */}
      {error && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-[#f2c8c5] bg-[#fbeceb] px-3 py-2 text-[12px] text-[#8f2d27]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="mx-4 mt-3 flex items-start gap-2 rounded-xl border border-[#cde0ba] bg-[#edf5e4] px-3 py-2 text-[12px] text-[#3f6b18]">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Adapter boundary notice */}
      {projectSource === "GITHUB" && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-[#e8d9a8] bg-[#fcf2dc] px-3 py-2 text-[12px] text-[#8a5d00]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>
            GitHub repositories are strictly read-only. You can prepare, validate, and review Change Sets, but applying changes remotely is disabled.
          </span>
        </div>
      )}

      {/* Create / Prepare Drawer */}
      {showCreate && (
        <div className="mx-4 mt-3 space-y-3 rounded-xl border border-[#e3e1da] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold">Prepare Change Set</h3>
            {plans.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={selectedPlanId}
                  onChange={(e) => setSelectedPlanId(e.target.value)}
                  className="rounded-lg border border-[#e3e1da] bg-[#faf9f5] px-2.5 py-1 text-[12px]"
                >
                  <option value="">Prepare from Engineering Plan…</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} (v{p.version})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handlePrepareFromPlan()}
                  disabled={!selectedPlanId || actionBusy !== null}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#e3e1da] bg-[#f3f2ed] px-2.5 py-1 text-[12px] font-medium hover:bg-[#e9e7e0] disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  From Plan
                </button>
              </div>
            )}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Change Set title (e.g., Update auth middleware)"
              value={createTitle}
              onChange={(e) => setCreateTitle(e.target.value)}
              className="rounded-lg border border-[#e3e1da] bg-[#faf9f5] px-3 py-1.5 text-[12px] outline-none focus:border-[#111110]"
            />
            <input
              type="text"
              placeholder="Optional description"
              value={createDescription}
              onChange={(e) => setCreateDescription(e.target.value)}
              className="rounded-lg border border-[#e3e1da] bg-[#faf9f5] px-3 py-1.5 text-[12px] outline-none focus:border-[#111110]"
            />
          </div>

          <div className="space-y-2">
            {createOps.map((op, idx) => (
              <div
                key={idx}
                className="grid gap-2 rounded-lg border border-[#eceae3] bg-[#faf9f5] p-2.5 sm:grid-cols-12"
              >
                <select
                  value={op.operation}
                  onChange={(e) => {
                    const val = e.target.value as ChangeSetOperation;
                    setCreateOps((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, operation: val } : row))
                    );
                  }}
                  className="rounded-md border border-[#e3e1da] bg-white px-2 py-1 text-[12px] sm:col-span-2"
                >
                  <option value="create">Create</option>
                  <option value="modify">Modify</option>
                  <option value="delete">Delete</option>
                  <option value="rename">Rename</option>
                </select>
                <input
                  type="text"
                  placeholder="Relative file path (e.g., src/app/page.tsx)"
                  value={op.path}
                  onChange={(e) =>
                    setCreateOps((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, path: e.target.value } : row))
                    )
                  }
                  className="rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 font-mono text-[12px] sm:col-span-4"
                />
                {op.operation === "rename" ? (
                  <input
                    type="text"
                    placeholder="New path"
                    value={op.newPath}
                    onChange={(e) =>
                      setCreateOps((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, newPath: e.target.value } : row
                        )
                      )
                    }
                    className="rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 font-mono text-[12px] sm:col-span-3"
                  />
                ) : (
                  <input
                    type="text"
                    placeholder="Summary"
                    value={op.summary}
                    onChange={(e) =>
                      setCreateOps((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, summary: e.target.value } : row
                        )
                      )
                    }
                    className="rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 text-[12px] sm:col-span-3"
                  />
                )}
                <div className="flex items-center justify-end gap-1 sm:col-span-3">
                  {createOps.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCreateOps((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="rounded-md p-1 text-[#8b8980] hover:bg-[#fbeceb] hover:text-[#8f2d27]"
                      aria-label="Remove operation"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {(op.operation === "create" || op.operation === "modify") && (
                  <textarea
                    rows={2}
                    placeholder="Proposed file content (optional during draft; required before apply)"
                    value={op.proposedContent}
                    onChange={(e) =>
                      setCreateOps((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, proposedContent: e.target.value } : row
                        )
                      )
                    }
                    className="rounded-md border border-[#e3e1da] bg-white px-2.5 py-1.5 font-mono text-[11px] sm:col-span-12"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() =>
                setCreateOps((prev) => [
                  ...prev,
                  {
                    operation: "modify",
                    path: "",
                    newPath: "",
                    summary: "",
                    proposedContent: "",
                  },
                ])
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Operation
            </button>
            <button
              type="button"
              onClick={() => void handleCreateChangeSet()}
              disabled={actionBusy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#2a2a27] disabled:opacity-50"
            >
              {actionBusy === "create" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Create Change Set
            </button>
          </div>
        </div>
      )}

      {/* Main split view */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-hidden lg:grid-cols-12">
        {/* List column */}
        <div className="overflow-y-auto border-b border-[#e3e1da] bg-white/60 p-3 lg:col-span-4 lg:border-b-0 lg:border-r">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-[12px] text-[#5c5b55]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading Change Sets…
            </div>
          ) : changeSets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#dcd9cf] bg-white p-6 text-center">
              <Layers className="mx-auto mb-2 h-6 w-6 text-[#8b8980]" />
              <p className="text-[13px] font-medium">No Change Sets yet</p>
              <p className="mt-1 text-[12px] text-[#5c5b55]">
                Prepare a multi-file Change Set manually or from a Stage 10.2 engineering plan.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {changeSets.map((cs) => {
                const meta = CHANGE_SET_STATUS_META[cs.status];
                const isSelected = cs.id === selectedId;
                return (
                  <button
                    key={cs.id}
                    type="button"
                    onClick={() => setSelectedId(cs.id)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? "border-[#111110] bg-white shadow-[0_1px_4px_-1px_rgba(17,17,16,0.08)]"
                        : "border-[#e3e1da] bg-white/80 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="line-clamp-1 text-[13px] font-medium text-[#111110]">
                        {cs.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-[#5c5b55]">
                      <span>{cs.itemCounts.total} op(s)</span>
                      {cs.itemCounts.create > 0 && (
                        <span className="text-[#3f6b18]">+{cs.itemCounts.create}</span>
                      )}
                      {cs.itemCounts.modify > 0 && (
                        <span className="text-[#294c9e]">~{cs.itemCounts.modify}</span>
                      )}
                      {cs.itemCounts.delete > 0 && (
                        <span className="text-[#8f2d27]">-{cs.itemCounts.delete}</span>
                      )}
                      {cs.itemCounts.rename > 0 && (
                        <span className="text-[#8a5d00]">→{cs.itemCounts.rename}</span>
                      )}
                      {cs.blockingConflictCount > 0 && (
                        <span className="rounded bg-[#fbeceb] px-1.5 py-0.5 text-[10px] font-medium text-[#8f2d27]">
                          {cs.blockingConflictCount} conflict(s)
                        </span>
                      )}
                    </div>
                    {cs.planTitle && (
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] text-[#5c5b55]">
                        <GitBranch className="h-3 w-3" />
                        <span className="truncate">{cs.planTitle}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Detail column */}
        <div className="overflow-y-auto p-4 lg:col-span-8">
          {detailLoading ? (
            <div className="flex items-center justify-center py-12 text-[12px] text-[#5c5b55]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading Change Set details…
            </div>
          ) : !detail ? (
            <div className="rounded-xl border border-dashed border-[#dcd9cf] bg-white p-8 text-center text-[12px] text-[#5c5b55]">
              Select a Change Set to inspect operations, conflicts, impact analysis, and lifecycle actions.
            </div>
          ) : (
            <div className="space-y-4">
              {/* Detail header & actions */}
              <div className="rounded-xl border border-[#e3e1da] bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold">{detail.title}</h3>
                      {statusMeta && (
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${statusMeta.className}`}
                        >
                          {statusMeta.label}
                        </span>
                      )}
                      <span className="rounded-md bg-[#f3f2ed] px-2 py-0.5 text-[11px] text-[#5c5b55]">
                        v{detail.version}
                      </span>
                    </div>
                    {detail.description && (
                      <p className="mt-1 text-[12px] text-[#5c5b55]">{detail.description}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8b8980]">
                      <span>Snapshot: {shortHash(detail.baseSnapshotHash)}</span>
                      {detail.planTitle && (
                        <span className="inline-flex items-center gap-1 font-sans text-[#5c5b55]">
                          <GitBranch className="h-3 w-3" />
                          Plan: {detail.planTitle} (v{detail.planVersion})
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Lifecycle Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewingItemKey(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#111110] bg-[#111110] px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#2a2a27]"
                    >
                      <FileDiff className="h-3.5 w-3.5" />
                      Review Diff
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy !== null}
                      onClick={() =>
                        void runAction(
                          "validate",
                          () => postTransition("validate", {}),
                          "Validation complete."
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Validate
                    </button>

                    {(detail.status === "draft" || detail.status === "ready") && (
                      <button
                        type="button"
                        disabled={actionBusy !== null || detail.blockingConflictCount > 0}
                        onClick={() =>
                          void runAction(
                            "submit",
                            () => postTransition("submit"),
                            "Submitted for approval."
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#294c9e] px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#223f84] disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Submit for Approval
                      </button>
                    )}

                    {detail.status === "awaiting_approval" && (
                      <>
                        <button
                          type="button"
                          disabled={actionBusy !== null || detail.blockingConflictCount > 0}
                          onClick={() =>
                            void runAction(
                              "approve",
                              () =>
                                postTransition("approve", { confirmApproval: true }),
                              "Change Set approved."
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#3f6b18] px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#325613] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() =>
                            void runAction(
                              "reject",
                              () => postTransition("reject", {}),
                              "Change Set rejected."
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#f2c8c5] bg-[#fbeceb] px-2.5 py-1.5 text-[12px] font-medium text-[#8f2d27] hover:bg-[#f6dcd9] disabled:opacity-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}

                    {(detail.status === "approved" ||
                      detail.status === "partially_applied") && (
                      <button
                        type="button"
                        disabled={actionBusy !== null || projectSource === "GITHUB"}
                        title={
                          projectSource === "GITHUB"
                            ? "GitHub repositories are read-only."
                            : hasDeleteItems
                              ? "Applies approved changes including deletions."
                              : "Applies approved changes."
                        }
                        onClick={() => void handleApply()}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#2a2a27] disabled:opacity-50"
                      >
                        {actionBusy === "apply" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                        {projectSource === "GITHUB" ? "Apply Disabled (Read-Only)" : "Apply"}
                      </button>
                    )}

                    {(detail.status === "applied" ||
                      detail.status === "partially_applied") &&
                      projectSource === "CREATED" && (
                        <button
                          type="button"
                          disabled={actionBusy !== null}
                          onClick={() =>
                            void runAction(
                              "rollback",
                              () =>
                                postTransition("rollback", { confirmRollback: true }),
                              "Change Set rolled back."
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Rollback
                        </button>
                      )}
                  </div>
                </div>
              </div>

              {/* Impact Summary (Stage 10.1 Integration) */}
              {detail.impactSummary && (
                <div className="rounded-xl border border-[#e3e1da] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[12px] font-semibold uppercase tracking-wide text-[#5c5b55]">
                      Stage 10.1 Impact Analysis
                    </h4>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        detail.impactSummary.riskLevel === "high" ||
                        detail.impactSummary.riskLevel === "critical"
                          ? "bg-[#fbeceb] text-[#8f2d27]"
                          : detail.impactSummary.riskLevel === "medium"
                            ? "bg-[#fcf2dc] text-[#8a5d00]"
                            : "bg-[#edf5e4] text-[#3f6b18]"
                      }`}
                    >
                      Risk: {detail.impactSummary.riskLevel}
                    </span>
                  </div>
                  <p className="mt-1 text-[12px] text-[#5c5b55]">
                    {detail.impactSummary.riskExplanation}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#5c5b55]">
                    <span>
                      Direct importers: <strong>{detail.impactSummary.directImporters.length}</strong>
                    </span>
                    <span>
                      Transitive dependents:{" "}
                      <strong>{detail.impactSummary.transitiveDependentCount}</strong>
                    </span>
                    <span>
                      Affected tests: <strong>{detail.impactSummary.affectedTests.length}</strong>
                    </span>
                    <span>
                      API routes: <strong>{detail.impactSummary.affectedApiRoutes.length}</strong>
                    </span>
                  </div>
                </div>
              )}

              {/* Conflicts */}
              {detail.conflicts.length > 0 && (
                <div className="rounded-xl border border-[#f2c8c5] bg-[#fbeceb] p-4">
                  <h4 className="flex items-center gap-1.5 text-[12px] font-semibold text-[#8f2d27]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Detected Conflicts ({detail.conflicts.length})
                  </h4>
                  <ul className="mt-2 space-y-1.5 text-[12px] text-[#6d221d]">
                    {detail.conflicts.map((c) => (
                      <li key={c.id} className="flex flex-col gap-0.5">
                        <span>
                          <strong className="uppercase text-[10px]">[{c.severity}]</strong>{" "}
                          <span className="font-mono">{c.path}</span> — {c.message}
                        </span>
                        {c.resolutionHint && (
                          <span className="text-[11px] opacity-80">Hint: {c.resolutionHint}</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Operations Table (No Stage 10.4 Diff Editor) */}
              <div className="overflow-hidden rounded-xl border border-[#e3e1da] bg-white">
                <div className="border-b border-[#e3e1da] px-4 py-2.5 text-[12px] font-semibold text-[#5c5b55]">
                  Operations ({detail.items.length})
                </div>
                <div className="divide-y divide-[#eceae3]">
                  {detail.items.map((item) => {
                    const opMeta = OP_META[item.operation];
                    const OpIcon = opMeta.icon;
                    const iStatus = ITEM_STATUS_META[item.status];
                    return (
                      <div key={item.id} className="px-4 py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${opMeta.className}`}
                            >
                              <OpIcon className="h-3 w-3" />
                              {opMeta.label}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenFile?.(item.path)}
                              className="truncate font-mono text-[12px] font-medium text-[#111110] hover:underline"
                            >
                              {item.path}
                            </button>
                            {item.newPath && (
                              <>
                                <ArrowRight className="h-3 w-3 text-[#8b8980]" />
                                <span className="truncate font-mono text-[12px] text-[#5c5b55]">
                                  {item.newPath}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setReviewingItemKey(item.itemKey)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#e3e1da] bg-white px-2 py-0.5 text-[10px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
                            >
                              <FileDiff className="h-3 w-3" />
                              Diff
                            </button>
                            {item.taskKey && (
                              <span className="rounded bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55]">
                                {item.taskKey}
                              </span>
                            )}
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${iStatus.className}`}
                            >
                              {iStatus.label}
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8b8980]">
                          <span>orig: {shortHash(item.originalHash)}</span>
                          <span>prop: {shortHash(item.proposedHash)}</span>
                          {item.appliedHash && (
                            <span className="text-[#3f6b18]">
                              applied: {shortHash(item.appliedHash)}
                            </span>
                          )}
                          {item.diffStats && (
                            <span>
                              +{item.diffStats.addedLines} / -{item.diffStats.removedLines}
                            </span>
                          )}
                        </div>
                        {item.errorMessage && (
                          <p className="mt-1 text-[11px] text-[#8f2d27]">{item.errorMessage}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Revisions Audit Trail */}
              <div className="rounded-xl border border-[#e3e1da] bg-white p-4">
                <h4 className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#5c5b55]">
                  <History className="h-3.5 w-3.5" />
                  Audit Trail ({detail.revisions.length})
                </h4>
                <div className="mt-2 space-y-1.5">
                  {detail.revisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="flex flex-wrap items-baseline justify-between gap-2 text-[12px]"
                    >
                      <span>
                        <span className="font-mono text-[11px] text-[#8b8980]">v{rev.version}</span>{" "}
                        <span className="font-medium">{rev.action}</span> —{" "}
                        <span className="text-[#5c5b55]">{rev.summary}</span>
                      </span>
                      <span className="text-[11px] text-[#8b8980]">
                        {formatTime(rev.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
