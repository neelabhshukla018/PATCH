"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import {
  FAILURE_CLASSIFICATION_META,
  VERIFICATION_CHECK_STATUS_META,
  VERIFICATION_STATUS_META,
  type VerificationCheckResultDTO,
  type VerificationReportFailureEntry,
  type VerificationRunDetailDTO,
  type VerificationRunListItemDTO,
} from "@/lib/agent/verification/verification-types";

interface VerificationPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
  refreshToken?: number;
  onOpenFile?: (filePath: string) => void;
}

type SectionTab = "overview" | "plan" | "live" | "failures" | "report";

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function isActiveStatus(status: string | undefined): boolean {
  return (
    status === "pending" ||
    status === "planning" ||
    status === "ready" ||
    status === "running"
  );
}

export function VerificationPanel({
  projectId,
  projectSource,
  refreshToken = 0,
  onOpenFile,
}: VerificationPanelProps) {
  const [runs, setRuns] = useState<VerificationRunListItemDTO[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VerificationRunDetailDTO | null>(null);
  const [activeSection, setActiveSection] = useState<SectionTab>("overview");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [expandedCheckKey, setExpandedCheckKey] = useState<string | null>(null);

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/verification`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || `Failed to load verification runs (HTTP ${res.status}).`
        );
      }
      const list = Array.isArray(data?.runs)
        ? (data.runs as VerificationRunListItemDTO[])
        : [];
      setRuns(list);
      setSelectedRunId((prev) =>
        prev && list.some((r) => r.id === prev) ? prev : (list[0]?.id ?? null)
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load verification runs."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const loadDetail = useCallback(
    async (runId: string) => {
      setDetailLoading(true);
      try {
        const res = await fetch(
          `/api/projects/${projectId}/verification/${runId}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(
            data?.error || `Failed to load verification run (HTTP ${res.status}).`
          );
        }
        setDetail(data.run as VerificationRunDetailDTO);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load verification run details."
        );
      } finally {
        setDetailLoading(false);
      }
    },
    [projectId]
  );

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/verification`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(
            data?.error || `Failed to load verification runs (HTTP ${res.status}).`
          );
        }
        const list = Array.isArray(data?.runs)
          ? (data.runs as VerificationRunListItemDTO[])
          : [];
        setRuns(list);
        setSelectedRunId((prev) =>
          prev && list.some((r) => r.id === prev) ? prev : (list[0]?.id ?? null)
        );
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load verification runs."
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
    const run = async () => {
      if (!selectedRunId) {
        setDetail(null);
        return;
      }
      setDetailLoading(true);
      try {
        const res = await fetch(
          `/api/projects/${projectId}/verification/${selectedRunId}`,
          { cache: "no-store" }
        );
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          throw new Error(
            data?.error || `Failed to load verification run (HTTP ${res.status}).`
          );
        }
        setDetail(data.run as VerificationRunDetailDTO);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load verification run details."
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
  }, [selectedRunId, projectId]);

  // Live SSE subscription while a run is actively running
  useEffect(() => {
    if (!detail || detail.status !== "running") return;
    const url = `/api/projects/${projectId}/verification/${detail.id}/events`;
    let closed = false;
    const es = new EventSource(url);

    const refresh = () => {
      if (!closed) void loadDetail(detail.id);
    };

    es.addEventListener("check.started", refresh);
    es.addEventListener("check.completed", refresh);
    es.addEventListener("run.updated", refresh);
    es.addEventListener("run.completed", () => {
      refresh();
      void loadRuns();
      es.close();
    });
    es.addEventListener("run.cancelled", () => {
      refresh();
      void loadRuns();
      es.close();
    });

    const fallbackPoll = setInterval(refresh, 2500);

    return () => {
      closed = true;
      es.close();
      clearInterval(fallbackPoll);
    };
  }, [detail, projectId, loadDetail, loadRuns]);

  const handleCreateAndStart = async (autoStart: boolean) => {
    setBusy(autoStart ? "start" : "create");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/verification`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoStart }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || `Failed to create verification plan (HTTP ${res.status}).`
        );
      }
      const created = data.run as VerificationRunDetailDTO;
      setSelectedRunId(created.id);
      setDetail(created);
      setActiveSection(autoStart && created.status === "running" ? "live" : "plan");
      setNotice(
        autoStart && created.status === "running"
          ? "Verification run started."
          : created.status === "blocked"
            ? created.errorMessage || "Verification plan created (execution unavailable)."
            : "Verification plan ready."
      );
      await loadRuns();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to create verification run."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleStartSelected = async () => {
    if (!detail) return;
    setBusy("start_existing");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/verification/${detail.id}/start`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || `Failed to start verification (HTTP ${res.status}).`
        );
      }
      setDetail(data.run as VerificationRunDetailDTO);
      setActiveSection("live");
      setNotice("Verification started.");
      await loadRuns();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to start verification."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleCancelSelected = async () => {
    if (!detail) return;
    setBusy("cancel");
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/verification/${detail.id}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Cancelled by user from workspace." }),
        }
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.error || `Failed to cancel verification (HTTP ${res.status}).`
        );
      }
      setDetail(data.run as VerificationRunDetailDTO);
      setNotice("Verification cancelled.");
      await loadRuns();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to cancel verification."
      );
    } finally {
      setBusy(null);
    }
  };

  const failedChecks: VerificationCheckResultDTO[] = detail
    ? detail.checks.filter(
        (c) => c.status === "failed" || c.status === "timed_out"
      )
    : [];
  const runningCheck: VerificationCheckResultDTO | undefined = detail?.checks.find(
    (c) => c.status === "running"
  );

  const renderFailureGroup = (
    title: string,
    items: VerificationReportFailureEntry[],
    tone: string
  ) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className={`text-[12px] font-semibold ${tone}`}>
          {title} ({items.length})
        </h4>
        <div className="space-y-1.5">
          {items.map((item) => (
            <div
              key={`${item.checkKey}-${item.classification}`}
              className="rounded-lg border border-[#e8e5dd] bg-[#faf9f6] px-3 py-2 text-[12px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[#111110]">
                  {item.checkName}
                </span>
                <span className="font-mono text-[11px] text-[#6d6c66]">
                  {item.command}
                </span>
              </div>
              <p className="mt-1 text-[#5c5b55]">{item.summary}</p>
              {item.relatedChangedFiles.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {item.relatedChangedFiles.map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => onOpenFile?.(f)}
                      className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#294c9e] border border-[#e2e8f0] hover:bg-[#eef3ff]"
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0eee8] px-4 py-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#111110]" />
          <h2 className="text-[13px] font-semibold text-[#111110]">
            Project Verification
          </h2>
          {detail && (
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${VERIFICATION_STATUS_META[detail.status].className}`}
            >
              {VERIFICATION_STATUS_META[detail.status].label}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadRuns()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e6e3da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5c5b55] hover:bg-[#faf9f6] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleCreateAndStart(false)}
            disabled={busy !== null}
            className="inline-flex items-center gap-1 rounded-lg border border-[#e6e3da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111110] hover:bg-[#faf9f6] disabled:opacity-50"
          >
            {busy === "create" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <ShieldCheck className="h-3 w-3" />
            )}
            Plan Verification
          </button>
          <button
            type="button"
            onClick={() => void handleCreateAndStart(true)}
            disabled={busy !== null || projectSource !== "CREATED"}
            title={
              projectSource !== "CREATED"
                ? `Server-side execution is unavailable for ${projectSource} projects.`
                : "Create verification plan and run checks"
            }
            className="inline-flex items-center gap-1 rounded-lg bg-[#111110] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2a2a28] disabled:opacity-50"
          >
            {busy === "start" ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Play className="h-3 w-3" />
            )}
            Run Verification
          </button>
        </div>
      </div>

      {/* Adapter boundary notice */}
      {projectSource !== "CREATED" && (
        <div className="flex items-start gap-2 border-b border-[#f0eee8] bg-[#fcf2dc]/50 px-4 py-2 text-[11px] text-[#7a5200]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {projectSource === "LOCAL"
              ? "LOCAL project: Verification plans can be generated, but server-side execution cannot directly access local files. Checks require the browser/local execution bridge."
              : "GITHUB project: Read-only mode. Remote files are never modified and GitHub-hosted CI checks are not executed here."}
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 border-b border-[#f2d6d4] bg-[#fbeceb] px-4 py-2 text-[12px] text-[#8f2d27]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{error}</span>
        </div>
      )}

      {notice && !error && (
        <div className="flex items-center justify-between gap-2 border-b border-[#dce8cf] bg-[#edf5e4] px-4 py-1.5 text-[12px] text-[#3f6b18]">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Body */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Run list sidebar */}
        <aside className="w-full shrink-0 border-b border-[#f0eee8] bg-[#faf9f6]/60 md:w-56 md:border-b-0 md:border-r">
          <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#8b8980]">
            Runs ({runs.length})
          </div>
          {loading && runs.length === 0 ? (
            <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-[#8b8980]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading…
            </div>
          ) : runs.length === 0 ? (
            <div className="px-3 py-4 text-[12px] text-[#8b8980]">
              No verification runs yet.
            </div>
          ) : (
            <ul className="patch-scroll max-h-48 overflow-y-auto md:max-h-full">
              {runs.map((run) => {
                const selected = run.id === selectedRunId;
                const meta = VERIFICATION_STATUS_META[run.status];
                return (
                  <li key={run.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedRunId(run.id)}
                      className={`w-full border-b border-[#f0eee8] px-3 py-2.5 text-left transition-colors ${
                        selected ? "bg-white" : "hover:bg-white/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-[12px] font-medium text-[#111110]">
                          {run.title}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${meta.className}`}
                        >
                          {meta.label}
                        </span>
                        <span className="text-[10px] text-[#8b8980]">
                          {run.summary.passed}/{run.summary.total} passed
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Main detail view */}
        <div className="flex min-h-0 flex-1 flex-col">
          {!detail ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              {detailLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-[#8b8980]" />
              ) : (
                <>
                  <ShieldCheck className="h-8 w-8 text-[#c9c6bd]" />
                  <h3 className="mt-3 text-[14px] font-semibold text-[#111110]">
                    No verification run selected
                  </h3>
                  <p className="mt-1 max-w-sm text-[12px] text-[#6d6c66]">
                    Plan and run project-wide checks (TypeScript, ESLint, tests,
                    build, config validation) to verify changes with evidence.
                  </p>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Section tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0eee8] px-4 py-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ["overview", "Overview"],
                      ["plan", `Plan (${detail.plan?.checks?.length ?? detail.checks.length})`],
                      ["live", "Live Execution"],
                      ["failures", `Failures (${failedChecks.length})`],
                      ["report", "Report"],
                    ] as Array<[SectionTab, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveSection(id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        activeSection === id
                          ? "bg-[#111110] text-white"
                          : "text-[#5c5b55] hover:bg-[#faf9f6]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  {detail.status === "ready" &&
                    detail.plan?.capability?.canExecuteServerSide && (
                      <button
                        type="button"
                        onClick={() => void handleStartSelected()}
                        disabled={busy !== null}
                        className="inline-flex items-center gap-1 rounded-md bg-[#111110] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#2a2a28] disabled:opacity-50"
                      >
                        <Play className="h-3 w-3" />
                        Start Run
                      </button>
                    )}
                  {isActiveStatus(detail.status) && (
                    <button
                      type="button"
                      onClick={() => void handleCancelSelected()}
                      disabled={busy !== null}
                      className="inline-flex items-center gap-1 rounded-md border border-[#e6c4c2] bg-white px-2.5 py-1 text-[11px] font-medium text-[#8f2d27] hover:bg-[#fbeceb] disabled:opacity-50"
                    >
                      <Ban className="h-3 w-3" />
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Section content */}
              <div className="patch-scroll flex-1 overflow-y-auto p-4">
                {activeSection === "overview" && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                      {[
                        ["Total", detail.summary.total, "text-[#111110]"],
                        ["Passed", detail.summary.passed, "text-[#3f6b18]"],
                        ["Failed", detail.summary.failed, "text-[#8f2d27]"],
                        ["Skipped", detail.summary.skipped + detail.summary.notAvailable, "text-[#8b8980]"],
                        ["Running", detail.summary.running, "text-[#8a5d00]"],
                        ["Duration", formatDuration(detail.durationMs ?? detail.summary.durationMs), "text-[#111110]"],
                      ].map(([label, val, color]) => (
                        <div
                          key={String(label)}
                          className="rounded-lg border border-[#ece9e1] bg-[#faf9f6] px-3 py-2"
                        >
                          <div className="text-[10px] font-medium uppercase tracking-wide text-[#8b8980]">
                            {label}
                          </div>
                          <div className={`mt-0.5 text-[16px] font-semibold ${color}`}>
                            {val}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-[#ece9e1] p-3 text-[12px]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#111110]">
                          Run Metadata
                        </span>
                        <span className="text-[11px] text-[#8b8980]">
                          Created {formatTime(detail.createdAt)}
                        </span>
                      </div>
                      <dl className="mt-2 grid grid-cols-1 gap-1.5 text-[12px] sm:grid-cols-2">
                        <div>
                          <dt className="text-[#8b8980]">Baseline Status</dt>
                          <dd className="font-medium capitalize text-[#111110]">
                            {detail.baselineStatus}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#8b8980]">Risk Level</dt>
                          <dd className="font-medium capitalize text-[#111110]">
                            {detail.plan?.riskLevel ?? "low"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#8b8980]">Package Manager</dt>
                          <dd className="font-medium text-[#111110]">
                            {detail.plan?.packageManager ?? "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#8b8980]">Affected Files</dt>
                          <dd className="font-medium text-[#111110]">
                            {detail.affectedFiles.length}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    {detail.errorMessage && (
                      <div className="rounded-lg border border-[#f2d6d4] bg-[#fbeceb] p-3 text-[12px] text-[#8f2d27]">
                        {detail.errorMessage}
                      </div>
                    )}
                  </div>
                )}

                {activeSection === "plan" && (
                  <div className="space-y-4">
                    {detail.affectedModules.length > 0 && (
                      <div>
                        <h3 className="text-[12px] font-semibold text-[#111110]">
                          Affected Areas
                        </h3>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {detail.affectedModules.map((mod) => (
                            <span
                              key={mod}
                              className="rounded-md border border-[#e6e3da] bg-[#faf9f6] px-2 py-0.5 font-mono text-[11px] text-[#5c5b55]"
                            >
                              {mod}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <h3 className="text-[12px] font-semibold text-[#111110]">
                        Selected Checks ({detail.checks.length})
                      </h3>
                      {detail.checks.length === 0 ? (
                        <p className="text-[12px] text-[#8b8980]">
                          No checks were selected for this project.
                        </p>
                      ) : (
                        detail.checks.map((check) => (
                          <div
                            key={check.checkKey}
                            className="rounded-lg border border-[#ece9e1] bg-white px-3 py-2.5 text-[12px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-[#111110]">
                                  {check.name}
                                </span>
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                    check.required
                                      ? "bg-[#111110] text-white"
                                      : "bg-[#f3f2ed] text-[#5c5b55]"
                                  }`}
                                >
                                  {check.required ? "Required" : "Optional"}
                                </span>
                                <span className="rounded bg-[#faf9f6] px-1.5 py-0.5 text-[10px] text-[#6d6c66]">
                                  Group {check.parallelGroup + 1}
                                </span>
                              </div>
                              <code className="rounded bg-[#faf9f6] px-2 py-0.5 font-mono text-[11px] text-[#111110]">
                                {check.displayCommand}
                              </code>
                            </div>
                            <p className="mt-1 text-[#5c5b55]">
                              {check.selectionReason}
                            </p>
                            {check.dependsOn.length > 0 && (
                              <p className="mt-1 text-[11px] text-[#8b8980]">
                                Depends on: {check.dependsOn.join(", ")}
                              </p>
                            )}
                          </div>
                        ))
                      )}
                    </div>

                    {detail.plan?.skippedDiscoveryNotes?.length > 0 && (
                      <div className="rounded-lg border border-[#ece9e1] bg-[#faf9f6] p-3 text-[11px] text-[#5c5b55]">
                        <div className="font-semibold text-[#111110]">
                          Discovery Notes
                        </div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4">
                          {detail.plan.skippedDiscoveryNotes.map((note, idx) => (
                            <li key={idx}>{note}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {activeSection === "live" && (
                  <div className="space-y-3">
                    {runningCheck && (
                      <div className="flex items-center gap-2 rounded-lg border border-[#eedca8] bg-[#fcf2dc]/60 px-3 py-2 text-[12px] text-[#7a5200]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        <span>
                          Running <strong>{runningCheck.name}</strong>:{" "}
                          <code className="font-mono text-[11px]">
                            {runningCheck.displayCommand}
                          </code>
                        </span>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      {detail.checks.map((check) => {
                        const meta = VERIFICATION_CHECK_STATUS_META[check.status];
                        const Icon =
                          check.status === "passed"
                            ? CheckCircle2
                            : check.status === "failed" ||
                                check.status === "timed_out"
                              ? XCircle
                              : check.status === "running"
                                ? Loader2
                                : check.status === "skipped" ||
                                    check.status === "cancelled"
                                  ? Ban
                                  : Clock;
                        return (
                          <div
                            key={check.checkKey}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ece9e1] px-3 py-2 text-[12px]"
                          >
                            <div className="flex items-center gap-2">
                              <Icon
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  check.status === "running"
                                    ? "animate-spin text-[#8a5d00]"
                                    : check.status === "passed"
                                      ? "text-[#3f6b18]"
                                      : check.status === "failed" ||
                                          check.status === "timed_out"
                                        ? "text-[#8f2d27]"
                                        : "text-[#8b8980]"
                                }`}
                              />
                              <span className="font-medium text-[#111110]">
                                {check.name}
                              </span>
                              <span className="font-mono text-[11px] text-[#8b8980]">
                                {check.displayCommand}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] text-[#8b8980]">
                                {formatDuration(check.durationMs)}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
                              >
                                {meta.label}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeSection === "failures" && (
                  <div className="space-y-3">
                    {failedChecks.length === 0 ? (
                      <div className="rounded-lg border border-[#ece9e1] bg-[#faf9f6] p-6 text-center text-[12px] text-[#6d6c66]">
                        No failed or timed-out checks recorded for this run.
                      </div>
                    ) : (
                      failedChecks.map((check) => {
                        const fa = check.failureAnalysis;
                        const classMeta = fa
                          ? FAILURE_CLASSIFICATION_META[fa.classification]
                          : FAILURE_CLASSIFICATION_META.unknown_origin;
                        const expanded = expandedCheckKey === check.checkKey;
                        return (
                          <div
                            key={check.checkKey}
                            className="rounded-lg border border-[#f2d6d4] bg-white p-3 text-[12px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <AlertTriangle className="h-3.5 w-3.5 text-[#8f2d27]" />
                                <span className="font-semibold text-[#111110]">
                                  {check.name}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${classMeta.className}`}
                                >
                                  {classMeta.label}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCheckKey(
                                    expanded ? null : check.checkKey
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5c5b55] hover:text-[#111110]"
                              >
                                <Terminal className="h-3 w-3" />
                                {expanded ? "Hide Output" : "View Output"}
                              </button>
                            </div>

                            <p className="mt-1.5 text-[#5c5b55]">
                              {fa?.summary ?? check.summary ?? check.errorMessage}
                            </p>

                            {fa && fa.failedTests.length > 0 && (
                              <div className="mt-2">
                                <div className="text-[11px] font-semibold text-[#111110]">
                                  Failed Tests
                                </div>
                                <ul className="mt-0.5 list-disc pl-4 text-[11px] text-[#8f2d27]">
                                  {fa.failedTests.map((t) => (
                                    <li key={t}>{t}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {fa && fa.relevantFiles.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1">
                                {fa.relevantFiles.map((f) => (
                                  <button
                                    key={f}
                                    type="button"
                                    onClick={() => onOpenFile?.(f)}
                                    className="rounded border border-[#e2e8f0] bg-[#faf9f6] px-1.5 py-0.5 font-mono text-[10px] text-[#294c9e] hover:bg-[#eef3ff]"
                                  >
                                    {f}
                                  </button>
                                ))}
                              </div>
                            )}

                            {fa && fa.limitations.length > 0 && (
                              <p className="mt-2 text-[11px] text-[#8b8980]">
                                Note: {fa.limitations[0]}
                              </p>
                            )}

                            {expanded && (
                              <pre className="mt-2 max-h-60 overflow-auto rounded-md bg-[#161615] p-3 font-mono text-[11px] leading-relaxed text-[#f1efe9]">
                                {[check.stderr, check.stdout]
                                  .filter(Boolean)
                                  .join("\n") || "No command output captured."}
                              </pre>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}

                {activeSection === "report" && (
                  <div className="space-y-4">
                    {!detail.report ? (
                      <div className="rounded-lg border border-[#ece9e1] bg-[#faf9f6] p-6 text-center text-[12px] text-[#6d6c66]">
                        Final report will be generated once this verification run
                        completes.
                      </div>
                    ) : (
                      <>
                        <div className="rounded-lg border border-[#ece9e1] bg-[#faf9f6] p-3 text-[12px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#111110]">
                              Overall Result
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${VERIFICATION_STATUS_META[detail.report.overallStatus].className}`}
                            >
                              {VERIFICATION_STATUS_META[detail.report.overallStatus].label}
                            </span>
                          </div>
                          <p className="mt-1 text-[#5c5b55]">
                            Executed {detail.report.checksExecuted.length} check(s);{" "}
                            {detail.report.checksNotExecuted.length} check(s) not executed.
                          </p>
                          {detail.report.baseline.notes.map((n, i) => (
                            <p key={i} className="mt-1 text-[11px] text-[#8b8980]">
                              {n}
                            </p>
                          ))}
                        </div>

                        {renderFailureGroup(
                          "New Failures",
                          detail.report.newFailures,
                          "text-[#8f2d27]"
                        )}
                        {renderFailureGroup(
                          "Possibly Related Regressions",
                          detail.report.possiblyRelatedRegressions,
                          "text-[#8a5d00]"
                        )}
                        {renderFailureGroup(
                          "Pre-Existing Failures (Baseline Verified)",
                          detail.report.preExistingFailures,
                          "text-[#5c5b55]"
                        )}
                        {renderFailureGroup(
                          "Unknown Origin Failures",
                          detail.report.unknownFailures,
                          "text-[#294c9e]"
                        )}

                        {detail.report.recommendations.length > 0 && (
                          <div className="rounded-lg border border-[#ece9e1] p-3 text-[12px]">
                            <h4 className="font-semibold text-[#111110]">
                              Recommendations
                            </h4>
                            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#5c5b55]">
                              {detail.report.recommendations.map((rec, i) => (
                                <li key={i}>{rec}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </>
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
