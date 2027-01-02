"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Ban,
  Binary,
  Check,
  CheckCircle2,
  Columns2,
  FileCode2,
  FilePenLine,
  FilePlus2,
  FileX2,
  History,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  Reply,
  Rows3,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  SYNTAX_TOKEN_CLASS,
  tokenizeCodeLine,
  type SupportedLanguage,
} from "@/lib/agent/changes/diff-syntax";
import {
  CHANGE_SET_STATUS_META,
  type ChangeSetOperation,
} from "@/lib/agent/changes/change-set-types";
import type {
  ChangeSetDiffPayload,
  ChangeSetDiffSide,
  ChangeSetFileDiffDTO,
  ChangeSetReviewDecision,
  ChangeSetReviewSummaryPayload,
  DiffViewMode,
  FileRiskLevel,
  ReviewCommentDTO,
} from "@/lib/agent/changes/review-types";

interface ChangeSetDiffViewerProps {
  projectId: string;
  changeSetId: string;
  initialItemKey?: string;
  onBack: () => void;
  onReviewChanged?: () => void;
}

const OP_GROUP_ORDER: ChangeSetOperation[] = ["create", "modify", "rename", "delete"];

const OP_META: Record<
  ChangeSetOperation,
  { label: string; groupLabel: string; className: string; icon: typeof FilePlus2 }
> = {
  create: {
    label: "Create",
    groupLabel: "Created",
    className: "bg-[#edf5e4] text-[#3f6b18]",
    icon: FilePlus2,
  },
  modify: {
    label: "Modify",
    groupLabel: "Modified",
    className: "bg-[#eef3ff] text-[#294c9e]",
    icon: FilePenLine,
  },
  rename: {
    label: "Rename",
    groupLabel: "Renamed",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
    icon: ArrowRight,
  },
  delete: {
    label: "Delete",
    groupLabel: "Deleted",
    className: "bg-[#fbeceb] text-[#8f2d27]",
    icon: FileX2,
  },
};

