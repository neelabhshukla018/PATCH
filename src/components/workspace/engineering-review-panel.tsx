"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ClipboardCheck,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  READINESS_STATUS_META,
  type EngineeringEvidenceItem,
  type EngineeringReadinessStatus,
  type EngineeringReportDTO,
  type EngineeringReportListItemDTO,
} from "@/lib/agent/review/review-types";

interface EngineeringReviewPanelProps {
  projectId: string;
  refreshToken?: number;
  onOpenFile?: (filePath: string) => void;
}

type SectionTab =
  | "overview"
  | "changes"
  | "review"
  | "verification"
  | "recovery"
  | "evidence"
  | "report";

function toneClasses(tone: "neutral" | "info" | "warn" | "success" | "danger"): string {
  switch (tone) {
    case "success":
      return "bg-[#edf5e4] text-[#3f6b18] border-[#cfe3b9]";
    case "warn":
      return "bg-[#fcf2dc] text-[#8a5d00] border-[#ead9b5]";
    case "danger":
      return "bg-[#fbeceb] text-[#8f2d27] border-[#ecc8c5]";
    case "info":
      return "bg-[#eef3ff] text-[#294c9e] border-[#c7d7fb]";
    default:
      return "bg-[#f3f2ed] text-[#4c4b45] border-[#dfddd6]";
  }
}

