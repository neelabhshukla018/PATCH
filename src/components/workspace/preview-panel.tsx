"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Eraser,
  ExternalLink,
  Globe,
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
}: PreviewPanelProps) {
  const [statusData, setStatusData] = useState<PreviewStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<"start" | "stop" | "restart" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<PreviewLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(true);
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
    if (showLogs) {
      logEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }, [logs.length, showLogs]);

  const handleStart = async () => {
    setError(null);
    setActionBusy("start");
    setShowLogs(true);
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
    setShowLogs(true);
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
    <div className="flex h-full min-h-0 flex-col bg-[#faf9f5]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e1da] bg-white/80 px-3 py-2.5 backdrop-blur-sm sm:px-4">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`} />
            {badge.label}
          </span>

          {detected?.supported && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#e3e1da] bg-[#faf9f5] px-2 py-0.5 text-[11px] font-medium text-[#4a4943]">
              <Globe className="h-3 w-3 text-[#7a7870]" />
              {detected.displayName}
            </span>
          )}

          {server?.port ? (
            <span className="rounded-md border border-[#e3e1da] bg-white px-2 py-0.5 font-mono text-[11px] text-[#5c5b55]">
              127.0.0.1:{server.port}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!isLive ? (
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={actionBusy !== null || !statusData?.canStart}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-[#2a2a28] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {actionBusy === "start" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Start Preview
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleRestart()}
                disabled={actionBusy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                {actionBusy === "restart" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Restart</span>
              </button>
              <button
                type="button"
                onClick={() => void handleStop()}
                disabled={actionBusy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#ecc8c5] bg-[#fbeceb] px-2.5 py-1.5 text-[12px] font-medium text-[#8f2d27] transition-colors hover:bg-[#f7dcd9] disabled:opacity-50"
              >
                {actionBusy === "stop" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">Stop</span>
              </button>
            </>
          )}

          {isRunning && server?.previewUrl ? (
            <>
              <button
                type="button"
                onClick={() => setIframeReloadKey((k) => k + 1)}
                title="Refresh preview"
                className="inline-flex items-center justify-center rounded-lg border border-[#e3e1da] bg-white p-1.5 text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <a
                href={server.previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Open preview in new tab"
                className="inline-flex items-center gap-1 rounded-lg border border-[#e3e1da] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#4a4943] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Open</span>
              </a>
            </>
          ) : null}

          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
              showLogs
                ? "border-[#111110] bg-[#111110] text-white"
                : "border-[#e3e1da] bg-white text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Logs</span>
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

      {/* Main Preview Area + Optional Logs Drawer */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-3 sm:p-4">
        <div className="relative flex min-h-[220px] flex-1 flex-col overflow-hidden rounded-xl border border-[#e3e1da] bg-white shadow-[0_1px_3px_rgba(17,17,16,0.04)]">
          {!capabilities?.supported ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e1da] bg-[#faf9f5] text-[#5c5b55]">
                <Lock className="h-5 w-5" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="text-[13px] font-semibold text-[#111110]">
                  {projectSource === "GITHUB"
                    ? "GitHub projects are read-only"
                    : "Local execution bridge required"}
                </p>
                <p className="text-[12px] text-[#5c5b55]">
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
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#294c9e]" />
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-[#111110]">
                  Starting {detected?.displayName ?? "development"} server...
                </p>
                <p className="text-[12px] text-[#5c5b55]">
                  Waiting for HTTP readiness on{" "}
                  <span className="font-mono">
                    {server?.previewUrl ?? `127.0.0.1:${server?.port ?? ""}`}
                  </span>
                </p>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e3e1da] bg-[#faf9f5] text-[#5c5b55]">
                <Globe className="h-5 w-5" />
              </div>
              <div className="max-w-md space-y-1.5">
                <p className="text-[13px] font-semibold text-[#111110]">
                  {isDepsMissing
                    ? "Dependencies need to be installed"
                    : !detected?.supported
                      ? "No preview server detected"
                      : "Preview server is stopped"}
                </p>
                <p className="text-[12px] leading-relaxed text-[#5c5b55]">
                  {statusData?.startBlockedReason ??
                    "Click Start Preview to launch the development server in an isolated temporary workspace."}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {isDepsMissing && onOpenTerminal ? (
                  <button
                    type="button"
                    onClick={onOpenTerminal}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#2a2a28]"
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    Open Terminal to Install
                  </button>
                ) : statusData?.canStart ? (
                  <button
                    type="button"
                    onClick={() => void handleStart()}
                    disabled={actionBusy !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#111110] px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-[#2a2a28] disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start Preview
                  </button>
                ) : null}
              </div>
              {capabilities?.isolationNotice && (
                <p className="max-w-lg pt-2 text-[11px] leading-relaxed text-[#8b8980]">
                  {capabilities.isolationNotice}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Live Logs Pane */}
        {showLogs && (
          <div className="flex h-44 shrink-0 flex-col overflow-hidden rounded-xl border border-[#e3e1da] bg-[#161614] text-[#eae8e1] sm:h-52">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#c9c6bc]">
                <ScrollText className="h-3.5 w-3.5" />
                <span>Server Logs</span>
                {logs.length > 0 && (
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px]">
                    {logs.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLogs([])}
                title="Clear visible logs"
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[#a5a298] hover:bg-white/10 hover:text-white"
              >
                <Eraser className="h-3 w-3" />
                Clear
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed">
              {logs.length === 0 ? (
                <p className="text-[#8b8980]">
                  No preview server output yet. Start the preview server to stream stdout/stderr logs here.
                </p>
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
        )}
      </div>
    </div>
  );
}
