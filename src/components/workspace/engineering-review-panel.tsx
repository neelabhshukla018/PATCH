"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ClipboardCheck,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { RecordPicker } from "@/components/workspace/record-picker";
import {
  StatusPill,
  mapToneToPillTone,
} from "@/components/workspace/status-pill";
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
    <StatusPill
      label={meta.label}
      tone={mapToneToPillTone(meta.tone)}
    />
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
          <h2 className="font-serif text-[22px] font-normal leading-none tracking-[-0.015em] text-[#111110]">
            Engineering Review
          </h2>
          {detail && (
            <span className="rounded-full border border-[#e3e1da] bg-[#faf9f6] px-2 py-0.5 font-mono text-[10.5px] text-[#5c5b55]">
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

      <div className="flex min-h-0 flex-1 flex-col">
        {/* Compact horizontal report selector bar — no left sidebar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[#e6e4dc] bg-[#f6f5f0] px-4 py-2.5">
          <span className="shrink-0 font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-[#6e6d66]">
            Reports ({reports.length})
          </span>
          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-[#6e6d66]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading…
            </span>
          ) : reports.length === 0 ? (
            <span className="text-[12px] text-[#6e6d66]">
              No engineering reports yet
            </span>
          ) : (
            <RecordPicker
              ariaLabel="Select engineering review report"
              selectedId={selectedId}
              onSelect={setSelectedId}
              items={reports.map((r) => ({
                id: r.id,
                label: `v${r.version} · ${r.title}`,
                sublabel: `${r.evidenceCount} evidence${r.blockerCount > 0 ? ` · ${r.blockerCount} blocker${r.blockerCount === 1 ? "" : "s"}` : ""}${r.isStale ? " · stale" : ""}`,
                statusLabel: READINESS_STATUS_META[r.readinessStatus].label,
                statusTone: mapToneToPillTone(
                  READINESS_STATUS_META[r.readinessStatus].tone
                ),
              }))}
            />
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
              <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e6e4dc] bg-white px-4 py-2">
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
                    <div className="rounded-xl border border-[#e6e4dc] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#6e6d66]">
                          Overall Readiness
                        </span>
                        <ReadinessBadge status={detail.readinessStatus} />
                      </div>
                      <p className="mt-2.5 text-[13px] leading-relaxed text-[#2f2e2a]">
                        {READINESS_STATUS_META[detail.readinessStatus].description}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#f0eee8] pt-2.5 font-mono text-[11px] text-[#6e6d66]">
                        <span>Generated {formatTime(detail.generatedAt)}</span>
                        <span>
                          Evidence completeness: {Math.round(detail.summary.evidenceCompletenessRatio * 100)}%
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3">
                      {detail.readiness.dimensions.map((d) => (
                        <div key={d.dimension} className="rounded-xl border border-[#e6e4dc] bg-white p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-semibold capitalize text-[#111110]">
                              {d.dimension.replace(/_/g, " ")}
                            </span>
                            <ReadinessBadge status={d.status} />
                          </div>
                          <p className="mt-1 text-[11px] text-[#5c5b55]">{d.summary}</p>
                        </div>
                      ))}
                    </div>

                    {detail.readiness.blockers.length > 0 && (
                      <div className="rounded-xl border border-[#e6e4dc] border-l-[3px] border-l-[#8f2d27]/75 bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-serif text-[17px] font-normal text-[#111110]">
                            Blocking Issues
                          </span>
                          <StatusPill
                            label={`${detail.readiness.blockers.length} blocked`}
                            tone="blocked"
                          />
                        </div>
                        <ul className="mt-2.5 space-y-2 border-t border-[#f0eee8] pt-2.5 text-[12.5px] leading-relaxed text-[#3b3a36]">
                          {detail.readiness.blockers.map((b, i) => (
                            <li
                              key={`${b.code}-${i}`}
                              className="flex items-start gap-2.5"
                            >
                              <span
                                aria-hidden="true"
                                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-[2px] bg-[#8f2d27]"
                              />
                              <span className="min-w-0">
                                <span className="mr-1.5 rounded bg-[#f5f4ef] px-1.5 py-0.5 font-mono text-[10.5px] text-[#4a4942]">
                                  {b.code}
                                </span>
                                {b.message}
                              </span>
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
                      <RecordPicker
                        ariaLabel="Filter evidence by type"
                        selectedId={evidenceFilter}
                        onSelect={setEvidenceFilter}
                        items={[
                          {
                            id: "all",
                            label: "All evidence types",
                            statusLabel: `${detail.evidence.length}`,
                            statusTone: "neutral",
                          },
                          ...evidenceTypes.map((t) => ({
                            id: t,
                            label: t.replace(/_/g, " "),
                            statusLabel: `${detail.evidence.filter((e) => e.type === t).length}`,
                            statusTone: "info" as const,
                          })),
                        ]}
                      />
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