function ReadinessBadge({ status }: { status: EngineeringReadinessStatus }) {
  const meta = READINESS_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${toneClasses(meta.tone)}`}
    >
      {meta.label}
    </span>
  );
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function EngineeringReviewPanel({
  projectId,
  refreshToken = 0,
  onOpenFile,
}: EngineeringReviewPanelProps) {
  const [reports, setReports] = useState<EngineeringReportListItemDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<EngineeringReportDTO | null>(null);
  const [activeSection, setActiveSection] = useState<SectionTab>("overview");
  const [evidenceFilter, setEvidenceFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/engineering-review?limit=25`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to load engineering reports.");
      const list: EngineeringReportListItemDTO[] = Array.isArray(json.reports) ? json.reports : [];
      setReports(list);
      setSelectedId((prev) => {
        if (prev && list.some((r) => r.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load engineering reports.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/engineering-review?limit=25`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Failed to load engineering reports.");
        if (cancelled) return;
        const list: EngineeringReportListItemDTO[] = Array.isArray(json.reports)
          ? json.reports
          : [];
        setReports(list);
        setSelectedId((prev) => {
          if (prev && list.some((r) => r.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load engineering reports.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken]);

  useEffect(() => {
    if (!selectedId) {
      return;
    }
    let cancelled = false;
    fetch(`/api/projects/${projectId}/engineering-review/${selectedId}`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || "Failed to load report details.");
        if (!cancelled) setDetail(json.report as EngineeringReportDTO);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load report details.");
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, selectedId]);

  const handleGenerate = async () => {
    setBusy("generate");
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/engineering-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operationType: "project" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to generate report.");
      const created = json.report as EngineeringReportDTO;
      setDetail(created);
      setSelectedId(created.id);
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate report.");
    } finally {
      setBusy(null);
    }
  };

  const handleRefreshStale = async () => {
    if (!detail) return;
    setBusy("refresh");
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/engineering-review/${detail.id}/refresh`,
        { method: "POST" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || "Failed to regenerate report.");
      const refreshed = json.report as EngineeringReportDTO;
      setDetail(refreshed);
      setSelectedId(refreshed.id);
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to regenerate report.");
    } finally {
      setBusy(null);
    }
  };

  const exportUrl = (format: "markdown" | "json") =>
    detail
      ? `/api/projects/${projectId}/engineering-review/${detail.id}/export?format=${format}`
      : "#";

  const filteredEvidence: EngineeringEvidenceItem[] = detail
    ? evidenceFilter === "all"
      ? detail.evidence
      : detail.evidence.filter((e) => e.type === evidenceFilter)
    : [];

  const evidenceTypes = detail
    ? Array.from(new Set(detail.evidence.map((e) => e.type)))
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#faf9f5] text-[#111110]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e6e4dc] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-4 w-4 text-[#4c4b45]" />
          <h2 className="text-[13px] font-semibold">Engineering Review</h2>
          {detail && (
            <span className="text-[11px] font-mono text-[#6e6d66]">
              v{detail.version}
            </span>
          )}
          {detail?.isStale && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              <AlertTriangle className="h-3 w-3" />
              Stale
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {detail?.isStale && (
            <button
              type="button"
              onClick={() => void handleRefreshStale()}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[12px] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
            >
              {busy === "refresh" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Regenerate
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3 py-1 text-[12px] font-medium text-white hover:bg-[#2a2a27] disabled:opacity-50"
          >
            {busy === "generate" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FileText className="h-3.5 w-3.5" />
            )}
            Generate Report
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
          {error}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Sidebar list */}
        <div className="w-full shrink-0 border-b border-[#e6e4dc] bg-[#f6f5f0] md:w-64 md:border-b-0 md:border-r overflow-y-auto">
          <div className="px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-[#6e6d66]">
            Reports ({reports.length})
          </div>
          {loading ? (
            <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-[#6e6d66]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading…
            </div>
          ) : reports.length === 0 ? (
            <div className="px-3 py-4 text-[12px] text-[#6e6d66]">
              No engineering reports yet. Generate one to evaluate this project.
            </div>
          ) : (
            <div className="divide-y divide-[#e6e4dc]">
              {reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedId(r.id)}
                  className={`w-full px-3 py-2.5 text-left transition-colors ${
                    selectedId === r.id ? "bg-white" : "hover:bg-white/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <ReadinessBadge status={r.readinessStatus} />
                    <span className="text-[10px] font-mono text-[#6e6d66]">v{r.version}</span>
                  </div>
                  <div className="mt-1 truncate text-[12px] font-medium text-[#111110]">
                    {r.title}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-[#6e6d66]">
                    <span>{r.evidenceCount} ev.</span>
                    {r.blockerCount > 0 && (
                      <span className="text-red-700">{r.blockerCount} blocker(s)</span>
                    )}
                    {r.isStale && <span className="text-amber-700">stale</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Detail area */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {detailLoading ? (
            <div className="flex flex-1 items-center justify-center gap-2 text-[12px] text-[#6e6d66]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Evaluating report freshness…
            </div>
          ) : !detail ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
              <ShieldCheck className="h-8 w-8 text-[#9a9990]" />
              <p className="text-[13px] font-medium text-[#111110]">
                Select or generate an Engineering Review Report
              </p>
              <p className="max-w-md text-[12px] text-[#6e6d66]">
                Aggregates authoritative evidence across plans, executions, decisions, change sets, reviews, verification runs, and recovery operations.
              </p>
            </div>
          ) : (
            <>
              {/* Section tabs */}
              <div className="flex items-center gap-1 overflow-x-auto border-b border-[#e6e4dc] bg-white px-4 py-1.5">
                {(
                  [
                    ["overview", "Overview"],
                    ["changes", "Changes"],
                    ["review", "Review"],
                    ["verification", "Verification"],
                    ["recovery", "Recovery"],
                    ["evidence", `Evidence (${detail.evidence.length})`],
                    ["report", "Final Report"],
                  ] as Array<[SectionTab, string]>
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveSection(id)}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      activeSection === id
                        ? "bg-[#f3f2ed] text-[#111110]"
                        : "text-[#6e6d66] hover:text-[#111110]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4">
                {detail.isStale && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                    <span>
                      <strong>Stale report:</strong> {detail.staleReason || "Source evidence changed."}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRefreshStale()}
                      className="underline font-medium"
                    >
                      Regenerate new version
                    </button>
                  </div>
                )}

                {activeSection === "overview" && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e6e4dc] bg-white p-4">
                      <div>
                        <div className="text-[11px] uppercase tracking-wide text-[#6e6d66]">
                          Overall Readiness
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <ReadinessBadge status={detail.readinessStatus} />
                          <span className="text-[12px] text-[#4c4b45]">
                            {READINESS_STATUS_META[detail.readinessStatus].description}
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-[11px] text-[#6e6d66]">
                        <div>Generated: {formatTime(detail.generatedAt)}</div>
                        <div>
                          Evidence completeness: {Math.round(detail.summary.evidenceCompletenessRatio * 100)}%
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {detail.readiness.dimensions.map((d) => (
                        <div key={d.dimension} className="rounded-lg border border-[#e6e4dc] bg-white p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-medium capitalize">
                              {d.dimension.replace(/_/g, " ")}
                            </span>
                            <ReadinessBadge status={d.status} />
                          </div>
                          <p className="mt-1 text-[11px] text-[#5c5b55]">{d.summary}</p>
                        </div>
                      ))}
                    </div>

                    {detail.readiness.blockers.length > 0 && (
                      <div className="rounded-lg border border-red-200 bg-red-50/70 p-3">
                        <div className="flex items-center gap-1.5 text-[12px] font-semibold text-red-900">
                          <ShieldAlert className="h-4 w-4" />
                          Blocking Issues ({detail.readiness.blockers.length})
                        </div>
                        <ul className="mt-1.5 space-y-1 text-[12px] text-red-800">
                          {detail.readiness.blockers.map((b, i) => (
                            <li key={`${b.code}-${i}`}>
                              <code className="text-[11px] font-mono">{b.code}</code>: {b.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {activeSection === "changes" && (
                  <div className="space-y-3 rounded-lg border border-[#e6e4dc] bg-white p-4">
                    <div className="flex flex-wrap items-center gap-4 text-[12px]">
                      <span>Created: <strong>{detail.changeSummary.filesCreated.length}</strong></span>
                      <span>Modified: <strong>{detail.changeSummary.filesModified.length}</strong></span>
                      <span>Deleted: <strong>{detail.changeSummary.filesDeleted.length}</strong></span>
                      <span>Renamed: <strong>{detail.changeSummary.filesRenamed.length}</strong></span>
                      <span>Risk: <strong className="uppercase">{detail.changeSummary.riskClassification}</strong></span>
                      {detail.changeSummary.totalAdditions !== null && (
                        <span className="font-mono text-emerald-700">+{detail.changeSummary.totalAdditions}</span>
                      )}
                      {detail.changeSummary.totalDeletions !== null && (
                        <span className="font-mono text-red-700">-{detail.changeSummary.totalDeletions}</span>
                      )}
                    </div>
                    {detail.changeSummary.entries.length === 0 ? (
                      <p className="text-[12px] text-[#6e6d66]">No file changes recorded.</p>
                    ) : (
                      <div className="divide-y divide-[#eceae3] border-t border-[#eceae3]">
                        {detail.changeSummary.entries.map((e, i) => (
                          <div key={`${e.path}-${i}`} className="flex items-center justify-between gap-2 py-2 text-[12px]">
                            <div className="min-w-0 truncate">
                              <span className="mr-2 rounded bg-[#f3f2ed] px-1.5 py-0.5 text-[10px] font-mono uppercase">
                                {e.operation}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenFile?.(e.path)}
                                className="font-mono hover:underline"
                              >
                                {e.path}
                              </button>
                              {e.newPath && <span className="font-mono text-[#6e6d66]"> → {e.newPath}</span>}
                            </div>
                            <span className="shrink-0 text-[10px] text-[#6e6d66]">
                              origin: {e.origin}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeSection === "review" && (
                  <div className="space-y-3 rounded-lg border border-[#e6e4dc] bg-white p-4 text-[12px]">
                    <div className="flex flex-wrap gap-4">
                      <span>Status: <strong className="uppercase">{detail.reviewAudit.status}</strong></span>
                      <span>Approval present: <strong>{detail.reviewAudit.requiredApprovalPresent ? "Yes" : "No"}</strong></span>
                      <span>Unresolved comments: <strong>{detail.reviewAudit.comments.unresolved}</strong></span>
                      <span>Blocking: <strong>{detail.reviewAudit.comments.blockingUnresolved}</strong></span>
                      <span>Outdated: <strong>{detail.reviewAudit.comments.outdated}</strong></span>
                      <span>Skipped decisions: <strong>{detail.reviewAudit.skippedDecisions.length}</strong></span>
                    </div>
                    {detail.reviewAudit.notes.map((n, i) => (
                      <p key={i} className="text-[#5c5b55]">• {n}</p>
                    ))}
                  </div>
                )}

                {activeSection === "verification" && (
                  <div className="space-y-3 rounded-lg border border-[#e6e4dc] bg-white p-4 text-[12px]">
                    <div className="flex flex-wrap gap-4">
                      <span>Outcome: <strong className="uppercase">{detail.verificationAudit.outcome}</strong></span>
                      <span>Executed: <strong>{detail.verificationAudit.executedChecks}/{detail.verificationAudit.selectedChecks}</strong></span>
                      <span>Passed: <strong className="text-emerald-700">{detail.verificationAudit.passedChecks}</strong></span>
                      <span>Failed: <strong className="text-red-700">{detail.verificationAudit.failedChecks}</strong></span>
                      <span>Skipped: <strong>{detail.verificationAudit.skippedChecks}</strong></span>
                      <span>Unavailable: <strong>{detail.verificationAudit.unavailableChecks}</strong></span>
                      <span>Baseline: <strong>{detail.verificationAudit.baselineStatus}</strong></span>
                    </div>
                    {detail.verificationAudit.checks.length > 0 && (
                      <div className="divide-y divide-[#eceae3] border-t border-[#eceae3]">
                        {detail.verificationAudit.checks.map((c) => (
                          <div key={c.evidenceId} className="flex items-center justify-between gap-2 py-2">
                            <div>
                              <span className="font-medium">{c.name}</span>{" "}
                              <span className="text-[10px] text-[#6e6d66]">({c.required ? "required" : "optional"})</span>
                              <div className="font-mono text-[10px] text-[#6e6d66]">{c.command}</div>
                            </div>
                            <span className="rounded bg-[#f3f2ed] px-2 py-0.5 text-[10px] font-mono uppercase">
                              {c.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeSection === "recovery" && (
                  <div className="space-y-3 rounded-lg border border-[#e6e4dc] bg-white p-4 text-[12px]">
                    <div className="flex flex-wrap gap-4">
                      <span>Recovery required: <strong>{detail.recoveryAudit.recoveryRequired ? "Yes" : "No"}</strong></span>
                      <span>Partial: <strong>{detail.recoveryAudit.partialRecovery ? "Yes" : "No"}</strong></span>
                      <span>Conflicts: <strong>{detail.recoveryAudit.conflicts.length}</strong></span>
                      <span>Post-recovery verification: <strong className="uppercase">{detail.recoveryAudit.postRecoveryVerificationStatus}</strong></span>
                    </div>
                    {detail.recoveryAudit.filesRestored.length > 0 && (
                      <div>
                        <div className="font-medium">Restored ({detail.recoveryAudit.filesRestored.length})</div>
                        <div className="font-mono text-[11px] text-[#4c4b45]">
                          {detail.recoveryAudit.filesRestored.join(", ")}
                        </div>
                      </div>
                    )}
                    {detail.recoveryAudit.notes.map((n, i) => (
                      <p key={i} className="text-[#5c5b55]">• {n}</p>
                    ))}
                  </div>
                )}

                {activeSection === "evidence" && (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <select
                        value={evidenceFilter}
                        onChange={(e) => setEvidenceFilter(e.target.value)}
                        className="rounded-md border border-[#dfddd6] bg-white px-2 py-1 text-[12px]"
                      >
                        <option value="all">All types ({detail.evidence.length})</option>
                        {evidenceTypes.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                    <div className="divide-y divide-[#e6e4dc] rounded-lg border border-[#e6e4dc] bg-white">
                      {filteredEvidence.map((ev) => (
                        <div key={ev.id} className="p-3 text-[12px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <code className="text-[10px] font-mono text-[#6e6d66]">{ev.id}</code>
                              <span className="rounded bg-[#f3f2ed] px-1.5 py-0.5 text-[10px] font-medium">
                                {ev.sourceSystem}
                              </span>
                              <span className="font-medium">{ev.type}</span>
                            </div>
                            <span className="text-[10px] text-[#6e6d66]">
                              {ev.status} · {ev.quality} · {formatTime(ev.timestamp)}
                            </span>
                          </div>
                          <p className="mt-1 text-[#4c4b45]">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeSection === "report" && (
                  <div className="space-y-4 rounded-lg border border-[#e6e4dc] bg-white p-4 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ReadinessBadge status={detail.readinessStatus} />
                        <span className="font-mono text-[11px] text-[#6e6d66]">
                          ID: {detail.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <a
                          href={exportUrl("markdown")}
                          className="inline-flex items-center gap-1 rounded-md border border-[#dfddd6] bg-[#faf9f5] px-2.5 py-1 text-[11px] font-medium hover:bg-[#f0eee6]"
                        >
                          <Download className="h-3 w-3" />
                          Markdown
                        </a>
                        <a
                          href={exportUrl("json")}
                          className="inline-flex items-center gap-1 rounded-md border border-[#dfddd6] bg-[#faf9f5] px-2.5 py-1 text-[11px] font-medium hover:bg-[#f0eee6]"
                        >
                          <Download className="h-3 w-3" />
                          JSON
                        </a>
                      </div>
                    </div>
                    <p className="text-[#4c4b45]">{detail.summaryText}</p>
                    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 border-t border-[#eceae3] pt-3">
                      <div>
                        <dt className="text-[10px] uppercase text-[#6e6d66]">What was requested</dt>
                        <dd className="mt-0.5">{detail.summary.whatWasRequested}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase text-[#6e6d66]">What was planned</dt>
                        <dd className="mt-0.5">{detail.summary.whatWasPlanned}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase text-[#6e6d66]">Decisions</dt>
                        <dd className="mt-0.5">{detail.summary.userDecisionsSummary}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] uppercase text-[#6e6d66]">Regressions detected</dt>
                        <dd className="mt-0.5">{detail.summary.regressionsDetected ? "Yes" : "No"}</dd>
                      </div>
                    </dl>
                    {detail.limitations.length > 0 && (
                      <div className="border-t border-[#eceae3] pt-3">
                        <div className="text-[11px] font-semibold">Limitations</div>
                        <ul className="mt-1 list-disc pl-4 text-[#5c5b55]">
                          {detail.limitations.map((l, i) => (
                            <li key={i}>{l}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