const RISK_META: Record<FileRiskLevel, { label: string; className: string }> = {
  low: { label: "Low risk", className: "bg-[#edf5e4] text-[#3f6b18]" },
  medium: { label: "Medium risk", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  high: { label: "High risk", className: "bg-[#fbeceb] text-[#8f2d27]" },
  critical: { label: "Critical", className: "bg-[#8f2d27] text-white" },
};

function shortHash(hash: string | null): string {
  if (!hash) return "—";
  const clean = hash.replace(/^sha256:/, "");
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTimestamp(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function HighlightedCode({
  text,
  language,
  searchQuery,
}: {
  text: string;
  language: SupportedLanguage;
  searchQuery: string;
}) {
  if (!text) return <span>{" "}</span>;
  const tokens = tokenizeCodeLine(text, language);
  const query = searchQuery.trim().toLowerCase();

  return (
    <>
      {tokens.map((tok, idx) => {
        const cls = SYNTAX_TOKEN_CLASS[tok.kind];
        if (!query || !tok.value.toLowerCase().includes(query)) {
          return (
            <span key={idx} className={cls}>
              {tok.value}
            </span>
          );
        }
        // Simple XSS-safe text highlight split
        const lowerVal = tok.value.toLowerCase();
        const parts: React.ReactNode[] = [];
        let cursor = 0;
        let hit = lowerVal.indexOf(query, cursor);
        let partIdx = 0;
        while (hit !== -1) {
          if (hit > cursor) {
            parts.push(tok.value.slice(cursor, hit));
          }
          parts.push(
            <mark
              key={partIdx++}
              className="rounded-sm bg-[#fae29c] px-0.5 text-[#111110]"
            >
              {tok.value.slice(hit, hit + query.length)}
            </mark>
          );
          cursor = hit + query.length;
          hit = lowerVal.indexOf(query, cursor);
        }
        if (cursor < tok.value.length) {
          parts.push(tok.value.slice(cursor));
        }
        return (
          <span key={idx} className={cls}>
            {parts}
          </span>
        );
      })}
    </>
  );
}

export function ChangeSetDiffViewer({
  projectId,
  changeSetId,
  initialItemKey,
  onBack,
  onReviewChanged,
}: ChangeSetDiffViewerProps) {
  const [payload, setPayload] = useState<ChangeSetDiffPayload | null>(null);
  const [reviewSummary, setReviewSummary] =
    useState<ChangeSetReviewSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [selectedItemKey, setSelectedItemKey] = useState<string | null>(
    initialItemKey ?? null
  );
  const [viewMode, setViewMode] = useState<DiffViewMode>("auto");
  const [isDesktop, setIsDesktop] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [showRiskPanel, setShowRiskPanel] = useState(false);
  const [showHistoryPanel, setShowHistoryPanel] = useState(false);

  // Comment composer state
  const [commentTarget, setCommentTarget] = useState<{
    side: ChangeSetDiffSide;
    lineNumber: number | null;
  } | null>(null);
  const [commentBody, setCommentBody] = useState("");
  const [replyParentId, setReplyParentId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState("");

  // Decision form state
  const [decisionNote, setDecisionNote] = useState("");
  const [pendingDecision, setPendingDecision] =
    useState<ChangeSetReviewDecision | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [diffRes, revRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/change-sets/${changeSetId}/diff`, {
          cache: "no-store",
        }),
        fetch(`/api/projects/${projectId}/change-sets/${changeSetId}/review`, {
          cache: "no-store",
        }),
      ]);
      const diffData = await diffRes.json().catch(() => null);
      if (!diffRes.ok) {
        throw new Error(
          diffData?.error || `Failed to load diff (HTTP ${diffRes.status}).`
        );
      }
      const nextPayload = diffData.diff as ChangeSetDiffPayload;
      setPayload(nextPayload);
      setSelectedItemKey((prev) => {
        if (prev && nextPayload.files.some((f) => f.itemKey === prev)) return prev;
        if (
          initialItemKey &&
          nextPayload.files.some((f) => f.itemKey === initialItemKey)
        ) {
          return initialItemKey;
        }
        return nextPayload.files[0]?.itemKey ?? null;
      });

      if (revRes.ok) {
        const revData = await revRes.json().catch(() => null);
        if (revData?.review) {
          setReviewSummary(revData.review as ChangeSetReviewSummaryPayload);
        }
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load diff preview."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId, changeSetId, initialItemKey]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const [diffRes, revRes] = await Promise.all([
          fetch(`/api/projects/${projectId}/change-sets/${changeSetId}/diff`, {
            cache: "no-store",
          }),
          fetch(`/api/projects/${projectId}/change-sets/${changeSetId}/review`, {
            cache: "no-store",
          }),
        ]);
        const diffData = await diffRes.json().catch(() => null);
        if (cancelled) return;
        if (!diffRes.ok) {
          throw new Error(
            diffData?.error || `Failed to load diff (HTTP ${diffRes.status}).`
          );
        }
        const nextPayload = diffData.diff as ChangeSetDiffPayload;
        setPayload(nextPayload);
        setSelectedItemKey((prev) => {
          if (prev && nextPayload.files.some((f) => f.itemKey === prev)) return prev;
          if (
            initialItemKey &&
            nextPayload.files.some((f) => f.itemKey === initialItemKey)
          ) {
            return initialItemKey;
          }
          return nextPayload.files[0]?.itemKey ?? null;
        });

        if (revRes.ok) {
          const revData = await revRes.json().catch(() => null);
          if (!cancelled && revData?.review) {
            setReviewSummary(revData.review as ChangeSetReviewSummaryPayload);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load diff preview."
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
  }, [projectId, changeSetId, initialItemKey]);

  const effectiveMode: "side-by-side" | "unified" =
    viewMode === "auto" ? (isDesktop ? "side-by-side" : "unified") : viewMode;

  const activeFile: ChangeSetFileDiffDTO | null = useMemo(() => {
    if (!payload) return null;
    return (
      payload.files.find((f) => f.itemKey === selectedItemKey) ??
      payload.files[0] ??
      null
    );
  }, [payload, selectedItemKey]);

  const groupedFiles = useMemo(() => {
    if (!payload) return [];
    return OP_GROUP_ORDER.map((op) => ({
      op,
      files: payload.files.filter((f) => f.operation === op),
    })).filter((g) => g.files.length > 0);
  }, [payload]);

  const activeComments: ReviewCommentDTO[] = useMemo(() => {
    if (!reviewSummary || !activeFile) return [];
    return reviewSummary.comments.filter((c) => c.itemId === activeFile.itemId);
  }, [reviewSummary, activeFile]);

  const fileLevelComments = useMemo(
    () => activeComments.filter((c) => c.diffSide === "file" || c.lineNumber === null),
    [activeComments]
  );

  const lineCommentsMap = useMemo(() => {
    const map = new Map<string, ReviewCommentDTO[]>();
    for (const c of activeComments) {
      if (c.diffSide === "file" || c.lineNumber === null) continue;
      const key = `${c.diffSide}:${c.lineNumber}`;
      const list = map.get(key) ?? [];
      list.push(c);
      map.set(key, list);
    }
    return map;
  }, [activeComments]);

  const searchMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !activeFile?.diff) return 0;
    let count = 0;
    for (const h of activeFile.diff.hunks) {
      for (const line of h.lines) {
        if (line.content.toLowerCase().includes(q)) count += 1;
      }
    }
    return count;
  }, [searchQuery, activeFile]);

  const handleToggleReviewed = async (file: ChangeSetFileDiffDTO) => {
    setBusy(`review-item:${file.itemKey}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/change-sets/${changeSetId}/review/items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemId: file.itemId,
            reviewed: !file.reviewState.reviewed,
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update review state.");
      }
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update file review state."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleAddComment = async () => {
    if (!activeFile || !commentTarget || !commentBody.trim()) return;
    setBusy("add-comment");
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/change-sets/${changeSetId}/review/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemId: activeFile.itemId,
            diffSide: commentTarget.side,
            lineNumber: commentTarget.lineNumber,
            body: commentBody.trim(),
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to add comment.");
      }
      setCommentBody("");
      setCommentTarget(null);
      setNotice("Comment added.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add comment.");
    } finally {
      setBusy(null);
    }
  };

  const handleReplyComment = async (parent: ReviewCommentDTO) => {
    if (!replyBody.trim()) return;
    setBusy(`reply:${parent.id}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/change-sets/${changeSetId}/review/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemId: parent.itemId,
            parentCommentId: parent.id,
            diffSide: parent.diffSide,
            lineNumber: parent.lineNumber,
            body: replyBody.trim(),
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to post reply.");
      }
      setReplyBody("");
      setReplyParentId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to post reply.");
    } finally {
      setBusy(null);
    }
  };

  const handleResolveComment = async (comment: ReviewCommentDTO) => {
    setBusy(`resolve:${comment.id}`);
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/change-sets/${changeSetId}/review/comments/${comment.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ resolved: !comment.isResolved }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to update comment resolution.");
      }
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to resolve comment."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSubmitDecision = async (decision: ChangeSetReviewDecision) => {
    if (!payload) return;
    setBusy(`decision:${decision}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/change-sets/${changeSetId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            summary: decisionNote.trim() || undefined,
            confirmApproval: decision === "approved",
            expectedVersion: payload.version,
            expectedSnapshotHash: payload.baseSnapshotHash,
          }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || "Failed to submit review decision.");
      }
      setDecisionNote("");
      setPendingDecision(null);
      setNotice(
        decision === "approved"
          ? "Review approved. Changes are NOT automatically applied — use Apply in the Change Set overview when ready."
          : decision === "changes_requested"
            ? "Changes requested. All comments and feedback are preserved."
            : "Change Set rejected."
      );
      await loadData();
      onReviewChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to submit review decision."
      );
    } finally {
      setBusy(null);
    }
  };

  if (loading && !payload) {
    return (
      <div className="flex h-full min-h-[300px] items-center justify-center bg-[#faf9f5] text-[13px] text-[#5c5b55]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Generating diff preview…
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-[#faf9f5] p-6 text-center">
        <AlertCircle className="h-6 w-6 text-[#8f2d27]" />
        <p className="text-[13px] text-[#8f2d27]">
          {error || "Unable to load diff preview."}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#e3e1da] bg-white px-3 py-1.5 text-[12px] font-medium hover:bg-[#f3f2ed]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Change Set
        </button>
      </div>
    );
  }

  const statusMeta = CHANGE_SET_STATUS_META[payload.status];
  const hasBlockingConflicts = payload.stats.blockingConflicts > 0;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[#faf9f5] text-[#111110]">
      {/* Top Review Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e1da] bg-white px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1 text-[12px] font-medium text-[#5c5b55] transition hover:bg-[#f3f2ed] hover:text-[#111110]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Overview
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="truncate text-[13px] font-semibold sm:text-[14px]">
                {payload.title}
              </h2>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${statusMeta.className}`}
              >
                {statusMeta.label}
              </span>
              <span className="rounded-md bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55]">
                v{payload.version}
              </span>
              {payload.isReadOnlySource && (
                <span className="rounded-md bg-[#fcf2dc] px-1.5 py-0.5 text-[10px] font-medium text-[#8a5d00]">
                  Read-Only
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Diff stats summary + controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-1.5 rounded-lg bg-[#f3f2ed] px-2.5 py-1 font-mono text-[11px] sm:flex">
            <span className="text-[#5c5b55]">{payload.stats.totalFiles} files</span>
            <span className="text-[#3f6b18]">+{payload.stats.totalAddedLines}</span>
            <span className="text-[#8f2d27]">-{payload.stats.totalRemovedLines}</span>
            <span className="text-[#5c5b55]">
              {payload.stats.reviewedFiles}/{payload.stats.totalFiles} reviewed
            </span>
          </div>

          <div
            className="inline-flex overflow-hidden rounded-lg border border-[#e3e1da] bg-white"
            role="group"
            aria-label="Diff view mode"
          >
            <button
              type="button"
              onClick={() => setViewMode("auto")}
              className={`px-2 py-1 text-[11px] font-medium transition ${
                viewMode === "auto"
                  ? "bg-[#111110] text-white"
                  : "text-[#5c5b55] hover:bg-[#f3f2ed]"
              }`}
            >
              Auto
            </button>
            <button
              type="button"
              onClick={() => setViewMode("side-by-side")}
              className={`inline-flex items-center gap-1 border-l border-[#e3e1da] px-2 py-1 text-[11px] font-medium transition ${
                viewMode === "side-by-side"
                  ? "bg-[#111110] text-white"
                  : "text-[#5c5b55] hover:bg-[#f3f2ed]"
              }`}
            >
              <Columns2 className="h-3 w-3" />
              Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode("unified")}
              className={`inline-flex items-center gap-1 border-l border-[#e3e1da] px-2 py-1 text-[11px] font-medium transition ${
                viewMode === "unified"
                  ? "bg-[#111110] text-white"
                  : "text-[#5c5b55] hover:bg-[#f3f2ed]"
              }`}
            >
              <Rows3 className="h-3 w-3" />
              Unified
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowHistoryPanel((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              showHistoryPanel
                ? "border-[#111110] bg-[#111110] text-white"
                : "border-[#e3e1da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed]"
            }`}
          >
            <History className="h-3.5 w-3.5" />
            History
          </button>

          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="rounded-lg border border-[#e3e1da] bg-white p-1.5 text-[#5c5b55] transition hover:bg-[#f3f2ed] disabled:opacity-50"
            aria-label="Refresh diff"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Banners */}
      {payload.hasStaleReview && (
        <div className="flex items-center gap-2 border-b border-[#ead9b5] bg-[#fcf2dc] px-4 py-1.5 text-[12px] text-[#8a5d00]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>
            A previous review decision is stale because this Change Set changed. Re-review before approving.
          </span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 border-b border-[#f2c8c5] bg-[#fbeceb] px-4 py-1.5 text-[12px] text-[#8f2d27]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 border-b border-[#cde0ba] bg-[#edf5e4] px-4 py-1.5 text-[12px] text-[#3f6b18]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Split: File Navigator + Diff Area */}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-12">
        {/* File Navigator */}
        <aside className="max-h-[180px] overflow-y-auto border-b border-[#e3e1da] bg-white/80 p-2.5 lg:col-span-3 lg:max-h-none lg:border-b-0 lg:border-r">
          {payload.files.length === 0 ? (
            <p className="p-3 text-[12px] text-[#8b8980]">
              No files in this Change Set.
            </p>
          ) : (
            <div className="space-y-3">
              {groupedFiles.map((group) => {
                const meta = OP_META[group.op];
                return (
                  <div key={group.op}>
                    <div className="mb-1 flex items-center justify-between px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#8b8980]">
                      <span>{meta.groupLabel}</span>
                      <span>{group.files.length}</span>
                    </div>
                    <div className="space-y-1">
                      {group.files.map((file) => {
                        const isSelected = activeFile?.itemKey === file.itemKey;
                        const OpIcon = meta.icon;
                        const riskMeta = RISK_META[file.risk.level];
                        return (
                          <button
                            key={file.itemId}
                            type="button"
                            onClick={() => {
                              setSelectedItemKey(file.itemKey);
                              setCommentTarget(null);
                            }}
                            className={`w-full rounded-lg border px-2 py-1.5 text-left transition ${
                              isSelected
                                ? "border-[#111110] bg-white shadow-[0_1px_3px_rgba(17,17,16,0.08)]"
                                : "border-transparent hover:border-[#e3e1da] hover:bg-white"
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <OpIcon className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
                              <span className="min-w-0 flex-1 truncate font-mono text-[11px] font-medium text-[#111110]">
                                {file.newPath
                                  ? `${file.path} → ${file.newPath}`
                                  : file.path}
                              </span>
                              {file.reviewState.reviewed && (
                                <CheckCircle2
                                  className="h-3.5 w-3.5 shrink-0 text-[#3f6b18]"
                                  aria-label="Reviewed"
                                />
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                              <span className="text-[#3f6b18]">
                                +{file.diff?.stats.addedLines ?? 0}
                              </span>
                              <span className="text-[#8f2d27]">
                                -{file.diff?.stats.removedLines ?? 0}
                              </span>
                              <span
                                className={`rounded px-1 py-0.5 font-sans text-[9px] font-medium ${riskMeta.className}`}
                              >
                                {file.risk.level}
                              </span>
                              {file.commentCount > 0 && (
                                <span className="inline-flex items-center gap-0.5 font-sans text-[#5c5b55]">
                                  <MessageSquare className="h-2.5 w-2.5" />
                                  {file.commentCount}
                                </span>
                              )}
                              {file.isBinary && (
                                <span className="rounded bg-[#f3f2ed] px-1 font-sans text-[9px] text-[#5c5b55]">
                                  BIN
                                </span>
                              )}
                              {file.isSensitive && (
                                <Lock className="h-2.5 w-2.5 text-[#8f2d27]" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Active File Diff + Comments + Risk */}
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden lg:col-span-9">
          {showHistoryPanel ? (
            <ReviewHistoryView
              summary={reviewSummary}
              onClose={() => setShowHistoryPanel(false)}
            />
          ) : !activeFile ? (
            <div className="flex flex-1 items-center justify-center p-8 text-[12px] text-[#8b8980]">
              Select a file from the navigator to inspect its diff.
            </div>
          ) : (
            <>
              {/* Active File Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e1da] bg-[#f3f2ed]/70 px-3 py-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${OP_META[activeFile.operation].className}`}
                  >
                    {OP_META[activeFile.operation].label}
                  </span>
                  <span className="truncate font-mono text-[12px] font-medium">
                    {activeFile.newPath
                      ? `${activeFile.path} → ${activeFile.newPath}`
                      : activeFile.path}
                  </span>
                  <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55]">
                    {activeFile.language}
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${RISK_META[activeFile.risk.level].className}`}
                  >
                    {RISK_META[activeFile.risk.level].label}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative flex items-center">
                    <Search className="pointer-events-none absolute left-2 h-3 w-3 text-[#8b8980]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search diff…"
                      className="w-32 rounded-md border border-[#e3e1da] bg-white py-1 pl-6 pr-2 text-[11px] outline-none focus:border-[#111110] sm:w-40"
                    />
                    {searchQuery.trim() && (
                      <span className="ml-1 font-mono text-[10px] text-[#5c5b55]">
                        {searchMatchCount}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowRiskPanel((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                      showRiskPanel
                        ? "border-[#111110] bg-[#111110] text-white"
                        : "border-[#e3e1da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed]"
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    Risk ({activeFile.risk.findings.length})
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setCommentTarget({ side: "file", lineNumber: null })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[#e3e1da] bg-white px-2 py-1 text-[11px] font-medium text-[#5c5b55] transition hover:bg-[#f3f2ed]"
                  >
                    <MessageSquare className="h-3 w-3" />
                    Comment
                  </button>

                  <button
                    type="button"
                    disabled={busy === `review-item:${activeFile.itemKey}`}
                    onClick={() => void handleToggleReviewed(activeFile)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                      activeFile.reviewState.reviewed
                        ? "border-[#cde0ba] bg-[#edf5e4] text-[#3f6b18]"
                        : "border-[#e3e1da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed]"
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    {activeFile.reviewState.reviewed ? "Reviewed" : "Mark reviewed"}
                  </button>
                </div>
              </div>

              {/* Risk & Intelligence Drawer */}
              {showRiskPanel && (
                <div className="border-b border-[#e3e1da] bg-white px-4 py-3 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-[#111110]">
                      Risk &amp; Context Intelligence
                    </h4>
                    <span className="text-[11px] text-[#5c5b55]">
                      Validation:{" "}
                      <strong className="uppercase">
                        {activeFile.risk.validationState}
                      </strong>
                    </span>
                  </div>
                  {activeFile.risk.relatedTaskKey && (
                    <p className="mt-1 text-[11px] text-[#5c5b55]">
                      Task: <code className="rounded bg-[#f3f2ed] px-1">{activeFile.risk.relatedTaskKey}</code>
                      {activeFile.risk.relatedPlanTitle
                        ? ` — ${activeFile.risk.relatedPlanTitle}`
                        : ""}
                    </p>
                  )}
                  {activeFile.risk.findings.length === 0 ? (
                    <p className="mt-1.5 text-[11px] text-[#5c5b55]">
                      No elevated risk findings detected for this file.
                    </p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {activeFile.risk.findings.map((f, idx) => (
                        <li key={idx} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                              f.source === "confirmed"
                                ? "bg-[#eef3ff] text-[#294c9e]"
                                : "bg-[#f3f2ed] text-[#5c5b55]"
                            }`}
                          >
                            {f.source}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${RISK_META[f.severity].className}`}>
                            {f.severity}
                          </span>
                          <span className="text-[#3d3c37]">{f.message}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(activeFile.risk.directImporters.length > 0 ||
                    activeFile.risk.affectedApiRoutes.length > 0 ||
                    activeFile.risk.affectedTests.length > 0) && (
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#5c5b55]">
                      <span>
                        Importers:{" "}
                        <strong>{activeFile.risk.directImporters.length}</strong>
                      </span>
                      <span>
                        API routes:{" "}
                        <strong>{activeFile.risk.affectedApiRoutes.length}</strong>
                      </span>
                      <span>
                        Tests:{" "}
                        <strong>{activeFile.risk.affectedTests.length}</strong>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Scrollable Diff Body */}
              <div className="min-h-0 flex-1 overflow-auto bg-[#fffdf9]">
                {/* Truncation warning */}
                {activeFile.snapshotTruncated && (
                  <div className="flex items-start gap-2 border-b border-[#ead9b5] bg-[#fcf2dc]/80 px-4 py-2 text-[11px] text-[#8a5d00]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      {activeFile.diff?.truncationReason ||
                        "This file preview was truncated due to size limits. Full diff is not shown inline."}
                    </span>
                  </div>
                )}

                {/* File-level comments */}
                {fileLevelComments.length > 0 && (
                  <div className="space-y-2 border-b border-[#e3e1da] bg-[#faf9f5] px-4 py-3">
                    {fileLevelComments.map((c) => (
                      <CommentThreadCard
                        key={c.id}
                        comment={c}
                        busy={busy}
                        replyParentId={replyParentId}
                        replyBody={replyBody}
                        onStartReply={(id) => {
                          setReplyParentId(id);
                          setReplyBody("");
                        }}
                        onCancelReply={() => setReplyParentId(null)}
                        onReplyBodyChange={setReplyBody}
                        onSubmitReply={(parent) => void handleReplyComment(parent)}
                        onToggleResolve={(target) => void handleResolveComment(target)}
                      />
                    ))}
                  </div>
                )}

                {/* New file-level comment box */}
                {commentTarget?.side === "file" && (
                  <div className="border-b border-[#e3e1da] bg-[#faf9f5] px-4 py-3">
                    <CommentComposer
                      label="Add file-level comment"
                      value={commentBody}
                      busy={busy === "add-comment"}
                      onChange={setCommentBody}
                      onSubmit={() => void handleAddComment()}
                      onCancel={() => {
                        setCommentTarget(null);
                        setCommentBody("");
                      }}
                    />
                  </div>
                )}

                {/* Unavailable / Binary / Sensitive / Unsupported fallbacks */}
                {!activeFile.diffAvailable ? (
                  <div className="p-6">
                    <div className="mx-auto max-w-lg rounded-xl border border-[#e3e1da] bg-[#faf9f5] p-5 text-center">
                      {activeFile.isSensitive ? (
                        <Lock className="mx-auto mb-2 h-6 w-6 text-[#8f2d27]" />
                      ) : activeFile.isBinary ? (
                        <Binary className="mx-auto mb-2 h-6 w-6 text-[#5c5b55]" />
                      ) : (
                        <FileCode2 className="mx-auto mb-2 h-6 w-6 text-[#8b8980]" />
                      )}
                      <h4 className="text-[13px] font-semibold">
                        {activeFile.isSensitive
                          ? "Sensitive file redacted"
                          : activeFile.isBinary
                            ? "Binary file change"
                            : activeFile.isUnsupported
                              ? "Unsupported file format"
                              : "Inline diff unavailable"}
                      </h4>
                      <p className="mt-1 text-[12px] text-[#5c5b55]">
                        {activeFile.unavailableReason}
                      </p>
                      <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg border border-[#e3e1da] bg-white p-3 text-left font-mono text-[11px] text-[#5c5b55]">
                        <div>
                          <span className="block font-sans text-[10px] uppercase text-[#8b8980]">
                            Original size
                          </span>
                          {formatBytes(activeFile.originalSize)}
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] uppercase text-[#8b8980]">
                            Proposed size
                          </span>
                          {formatBytes(activeFile.proposedSize)}
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] uppercase text-[#8b8980]">
                            Original hash
                          </span>
                          {shortHash(activeFile.originalHash)}
                        </div>
                        <div>
                          <span className="block font-sans text-[10px] uppercase text-[#8b8980]">
                            Proposed hash
                          </span>
                          {shortHash(activeFile.proposedHash)}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : !activeFile.diff || !activeFile.diff.hasChanges ? (
                  <div className="px-4 py-10 text-center text-[12px] text-[#8b8980]">
                    No textual differences detected between original and proposed content.
                  </div>
                ) : activeFile.diff.hunks.length === 0 &&
                  activeFile.operation === "rename" ? (
                  <div className="px-4 py-10 text-center text-[12px] text-[#5c5b55]">
                    Rename only (content unchanged):{" "}
                    <code className="rounded bg-[#f3f2ed] px-1">{activeFile.path}</code>{" "}
                    →{" "}
                    <code className="rounded bg-[#f3f2ed] px-1">{activeFile.newPath}</code>
                  </div>
                ) : effectiveMode === "side-by-side" ? (
                  <SideBySideDiffTable
                    file={activeFile}
                    searchQuery={searchQuery}
                    lineCommentsMap={lineCommentsMap}
                    commentTarget={commentTarget}
                    commentBody={commentBody}
                    busy={busy}
                    replyParentId={replyParentId}
                    replyBody={replyBody}
                    onOpenComment={(side, lineNumber) => {
                      setCommentTarget({ side, lineNumber });
                      setCommentBody("");
                    }}
                    onCommentBodyChange={setCommentBody}
                    onSubmitComment={() => void handleAddComment()}
                    onCancelComment={() => setCommentTarget(null)}
                    onStartReply={(id) => {
                      setReplyParentId(id);
                      setReplyBody("");
                    }}
                    onCancelReply={() => setReplyParentId(null)}
                    onReplyBodyChange={setReplyBody}
                    onSubmitReply={(parent) => void handleReplyComment(parent)}
                    onToggleResolve={(target) => void handleResolveComment(target)}
                  />
                ) : (
                  <UnifiedDiffTable
                    file={activeFile}
                    searchQuery={searchQuery}
                    lineCommentsMap={lineCommentsMap}
                    commentTarget={commentTarget}
                    commentBody={commentBody}
                    busy={busy}
                    replyParentId={replyParentId}
                    replyBody={replyBody}
                    onOpenComment={(side, lineNumber) => {
                      setCommentTarget({ side, lineNumber });
                      setCommentBody("");
                    }}
                    onCommentBodyChange={setCommentBody}
                    onSubmitComment={() => void handleAddComment()}
                    onCancelComment={() => setCommentTarget(null)}
                    onStartReply={(id) => {
                      setReplyParentId(id);
                      setReplyBody("");
                    }}
                    onCancelReply={() => setReplyParentId(null)}
                    onReplyBodyChange={setReplyBody}
                    onSubmitReply={(parent) => void handleReplyComment(parent)}
                    onToggleResolve={(target) => void handleResolveComment(target)}
                  />
                )}
              </div>

              {/* Bottom Review Decision Bar */}
              <div className="border-t border-[#e3e1da] bg-white px-3 py-2.5 sm:px-4">
                {pendingDecision ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold">
                        {pendingDecision === "approved"
                          ? "Approve Change Set (does not auto-apply)"
                          : pendingDecision === "changes_requested"
                            ? "Request Changes"
                            : "Reject Change Set"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setPendingDecision(null)}
                        className="text-[11px] text-[#5c5b55] hover:text-[#111110]"
                      >
                        Cancel
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={decisionNote}
                      onChange={(e) => setDecisionNote(e.target.value)}
                      placeholder={
                        pendingDecision === "changes_requested"
                          ? "Explain what needs to change (comments are preserved)…"
                          : "Optional review note…"
                      }
                      className="w-full rounded-lg border border-[#e3e1da] bg-[#faf9f5] px-3 py-1.5 text-[12px] outline-none focus:border-[#111110]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void handleSubmitDecision(pendingDecision)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium text-white transition disabled:opacity-50 ${
                          pendingDecision === "approved"
                            ? "bg-[#3f6b18] hover:bg-[#325613]"
                            : pendingDecision === "rejected"
                              ? "bg-[#8f2d27] hover:bg-[#77231e]"
                              : "bg-[#8a5d00] hover:bg-[#724c00]"
                        }`}
                      >
                        {busy === `decision:${pendingDecision}` && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        Confirm{" "}
                        {pendingDecision === "approved"
                          ? "Approval"
                          : pendingDecision === "changes_requested"
                            ? "Request Changes"
                            : "Rejection"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-[#5c5b55]">
                      {payload.stats.unresolvedComments > 0 && (
                        <span className="mr-3 text-[#8a5d00]">
                          {payload.stats.unresolvedComments} unresolved comment(s)
                        </span>
                      )}
                      {hasBlockingConflicts && (
                        <span className="text-[#8f2d27]">
                          {payload.stats.blockingConflicts} blocking conflict(s) prevent approval
                        </span>
                      )}
                      {!hasBlockingConflicts &&
                        payload.stats.unresolvedComments === 0 && (
                          <span>Reviewing does not automatically apply changes.</span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPendingDecision("changes_requested")}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#ead9b5] bg-[#fcf2dc] px-2.5 py-1.5 text-[12px] font-medium text-[#8a5d00] hover:bg-[#f7e7c2]"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Request changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDecision("rejected")}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#f2c8c5] bg-[#fbeceb] px-2.5 py-1.5 text-[12px] font-medium text-[#8f2d27] hover:bg-[#f5d9d6]"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={hasBlockingConflicts}
                        onClick={() => setPendingDecision("approved")}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#3f6b18] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#325613] disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Approve
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

interface DiffTableProps {
  file: ChangeSetFileDiffDTO;
  searchQuery: string;
  lineCommentsMap: Map<string, ReviewCommentDTO[]>;
  commentTarget: { side: ChangeSetDiffSide; lineNumber: number | null } | null;
  commentBody: string;
  busy: string | null;
  replyParentId: string | null;
  replyBody: string;
  onOpenComment: (side: ChangeSetDiffSide, lineNumber: number) => void;
  onCommentBodyChange: (value: string) => void;
  onSubmitComment: () => void;
  onCancelComment: () => void;
  onStartReply: (id: string) => void;
  onCancelReply: () => void;
  onReplyBodyChange: (value: string) => void;
  onSubmitReply: (parent: ReviewCommentDTO) => void;
  onToggleResolve: (comment: ReviewCommentDTO) => void;
}

function UnifiedDiffTable(props: DiffTableProps) {
  const { file, searchQuery, lineCommentsMap, commentTarget } = props;
  const hunks = file.diff?.hunks ?? [];

  return (
    <div className="min-w-0 overflow-x-auto font-mono text-[12px] leading-5">
      <table className="w-full border-collapse">
        <tbody>
          {hunks.map((hunk, hIdx) => (
            <UnifiedHunkRows
              key={hIdx}
              hunk={hunk}
              language={file.language}
              searchQuery={searchQuery}
              lineCommentsMap={lineCommentsMap}
              commentTarget={commentTarget}
              props={props}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UnifiedHunkRows({
  hunk,
  language,
  searchQuery,
  lineCommentsMap,
  commentTarget,
  props,
}: {
  hunk: NonNullable<ChangeSetFileDiffDTO["diff"]>["hunks"][number];
  language: SupportedLanguage;
  searchQuery: string;
  lineCommentsMap: Map<string, ReviewCommentDTO[]>;
  commentTarget: { side: ChangeSetDiffSide; lineNumber: number | null } | null;
  props: DiffTableProps;
}) {
  return (
    <>
      <tr className="bg-[#f3f2ed]/80 text-[#8b8980]">
        <td colSpan={4} className="select-none px-3 py-1 text-[11px]">
          @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
        </td>
      </tr>
      {hunk.lines.map((line, lIdx) => {
        const rowClass =
          line.type === "add"
            ? "bg-[#edf5e4]/80 text-[#26410f]"
            : line.type === "remove"
              ? "bg-[#fbeceb]/80 text-[#6e1f1b]"
              : "text-[#3d3c37]";
        const sign = line.type === "add" ? "+" : line.type === "remove" ? "-" : " ";
        const side: ChangeSetDiffSide =
          line.type === "remove" ? "original" : "proposed";
        const targetLine =
          side === "original" ? line.oldLineNumber : line.newLineNumber;
        const comments =
          targetLine !== null
            ? lineCommentsMap.get(`${side}:${targetLine}`) ?? []
            : [];
        const isComposing =
          targetLine !== null &&
          commentTarget?.side === side &&
          commentTarget?.lineNumber === targetLine;

        return (
          <DiffLineWithComments
            key={lIdx}
            colSpan={4}
            rowClass={rowClass}
            comments={comments}
            isComposing={isComposing}
            side={side}
            targetLine={targetLine}
            props={props}
          >
            <td className="w-10 select-none border-r border-[#e3e1da]/60 px-2 text-right text-[10px] text-[#8b8980]">
              {line.oldLineNumber ?? ""}
            </td>
            <td className="w-10 select-none border-r border-[#e3e1da]/60 px-2 text-right text-[10px] text-[#8b8980]">
              {line.newLineNumber ?? ""}
            </td>
            <td className="w-6 select-none px-1 text-center font-semibold">
              {targetLine !== null ? (
                <button
                  type="button"
                  onClick={() => props.onOpenComment(side, targetLine)}
                  title={`Comment on ${side} line ${targetLine}`}
                  className="inline-flex h-4 w-4 items-center justify-center rounded opacity-70 hover:bg-[#111110]/10 hover:opacity-100"
                >
                  {sign === " " ? "+" : sign}
                </button>
              ) : (
                sign
              )}
            </td>
            <td className="whitespace-pre pr-4">
              <HighlightedCode
                text={line.content}
                language={language}
                searchQuery={searchQuery}
              />
            </td>
          </DiffLineWithComments>
        );
      })}
    </>
  );
}

function SideBySideDiffTable(props: DiffTableProps) {
  const { file, searchQuery, lineCommentsMap, commentTarget } = props;
  const hunks = file.sideBySideHunks;

  return (
    <div className="min-w-0 overflow-x-auto font-mono text-[12px] leading-5">
      <table className="w-full table-fixed border-collapse">
        <thead>
          <tr className="border-b border-[#e3e1da] bg-[#f3f2ed] text-left font-sans text-[10px] uppercase tracking-wide text-[#5c5b55]">
            <th className="w-10 border-r border-[#e3e1da]/60 px-2 py-1 text-right">
              Old
            </th>
            <th className="w-[calc(50%-2.5rem)] border-r border-[#e3e1da] px-2 py-1">
              Original ({file.path})
            </th>
            <th className="w-10 border-r border-[#e3e1da]/60 px-2 py-1 text-right">
              New
            </th>
            <th className="w-[calc(50%-2.5rem)] px-2 py-1">
              Proposed ({file.newPath ?? file.path})
            </th>
          </tr>
        </thead>
        <tbody>
          {hunks.map((hunk, hIdx) => (
            <SideBySideHunkRows
              key={hIdx}
              hunk={hunk}
              language={file.language}
              searchQuery={searchQuery}
              lineCommentsMap={lineCommentsMap}
              commentTarget={commentTarget}
              props={props}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SideBySideHunkRows({
  hunk,
  language,
  searchQuery,
  lineCommentsMap,
  commentTarget,
  props,
}: {
  hunk: ChangeSetFileDiffDTO["sideBySideHunks"][number];
  language: SupportedLanguage;
  searchQuery: string;
  lineCommentsMap: Map<string, ReviewCommentDTO[]>;
  commentTarget: { side: ChangeSetDiffSide; lineNumber: number | null } | null;
  props: DiffTableProps;
}) {
  return (
    <>
      <tr className="bg-[#f3f2ed]/80 text-[#8b8980]">
        <td colSpan={4} className="select-none px-3 py-1 text-[11px]">
          @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
        </td>
      </tr>
      {hunk.rows.map((row, rIdx) => {
        const leftBg =
          row.kind === "remove" || row.kind === "modify"
            ? "bg-[#fbeceb]/80 text-[#6e1f1b]"
            : "text-[#3d3c37]";
        const rightBg =
          row.kind === "add" || row.kind === "modify"
            ? "bg-[#edf5e4]/80 text-[#26410f]"
            : "text-[#3d3c37]";

        const origComments =
          row.oldLineNumber !== null
            ? lineCommentsMap.get(`original:${row.oldLineNumber}`) ?? []
            : [];
        const propComments =
          row.newLineNumber !== null
            ? lineCommentsMap.get(`proposed:${row.newLineNumber}`) ?? []
            : [];
        const rowComments = [...origComments, ...propComments];

        const isComposingOrig =
          row.oldLineNumber !== null &&
          commentTarget?.side === "original" &&
          commentTarget?.lineNumber === row.oldLineNumber;
        const isComposingProp =
          row.newLineNumber !== null &&
          commentTarget?.side === "proposed" &&
          commentTarget?.lineNumber === row.newLineNumber;

        return (
          <DiffLineWithComments
            key={rIdx}
            colSpan={4}
            rowClass=""
            comments={rowComments}
            isComposing={isComposingOrig || isComposingProp}
            side={isComposingOrig ? "original" : "proposed"}
            targetLine={
              isComposingOrig ? row.oldLineNumber : row.newLineNumber
            }
            props={props}
          >
            <td
              className={`w-10 select-none border-r border-[#e3e1da]/60 px-1.5 text-right text-[10px] text-[#8b8980] ${leftBg}`}
            >
              {row.oldLineNumber !== null ? (
                <button
                  type="button"
                  onClick={() => props.onOpenComment("original", row.oldLineNumber!)}
                  className="w-full text-right hover:text-[#111110] hover:underline"
                  title={`Comment on original line ${row.oldLineNumber}`}
                >
                  {row.oldLineNumber}
                </button>
              ) : (
                ""
              )}
            </td>
            <td
              className={`overflow-x-auto whitespace-pre border-r border-[#e3e1da] px-2 ${leftBg}`}
            >
              {row.oldContent !== null ? (
                <HighlightedCode
                  text={row.oldContent}
                  language={language}
                  searchQuery={searchQuery}
                />
              ) : (
                " "
              )}
            </td>
            <td
              className={`w-10 select-none border-r border-[#e3e1da]/60 px-1.5 text-right text-[10px] text-[#8b8980] ${rightBg}`}
            >
              {row.newLineNumber !== null ? (
                <button
                  type="button"
                  onClick={() => props.onOpenComment("proposed", row.newLineNumber!)}
                  className="w-full text-right hover:text-[#111110] hover:underline"
                  title={`Comment on proposed line ${row.newLineNumber}`}
                >
                  {row.newLineNumber}
                </button>
              ) : (
                ""
              )}
            </td>
            <td className={`overflow-x-auto whitespace-pre px-2 ${rightBg}`}>
              {row.newContent !== null ? (
                <HighlightedCode
                  text={row.newContent}
                  language={language}
                  searchQuery={searchQuery}
                />
              ) : (
                " "
              )}
            </td>
          </DiffLineWithComments>
        );
      })}
    </>
  );
}

function DiffLineWithComments({
  colSpan,
  rowClass,
  comments,
  isComposing,
  side,
  targetLine,
  props,
  children,
}: {
  colSpan: number;
  rowClass: string;
  comments: ReviewCommentDTO[];
  isComposing: boolean;
  side: ChangeSetDiffSide;
  targetLine: number | null;
  props: DiffTableProps;
  children: React.ReactNode;
}) {
  return (
    <>
      <tr className={rowClass}>{children}</tr>
      {(comments.length > 0 || isComposing) && (
        <tr>
          <td colSpan={colSpan} className="border-y border-[#e3e1da] bg-[#faf9f5] px-4 py-2 font-sans">
            <div className="space-y-2">
              {comments.map((c) => (
                <CommentThreadCard
                  key={c.id}
                  comment={c}
                  busy={props.busy}
                  replyParentId={props.replyParentId}
                  replyBody={props.replyBody}
                  onStartReply={props.onStartReply}
                  onCancelReply={props.onCancelReply}
                  onReplyBodyChange={props.onReplyBodyChange}
                  onSubmitReply={props.onSubmitReply}
                  onToggleResolve={props.onToggleResolve}
                />
              ))}
              {isComposing && (
                <CommentComposer
                  label={`Comment on ${side} line ${targetLine}`}
                  value={props.commentBody}
                  busy={props.busy === "add-comment"}
                  onChange={props.onCommentBodyChange}
                  onSubmit={props.onSubmitComment}
                  onCancel={props.onCancelComment}
                />
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function CommentComposer({
  label,
  value,
  busy,
  onChange,
  onSubmit,
  onCancel,
}: {
  label: string;
  value: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-lg border border-[#d7d4cb] bg-white p-2.5">
      <div className="mb-1.5 text-[11px] font-medium text-[#5c5b55]">{label}</div>
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Write a review comment…"
        className="w-full rounded-md border border-[#e3e1da] bg-[#faf9f5] px-2.5 py-1.5 text-[12px] outline-none focus:border-[#111110]"
      />
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5c5b55] hover:bg-[#f3f2ed]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || !value.trim()}
          onClick={onSubmit}
          className="inline-flex items-center gap-1 rounded-md bg-[#111110] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2a2a27] disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
          Comment
        </button>
      </div>
    </div>
  );
}

function CommentThreadCard({
  comment,
  busy,
  replyParentId,
  replyBody,
  onStartReply,
  onCancelReply,
  onReplyBodyChange,
  onSubmitReply,
  onToggleResolve,
}: {
  comment: ReviewCommentDTO;
  busy: string | null;
  replyParentId: string | null;
  replyBody: string;
  onStartReply: (id: string) => void;
  onCancelReply: () => void;
  onReplyBodyChange: (value: string) => void;
  onSubmitReply: (parent: ReviewCommentDTO) => void;
  onToggleResolve: (comment: ReviewCommentDTO) => void;
}) {
  return (
    <div
      className={`rounded-lg border p-2.5 text-[12px] ${
        comment.isResolved
          ? "border-[#e3e1da] bg-[#f3f2ed]/60 opacity-80"
          : "border-[#d7d4cb] bg-white"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-semibold text-[#111110]">
            {comment.authorName || comment.authorEmail || "Reviewer"}
          </span>
          <span className="text-[#8b8980]">{formatTimestamp(comment.createdAt)}</span>
          {comment.lineNumber !== null && (
            <span className="rounded bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55]">
              {comment.diffSide}:{comment.lineNumber}
            </span>
          )}
          {comment.isOutdated && (
            <span
              className="rounded bg-[#fcf2dc] px-1.5 py-0.5 text-[10px] font-medium text-[#8a5d00]"
              title={comment.outdatedReason || "Referenced line changed."}
            >
              Outdated
            </span>
          )}
          {comment.isResolved && (
            <span className="rounded bg-[#edf5e4] px-1.5 py-0.5 text-[10px] font-medium text-[#3f6b18]">
              Resolved
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStartReply(comment.id)}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-[#5c5b55] hover:bg-[#f3f2ed]"
          >
            <Reply className="h-3 w-3" />
            Reply
          </button>
          <button
            type="button"
            disabled={busy === `resolve:${comment.id}`}
            onClick={() => onToggleResolve(comment)}
            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-[#3f6b18] hover:bg-[#edf5e4] disabled:opacity-50"
          >
            {comment.isResolved ? "Reopen" : "Resolve"}
          </button>
        </div>
      </div>
      <p className="mt-1 whitespace-pre-wrap text-[#2b2a26]">{comment.body}</p>
      {comment.isOutdated && comment.outdatedReason && (
        <p className="mt-1 text-[10px] text-[#8a5d00]">{comment.outdatedReason}</p>
      )}

      {comment.replies.length > 0 && (
        <div className="mt-2 space-y-1.5 border-l-2 border-[#e3e1da] pl-3">
          {comment.replies.map((reply) => (
            <div key={reply.id} className="text-[11px]">
              <span className="font-semibold text-[#111110]">
                {reply.authorName || reply.authorEmail || "Reviewer"}
              </span>{" "}
              <span className="text-[#8b8980]">{formatTimestamp(reply.createdAt)}</span>
              <p className="mt-0.5 whitespace-pre-wrap text-[#3d3c37]">{reply.body}</p>
            </div>
          ))}
        </div>
      )}

      {replyParentId === comment.id && (
        <div className="mt-2">
          <CommentComposer
            label="Reply to thread"
            value={replyBody}
            busy={busy === `reply:${comment.id}`}
            onChange={onReplyBodyChange}
            onSubmit={() => onSubmitReply(comment)}
            onCancel={onCancelReply}
          />
        </div>
      )}
    </div>
  );
}

function ReviewHistoryView({
  summary,
  onClose,
}: {
  summary: ChangeSetReviewSummaryPayload | null;
  onClose: () => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto bg-[#faf9f5] p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="flex items-center gap-1.5 text-[14px] font-semibold">
          <History className="h-4 w-4 text-[#5c5b55]" />
          Review History
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1 text-[12px] hover:bg-[#f3f2ed]"
        >
          Close
        </button>
      </div>

      {!summary || summary.reviews.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#dcd9cf] bg-white p-6 text-center text-[12px] text-[#8b8980]">
          No review decisions recorded yet.
        </div>
      ) : (
        <div className="space-y-2">
          {summary.reviews.map((rev) => (
            <div
              key={rev.id}
              className="rounded-xl border border-[#e3e1da] bg-white p-3 text-[12px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      rev.decision === "approved"
                        ? "bg-[#edf5e4] text-[#3f6b18]"
                        : rev.decision === "rejected"
                          ? "bg-[#fbeceb] text-[#8f2d27]"
                          : "bg-[#fcf2dc] text-[#8a5d00]"
                    }`}
                  >
                    {rev.decision.replace("_", " ")}
                  </span>
                  <span className="font-medium">
                    {rev.reviewerName || rev.reviewerEmail || "Reviewer"}
                  </span>
                  <span className="font-mono text-[10px] text-[#8b8980]">
                    v{rev.changeSetVersion}
                  </span>
                  {rev.isStale && (
                    <span className="rounded bg-[#fcf2dc] px-1.5 py-0.5 text-[10px] text-[#8a5d00]">
                      Stale
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-[#8b8980]">
                  {formatTimestamp(rev.createdAt)}
                </span>
              </div>
              {rev.summary && (
                <p className="mt-1.5 whitespace-pre-wrap text-[#3d3c37]">
                  {rev.summary}
                </p>
              )}
              {rev.isStale && rev.staleReason && (
                <p className="mt-1 text-[10px] text-[#8a5d00]">{rev.staleReason}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
