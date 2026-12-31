"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eraser,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Square,
  Terminal,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  PreviewLogEntry,
  PreviewLogsResponse,
  PreviewServerStatus,
  PreviewStatusResponse,
} from "@/lib/agent/preview/preview-types";

interface PreviewPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
  onOpenTerminal?: () => void;
  viewResetKey?: number;
}

const STATUS_BADGE: Record<
  PreviewServerStatus,
  { label: string; className: string; dotClass: string }
> = {
  stopped: {
    label: "Stopped",
    className: "border-[#e3e1da] bg-[#f3f2ed] text-[#5c5b55]",
    dotClass: "bg-[#8b8980]",
  },
  starting: {
    label: "Starting",
    className: "border-[#c7d7fb] bg-[#eef3ff] text-[#294c9e]",
    dotClass: "bg-[#294c9e] animate-pulse",
  },
  running: {
    label: "Running",
    className: "border-[#cfe3b9] bg-[#edf5e4] text-[#3f6b18]",
    dotClass: "bg-[#3f6b18]",
  },
  stopping: {
    label: "Stopping",
    className: "border-[#ead9b5] bg-[#fcf2dc] text-[#8a5d00]",
    dotClass: "bg-[#8a5d00] animate-pulse",
  },
  failed: {
    label: "Failed",
    className: "border-[#ecc8c5] bg-[#fbeceb] text-[#8f2d27]",
    dotClass: "bg-[#8f2d27]",
  },
  exited: {
    label: "Exited",
    className: "border-[#e3e1da] bg-[#f3f2ed] text-[#5c5b55]",
    dotClass: "bg-[#8b8980]",
  },
};

