"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  RECOVERY_CONFLICT_LABELS,
  RECOVERY_RISK_META,
  RECOVERY_STATUS_META,
  type RecoveryConflictDTO,
  type RecoveryItemDTO,
  type RecoveryRunDetailDTO,
  type RecoveryRunSummaryDTO,
} from "@/lib/agent/recovery/recovery-types";

interface RecoveryPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
  refreshToken?: number;
  onOpenFile?: (filePath: string) => void;
  onRecovered?: () => void;
}

type SectionTab = "overview" | "plan" | "conflicts" | "execution" | "report";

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

function shortFp(fp: string | null | undefined): string {
  if (!fp) return "absent";
  if (fp.startsWith("sha256:")) return fp.slice(0, 15) + "…";
  return fp.slice(0, 12);
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function RecoveryPanel({
  projectId,
  projectSource,
  refreshToken = 0,
  onOpenFile,
  onRecovered,
}: RecoveryPanelProps) {
  const [runs, setRuns] = useState<RecoveryRunSummaryDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RecoveryRunDetailDTO | null>(null);
  const [activeSection, setActiveSection] = useState<SectionTab>("overview");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ackHighRisk, setAckHighRisk] = useState(false);

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/recovery`, {
        cache: "no-store",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load recoveries.");
      const list = (data.recoveries ?? []) as RecoveryRunSummaryDTO[];
      setRuns(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load recoveries.");
    } finally {
      setLoading(false);
    }
  }, [projectId, selectedId]);

  const loadDetail = useCallback(
    async (recoveryId: string) => {
      setDetailLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/recovery/${recoveryId}`, {
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to load recovery details.");
        setDetail(data.recovery as RecoveryRunDetailDTO);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load recovery details.");
      } finally {
        setDetailLoading(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/projects/${projectId}/recovery`, { cache: "no-store" })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) throw new Error(data.error ?? "Failed to load recoveries.");
        const list = (data.recoveries ?? []) as RecoveryRunSummaryDTO[];
        setRuns(list);
        setSelectedId((prev) => (prev ? prev : list[0]?.id ?? null));
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load recoveries.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/recovery/${selectedId}`, {
      cache: "no-store",
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok) throw new Error(data.error ?? "Failed to load recovery details.");
        setDetail(data.recovery as RecoveryRunDetailDTO);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load recovery details.");
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, selectedId, refreshToken]);

  async function runAction(
    actionKey: string,
    url: string,
    body: Record<string, unknown>,
    successMsg: string
  ) {
    setBusy(actionKey);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Action failed.");
      const updated = data.recovery as RecoveryRunDetailDTO;
      setDetail(updated);
      setNotice(successMsg);
      void loadRuns();
      if (
        updated.status === "recovered" ||
        updated.status === "partially_recovered"
      ) {
        onRecovered?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  }

  const allConflicts: RecoveryConflictDTO[] = detail?.items
    ? detail.items.flatMap((i) => i.conflicts)
    : [];

  return (
    <div className="flex h-full flex-col bg-[#f8f7f4] text-[#111110]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e3dc] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <RotateCcw className="h-4 w-4 text-[#111110]" />
          <h2 className="text-sm font-semibold">Safe Recovery &amp; Rollback</h2>
          <span className="rounded border border-[#dfddd6] bg-[#f3f2ed] px-1.5 py-0.5 text-[10px] font-medium text-[#5c5b55]">
            {projectSource}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadRuns();
            if (selectedId) void loadDetail(selectedId);
          }}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#dfddd6] bg-white px-2.5 py-1 text-xs font-medium text-[#3b3a35] hover:bg-[#f3f2ed]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading || detailLoading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Adapter notices */}
      {projectSource === "GITHUB" && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          GitHub projects are strictly read-only. Remote rollback and commits are unsupported.
        </div>
      )}
      {projectSource === "LOCAL" && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          Local projects require the browser filesystem bridge to inspect fingerprints and restore files. Server-side recovery will never overwrite local files directly.
        </div>
      )}

      {error && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[260px_1fr]">
        {/* Runs list */}
        <aside className="overflow-y-auto border-b border-[#e5e3dc] bg-white lg:border-b-0 lg:border-r">
          <div className="border-b border-[#eceae4] px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-[#6b6a63]">
            Recovery Runs ({runs.length})
          </div>
          {loading && runs.length === 0 ? (
            <div className="flex items-center justify-center gap-2 p-6 text-xs text-[#6b6a63]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading recovery history…
            </div>
          ) : runs.length === 0 ? (
            <div className="p-4 text-xs text-[#6b6a63]">
              No recovery plans yet. Recovery plans are created from Change Sets, failed executions, or failed verification runs.
            </div>
          ) : (
            <div className="divide-y divide-[#efede7]">
              {runs.map((run) => {
                const statusMeta = RECOVERY_STATUS_META[run.status];
                const isSelected = run.id === selectedId;
                return (
                  <button
                    key={run.id}
                    type="button"
                    onClick={() => setSelectedId(run.id)}
                    className={`w-full px-3 py-2.5 text-left transition-colors ${
                      isSelected ? "bg-[#f3f2ed]" : "hover:bg-[#faf9f6]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[#111110]">
                        {run.title}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${toneClasses(statusMeta.tone)}`}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="text-[10px] text-[#6b6a63]">
                        {run.counts.recovered}/{run.counts.total} recovered
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Detail view */}
        <main className="min-h-0 overflow-y-auto p-4">
          {!detail ? (
            <div className="flex h-full items-center justify-center text-xs text-[#6b6a63]">
              {detailLoading ? "Loading recovery plan…" : "Select a recovery run to inspect its plan, conflicts, and report."}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sub-navigation */}
              <div className="flex flex-wrap gap-1 border-b border-[#e5e3dc] pb-2">
                {(
                  [
                    ["overview", "Overview"],
                    ["plan", `Plan (${detail.items.length})`],
                    ["conflicts", `Conflicts (${allConflicts.length})`],
                    ["execution", "Execution"],
                    ["report", "Report"],
                  ] as Array<[SectionTab, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveSection(key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      activeSection === key
                        ? "bg-[#111110] text-white"
                        : "text-[#5c5b55] hover:bg-white hover:text-[#111110]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Section 1: Overview */}
              {activeSection === "overview" && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-[#e5e3dc] bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold">{detail.title}</h3>
                        <p className="mt-0.5 text-xs text-[#5c5b55]">{detail.summaryText}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium ${toneClasses(RECOVERY_STATUS_META[detail.status].tone)}`}
                        >
                          {RECOVERY_STATUS_META[detail.status].label}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 text-[11px] font-medium ${toneClasses(RECOVERY_RISK_META[detail.riskLevel].tone)}`}
                        >
                          {RECOVERY_RISK_META[detail.riskLevel].label}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <Stat label="Affected Files" value={detail.counts.total} />
                      <Stat label="Recoverable" value={detail.counts.recoverable} />
                      <Stat label="Conflicted" value={detail.counts.conflicted} />
                      <Stat label="Recovered" value={detail.counts.recovered} />
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[#efede7] pt-3 text-xs text-[#5c5b55] sm:grid-cols-2">
                      <div>Target: <span className="font-mono text-[#111110]">{detail.targetType}</span></div>
                      <div>Reason: <span className="font-mono text-[#111110]">{detail.reason}</span></div>
                      <div>Approval: <span className="font-mono text-[#111110]">{detail.approvalLevel}</span></div>
                      <div>Atomic: <span className="text-[#111110]">{detail.isGlobalAtomic ? "Yes" : "No (sequential per-file)"}</span></div>
                    </div>
                  </div>

                  {/* Risk notes */}
                  {detail.risks.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                      <div className="mb-1 flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Risks &amp; Safety Notes
                      </div>
                      <ul className="list-disc space-y-1 pl-5">
                        {detail.risks.map((risk, idx) => (
                          <li key={idx}>{risk}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {(detail.status === "awaiting_approval" || detail.status === "conflict") &&
                      projectSource === "CREATED" && (
                        <>
                          {detail.riskLevel === "high" && (
                            <label className="flex items-center gap-1.5 text-xs text-[#3b3a35]">
                              <input
                                type="checkbox"
                                checked={ackHighRisk}
                                onChange={(e) => setAckHighRisk(e.target.checked)}
                              />
                              Acknowledge high-risk recovery
                            </label>
                          )}
                          <button
                            type="button"
                            disabled={
                              busy !== null ||
                              (detail.riskLevel === "high" && !ackHighRisk)
                            }
                            onClick={() =>
                              void runAction(
                                "approve",
                                `/api/projects/${projectId}/recovery/${detail.id}/approve`,
                                {
                                  approved: true,
                                  acknowledgeHighRisk: ackHighRisk,
                                },
                                "Recovery plan approved."
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#111110] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Approve Plan
                          </button>
                        </>
                      )}

                    {(detail.status === "approved" ||
                      detail.status === "partially_recovered" ||
                      detail.status === "failed") &&
                      projectSource === "CREATED" && (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() =>
                            void runAction(
                              "execute",
                              `/api/projects/${projectId}/recovery/${detail.id}/execute`,
                              { skipConflicted: true },
                              "Recovery execution finished."
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#111110] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Execute Safe Recovery
                        </button>
                      )}

                    {(detail.status === "recovered" ||
                      detail.status === "partially_recovered") && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(
                            "verify",
                            `/api/projects/${projectId}/recovery/${detail.id}/verify`,
                            { autoStart: true },
                            "Post-recovery verification completed."
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#dfddd6] bg-white px-3 py-1.5 text-xs font-medium text-[#111110] hover:bg-[#f3f2ed] disabled:opacity-50"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verify Recovery
                      </button>
                    )}

                    {detail.status !== "recovered" && detail.status !== "cancelled" && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(
                            "cancel",
                            `/api/projects/${projectId}/recovery/${detail.id}/cancel`,
                            { reason: "Cancelled by user from Recovery panel." },
                            "Recovery cancelled."
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#dfddd6] bg-white px-3 py-1.5 text-xs font-medium text-[#5c5b55] hover:bg-[#f3f2ed] disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Section 2: Recovery Plan */}
              {activeSection === "plan" && (
                <div className="overflow-hidden rounded-lg border border-[#e5e3dc] bg-white">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#e5e3dc] bg-[#faf9f6] text-[11px] font-medium text-[#5c5b55]">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Operation</th>
                          <th className="px-3 py-2">Path</th>
                          <th className="px-3 py-2">Current / Expected</th>
                          <th className="px-3 py-2">Snapshot</th>
                          <th className="px-3 py-2">Risk</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#efede7]">
                        {detail.items.map((item: RecoveryItemDTO) => (
                          <tr key={item.id} className="hover:bg-[#faf9f6]">
                            <td className="px-3 py-2 font-mono text-[#6b6a63]">
                              {item.recoveryOrder + 1}
                            </td>
                            <td className="px-3 py-2 font-mono">{item.operation}</td>
                            <td className="px-3 py-2">
                              <button
                                type="button"
                                onClick={() => onOpenFile?.(item.path)}
                                className="font-mono text-[#111110] hover:underline"
                              >
                                {item.path}
                              </button>
                              {item.newPath && (
                                <span className="ml-1 text-[#6b6a63]">← {item.newPath}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-[#5c5b55]">
                              <div>cur: {shortFp(item.currentFingerprint)}</div>
                              <div>exp: {shortFp(item.expectedCurrentFp)}</div>
                            </td>
                            <td className="px-3 py-2">
                              {item.snapshotAvailable ? "Available" : "Missing"}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${toneClasses(RECOVERY_RISK_META[item.riskLevel].tone)}`}
                              >
                                {RECOVERY_RISK_META[item.riskLevel].label}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px]">{item.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Section 3: Conflict Review */}
              {activeSection === "conflicts" && (
                <div className="space-y-3">
                  {allConflicts.length === 0 ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
                      No conflicts detected across planned recovery items.
                    </div>
                  ) : (
                    allConflicts.map((conflict) => (
                      <div
                        key={conflict.id}
                        className="rounded-lg border border-amber-200 bg-white p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-medium text-[#111110]">
                            <ShieldAlert className="h-4 w-4 text-amber-700" />
                            <span>{RECOVERY_CONFLICT_LABELS[conflict.code] ?? conflict.code}</span>
                          </div>
                          <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">
                            {conflict.code}
                          </span>
                        </div>
                        <p className="mt-2 text-[#3b3a35]">{conflict.message}</p>
                        <div className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] text-[#5c5b55] sm:grid-cols-2">
                          <div>file: {conflict.path}</div>
                          <div>expected: {shortFp(conflict.expectedFingerprint)}</div>
                          <div>current: {shortFp(conflict.currentFingerprint)}</div>
                        </div>
                        <p className="mt-2 text-[11px] text-[#5c5b55]">
                          Safe next action: {conflict.safeNextAction}
                        </p>
                        {projectSource === "CREATED" && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(
                                  `skip-${conflict.id}`,
                                  `/api/projects/${projectId}/recovery/${detail.id}/resolve`,
                                  {
                                    itemKey: conflict.itemKey,
                                    action: "keep_current",
                                    note: "User kept newer file changes.",
                                  },
                                  `Kept current changes for ${conflict.path}.`
                                )
                              }
                              className="rounded border border-[#dfddd6] bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-[#f3f2ed]"
                            >
                              Keep Current File
                            </button>
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() =>
                                void runAction(
                                  `skip2-${conflict.id}`,
                                  `/api/projects/${projectId}/recovery/${detail.id}/resolve`,
                                  {
                                    itemKey: conflict.itemKey,
                                    action: "skip",
                                    note: "User skipped conflicted item.",
                                  },
                                  `Skipped ${conflict.path}.`
                                )
                              }
                              className="rounded border border-[#dfddd6] bg-white px-2.5 py-1 text-[11px] font-medium hover:bg-[#f3f2ed]"
                            >
                              Skip Item
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Section 4: Recovery Execution */}
              {activeSection === "execution" && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[#5c5b55]">
                      Started: {formatTime(detail.startedAt)} · Completed: {formatTime(detail.completedAt)}
                    </div>
                    {projectSource === "CREATED" && (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          void runAction(
                            "reconcile",
                            `/api/projects/${projectId}/recovery/${detail.id}/reconcile`,
                            {},
                            "Reconciled recovery state against live files."
                          )
                        }
                        className="rounded-md border border-[#dfddd6] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#f3f2ed]"
                      >
                        Reconcile State
                      </button>
                    )}
                  </div>
                  <div className="divide-y divide-[#efede7] rounded-lg border border-[#e5e3dc] bg-white">
                    {detail.events.map((ev) => (
                      <div key={ev.id} className="flex items-start justify-between gap-3 px-3 py-2 text-xs">
                        <div>
                          <span className="font-mono font-medium text-[#111110]">{ev.type}</span>
                          {ev.itemKey && (
                            <span className="ml-2 font-mono text-[11px] text-[#6b6a63]">
                              [{ev.itemKey}]
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[11px] text-[#6b6a63]">
                          {formatTime(ev.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Section 5: Final Report */}
              {activeSection === "report" && (
                <div className="space-y-3">
                  {!detail.report ? (
                    <div className="rounded-lg border border-[#e5e3dc] bg-white p-4 text-xs text-[#5c5b55]">
                      No final recovery report generated yet. Execute recovery to produce a report.
                    </div>
                  ) : (
                    <div className="space-y-3 rounded-lg border border-[#e5e3dc] bg-white p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">Final Recovery Report</h3>
                        <span className="rounded border border-[#dfddd6] bg-[#f3f2ed] px-2 py-0.5 font-mono text-[10px]">
                          {detail.report.outcome}
                        </span>
                      </div>
                      <p className="text-[#3b3a35]">{detail.report.summary}</p>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <Stat label="Recovered" value={detail.report.recoveredFiles.length} />
                        <Stat label="Unrecovered" value={detail.report.unrecoveredFiles.length} />
                        <Stat label="Failures" value={detail.report.failures.length} />
                      </div>
                      {detail.report.remainingRisks.length > 0 && (
                        <div className="border-t border-[#efede7] pt-3">
                          <div className="mb-1 font-medium">Remaining Risks</div>
                          <ul className="list-disc space-y-1 pl-5 text-[#5c5b55]">
                            {detail.report.remainingRisks.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {detail.verificationOutcome && (
                        <div className="border-t border-[#efede7] pt-3">
                          <div className="mb-1 font-medium">Post-Recovery Verification</div>
                          <p className="text-[#5c5b55]">{detail.verificationOutcome.summary}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-[#eceae4] bg-[#faf9f6] px-3 py-2">
      <div className="text-[10px] uppercase tracking-wide text-[#6b6a63]">{label}</div>
      <div className="mt-0.5 text-base font-semibold text-[#111110]">{value}</div>
    </div>
  );
}