export function PreviewPanel({
  projectId,
  projectSource,
  onOpenTerminal,
  viewResetKey = 0,
}: PreviewPanelProps) {
  const [statusData, setStatusData] = useState<PreviewStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<"start" | "stop" | "restart" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<PreviewLogEntry[]>([]);
  const [viewMode, setViewMode] = useState<"preview" | "logs">("preview");
  const [prevViewResetKey, setPrevViewResetKey] = useState(viewResetKey);
  if (prevViewResetKey !== viewResetKey) {
    setPrevViewResetKey(viewResetKey);
    setViewMode("preview");
  }
  const [showIsolationDetails, setShowIsolationDetails] = useState(false);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);
  const lastSeqRef = useRef(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const server = statusData?.server ?? null;
  const serverStatus: PreviewServerStatus = server?.status ?? "stopped";
  const isLive = serverStatus === "starting" || serverStatus === "running" || serverStatus === "stopping";
  const isRunning = serverStatus === "running" && Boolean(server?.previewUrl);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}/preview`, {
        cache: "no-store",
      });
      const json = (await res.json()) as PreviewStatusResponse & { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Unable to load preview status.");
        return;
      }
      setStatusData(json);
    } catch {
      setError("Unable to reach the PATCH preview API.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const fetchLogs = useCallback(
    async (reset = false) => {
      try {
        const after = reset ? 0 : lastSeqRef.current;
        const res = await fetch(
          `/api/projects/${projectId}/preview/logs?after=${after}&limit=300`,
          { cache: "no-store" }
        );
        if (!res.ok) return;
        const json = (await res.json()) as PreviewLogsResponse;
        if (reset) {
          lastSeqRef.current = json.lastSeq;
          setLogs(json.logs.slice(-500));
          return;
        }
        if (json.logs.length > 0) {
          setLogs((prev) => {
            const existingSeqs = new Set(prev.map((l) => l.seq));
            const fresh = json.logs.filter((l) => !existingSeqs.has(l.seq));
            if (fresh.length === 0) return prev;
            const merged = [...prev, ...fresh];
            return merged.length > 500 ? merged.slice(merged.length - 500) : merged;
          });
          lastSeqRef.current = Math.max(lastSeqRef.current, json.lastSeq);
        } else if (json.lastSeq > lastSeqRef.current) {
          lastSeqRef.current = json.lastSeq;
        }
      } catch {
        // Ignore transient polling failures
      }
    },
    [projectId]
  );

  // Initial load
  useEffect(() => {
    let active = true;
    const loadInitial = async () => {
      if (!active) return;
      await Promise.all([fetchStatus(), fetchLogs(true)]);
    };
    void loadInitial();
    return () => {
      active = false;
    };
  }, [fetchStatus, fetchLogs]);

  // Poll status & logs while server is starting/running/stopping
  useEffect(() => {
    if (!isLive) return;
    const interval = setInterval(() => {
      void fetchStatus();
      void fetchLogs(false);
    }, 1_500);
    return () => clearInterval(interval);
  }, [isLive, fetchStatus, fetchLogs]);

  // Auto-scroll log pane when new lines arrive
  useEffect(() => {
    if (viewMode === "logs") {
      logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [logs.length, viewMode]);

  const handleStart = async () => {
    setError(null);
    setActionBusy("start");
    setViewMode("preview");
    try {
      const res = await fetch(`/api/projects/${projectId}/preview/start`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to start preview server.");
      } else {
        setLogs([]);
        lastSeqRef.current = 0;
        await fetchStatus();
        await fetchLogs(true);
      }
    } catch {
      setError("Failed to start preview server.");
    } finally {
      setActionBusy(null);
    }
  };

  const handleStop = async () => {
    setError(null);
    setActionBusy("stop");
    try {
      const res = await fetch(`/api/projects/${projectId}/preview/stop`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to stop preview server.");
      }
      await fetchStatus();
      await fetchLogs(false);
    } catch {
      setError("Failed to stop preview server.");
    } finally {
      setActionBusy(null);
    }
  };

  const handleRestart = async () => {
    setError(null);
    setActionBusy("restart");
    setViewMode("preview");
    try {
      const res = await fetch(`/api/projects/${projectId}/preview/restart`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(json.error ?? "Failed to restart preview server.");
      } else {
        setLogs([]);
        lastSeqRef.current = 0;
        setIframeReloadKey((k) => k + 1);
      }
      await fetchStatus();
      await fetchLogs(true);
    } catch {
      setError("Failed to restart preview server.");
    } finally {
      setActionBusy(null);
    }
  };

  const badge = STATUS_BADGE[serverStatus];

  if (loading) {
    return (
      <div className="flex h-full flex-col gap-4 p-5">
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-64 w-full flex-1 rounded-xl" />
      </div>
    );
  }

  const capabilities = statusData?.capabilities;
  const detected = statusData?.detectedFramework;
  const readiness = statusData?.readiness;
  const isDepsMissing = readiness?.status === "dependencies_not_installed";

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-[#faf9f5]">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 overflow-x-auto border-b border-[#e3e1da] bg-white/80 px-3 py-2 backdrop-blur-sm sm:px-4">
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.className}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
            {badge.label}
          </span>

          {detected?.supported && (
            <span className="hidden shrink-0 items-center gap-1 rounded-md border border-[#e3e1da] bg-[#faf9f5] px-2 py-0.5 text-[11px] font-medium text-[#4a4943] @[520px]:inline-flex">
              <Globe className="h-3 w-3 text-[#7a7870]" />
              {detected.displayName}
            </span>
          )}

          {server?.port ? (
            <span className="hidden shrink-0 rounded-md border border-[#e3e1da] bg-white px-2 py-0.5 font-mono text-[11px] text-[#5c5b55] @[440px]:inline-flex">
              127.0.0.1:{server.port}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
          {isLive ? (
            <>
              <button
                type="button"
                onClick={() => void handleRestart()}
                disabled={actionBusy !== null}
                title="Restart preview server"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2 py-1 text-[11.5px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                {actionBusy === "restart" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span className="hidden @[380px]:inline">Restart</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStop()}
                disabled={actionBusy !== null}
                title="Stop preview server"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#ecc8c5] bg-[#fbeceb] px-2 py-1 text-[11.5px] font-medium text-[#8f2d27] transition-colors hover:bg-[#f7dcd9] disabled:opacity-50"
              >
                {actionBusy === "stop" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span className="hidden @[380px]:inline">Stop</span>
              </button>
            </>
          ) : null}

          {isRunning && server?.previewUrl ? (
            <>
              <button
                type="button"
                onClick={() => setIframeReloadKey((k) => k + 1)}
                title="Refresh preview"
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[#e3e1da] bg-white p-1.5 text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <a
                href={server.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open preview in new tab"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#e3e1da] bg-white p-1.5 text-[11.5px] font-medium text-[#4a4943] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] @[620px]:px-2 @[620px]:py-1"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden @[620px]:inline">Open</span>
              </a>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setViewMode((v) => (v === "logs" ? "preview" : "logs"))}
            aria-pressed={viewMode === "logs"}
            title={viewMode === "logs" ? "Back to preview" : "View server logs"}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] font-medium transition-colors ${
              viewMode === "logs"
                ? "border-[#cfccc3] bg-[#eceae2] text-[#111110]"
                : "border-[#e3e1da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span>Logs</span>
            {logs.length > 0 && (
              <span className="rounded-full bg-[#111110]/10 px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#111110]">
                {logs.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Inline error / stale notice */}
      {(error || server?.lastError) && (
        <div className="mx-3 mt-2.5 flex items-start gap-2 rounded-xl border border-[#ecc8c5] bg-[#fbeceb] px-3 py-2 text-[12px] text-[#8f2d27] sm:mx-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1 break-words">
            {error ?? server?.lastError}
          </div>
        </div>
      )}

      {/* Full-Height Preview OR Full-Height Server Logs */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3 sm:p-4">
        {viewMode === "logs" ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#2a2a26] bg-[#141412] text-[#eae8e1] shadow-[0_4px_16px_rgba(17,17,16,0.12)]">
            <div className="flex shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#1b1b18] px-3 py-2">
              <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#d4d1c8]">
                <ScrollText className="h-3.5 w-3.5 text-[#9c998f]" />
                <span>Server Logs</span>
                {logs.length > 0 && (
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#eae8e1]">
                    {logs.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLogs([])}
                disabled={logs.length === 0}
                title={logs.length === 0 ? "No logs to clear" : "Clear visible logs"}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#a5a298] transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#a5a298]"
              >
                <Eraser className="h-3 w-3" />
                Clear
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed">
              {logs.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-[#7d7a70]">
                  <p>No output yet. Start the preview to stream stdout/stderr here.</p>
                </div>
              ) : (
                logs.map((entry) => (
                  <div
                    key={entry.seq}
                    className={`whitespace-pre-wrap break-all ${
                      entry.stream === "stderr"
                        ? "text-[#f29b96]"
                        : entry.stream === "system"
                          ? "text-[#9ec3ff]"
                          : "text-[#eae8e1]"
                    }`}
                  >
                    {entry.line}
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        ) : (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#e3e1da] bg-white shadow-[0_1px_3px_rgba(17,17,16,0.04)]">
          {!capabilities?.supported ? (
            <div className="flex h-full flex-col items-center justify-center gap-3.5 p-8 text-center">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#e3e1da] bg-[#faf9f5] text-[#5c5b55] shadow-[0_1px_2px_rgba(17,17,16,0.04)]">
                <Lock className="h-5 w-5" />
              </div>
              <div className="max-w-sm space-y-1.5">
                <p className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
                  {projectSource === "GITHUB"
                    ? "GitHub projects are read-only"
                    : "Local execution bridge required"}
                </p>
                <p className="text-[12.5px] leading-relaxed text-[#6b6961]">
                  {capabilities?.blockedReason ??
                    "Live preview is not available for this project source."}
                </p>
              </div>
            </div>
          ) : isRunning && server?.previewUrl ? (
            <iframe
              key={`${server.previewUrl}-${iframeReloadKey}`}
              src={server.previewUrl}
              title="Live Application Preview"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              className="h-full w-full flex-1 border-0 bg-white"
            />
          ) : serverStatus === "starting" ? (
            <div className="flex h-full flex-col items-center justify-center gap-3.5 bg-[radial-gradient(#ebe8e0_1px,transparent_1px)] [background-size:20px_20px] p-8 text-center">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#c7d7fb] bg-[#eef3ff] text-[#294c9e] shadow-[0_2px_8px_rgba(41,76,158,0.10)]">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
              <div className="space-y-1">
                <p className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
                  Starting {detected?.displayName ?? "development"} server...
                </p>
                <p className="text-[12.5px] text-[#6b6961]">
                  Waiting for HTTP readiness on{" "}
                  <span className="font-mono text-[#4a4943]">
                    {server?.previewUrl ?? `127.0.0.1:${server?.port ?? ""}`}
                  </span>
                </p>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col justify-between bg-[radial-gradient(#ebe8e0_1px,transparent_1px)] [background-size:20px_20px]">
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-10 text-center">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#e3e1da] bg-white text-[#4a4943] shadow-[0_2px_8px_rgba(17,17,16,0.05)]">
                  <Globe className="h-5 w-5" />
                </div>
                <div className="max-w-sm space-y-1.5">
                  <p className="text-[15px] font-semibold tracking-[-0.01em] text-[#111110]">
                    {isDepsMissing
                      ? "Dependencies need to be installed"
                      : !detected?.supported
                        ? "No preview server detected"
                        : "Preview server is stopped"}
                  </p>
                  <p className="text-[13px] leading-relaxed text-[#6b6961]">
                    {statusData?.startBlockedReason ??
                      "Launch the dev server in an isolated temporary workspace to preview your app live."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {isDepsMissing && onOpenTerminal ? (
                    <button
                      type="button"
                      onClick={onOpenTerminal}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_1px_2px_rgba(17,17,16,0.14)] transition-colors hover:bg-[#2a2a28]"
                    >
                      <Terminal className="h-3.5 w-3.5" />
                      Open Terminal to Install
                    </button>
                  ) : statusData?.canStart ? (
                    <button
                      type="button"
                      onClick={() => void handleStart()}
                      disabled={actionBusy !== null}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-white shadow-[0_1px_2px_rgba(17,17,16,0.14)] transition-colors hover:bg-[#2a2a28] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {actionBusy === "start" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      Start Preview
                    </button>
                  ) : null}
                </div>
              </div>

              {capabilities?.isolationNotice && (
                <div className="border-t border-[#efede6] bg-[#faf9f5]/90 px-4 py-2.5 text-center backdrop-blur-[2px]">
                  <button
                    type="button"
                    onClick={() => setShowIsolationDetails((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#7a7870] transition-colors hover:text-[#4a4943]"
                  >
                    <Info className="h-3 w-3 shrink-0" />
                    <span>Loopback 127.0.0.1 · Ephemeral process isolation</span>
                    {showIsolationDetails ? (
                      <ChevronUp className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    )}
                  </button>
                  {showIsolationDetails && (
                    <p className="mx-auto mt-1.5 max-w-lg text-[11px] leading-relaxed text-[#7a7870]">
                      {capabilities.isolationNotice}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        )}
      </div>
    </div>
  );
}
