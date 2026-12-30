"use client";

import { useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Loader2,
  Square,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import {
  consumeExecutionSseStream,
  dismissLiveExecution,
  publishExecutionRecord,
  publishExecutionStreamEvent,
  type LiveExecutionSnapshot,
} from "@/lib/agent/execution/client-execution-bus";
import type { CommandExecutionDetailDTO } from "@/lib/agent/execution/execution-types";

interface DependencyInstallCardProps {
  snapshot: LiveExecutionSnapshot;
  onOpenTerminal?: () => void;
}

const STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  awaiting_approval: {
    label: "Awaiting approval",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  queued: { label: "Queued", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  validating: { label: "Validating", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  running: { label: "Installing", className: "bg-[#eef3ff] text-[#294c9e]" },
  completed: { label: "Completed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  cancelled: { label: "Cancelled", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  timed_out: { label: "Timed out", className: "bg-[#fbeceb] text-[#8f2d27]" },
  blocked: { label: "Blocked", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

function formatElapsed(ms: number | null | undefined): string | null {
  if (ms === null || ms === undefined) return null;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const mins = Math.floor(ms / 60_000);
  const secs = Math.round((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

export function DependencyInstallCard({
  snapshot,
  onOpenTerminal,
}: DependencyInstallCardProps) {
  const [showOutput, setShowOutput] = useState(true);
  const [approving, setApproving] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const meta = STATUS_META[snapshot.status] ?? STATUS_META.queued;
  const isActive =
    snapshot.status === "running" || snapshot.status === "queued";
  const isTerminal =
    snapshot.status === "completed" ||
    snapshot.status === "failed" ||
    snapshot.status === "cancelled" ||
    snapshot.status === "timed_out" ||
    snapshot.status === "blocked";

  const hasOutput = Boolean(snapshot.stdout || snapshot.stderr);
  const durationLabel = formatElapsed(snapshot.durationMs);
  const timeoutMins = Math.max(1, Math.round(snapshot.timeoutMs / 60_000));
  const isPythonInstall = /\bpip\s+install\b/i.test(snapshot.displayCommand);

  const handleApprove = async () => {
    setApproving(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/projects/${snapshot.projectId}/execution/${snapshot.executionId}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmApproval: true, stream: true }),
        }
      );

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream")) {
        await consumeExecutionSseStream(res, (event) => {
          publishExecutionStreamEvent(
            snapshot.projectId,
            snapshot.executionId,
            event
          );
        });
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        error?: string;
      };
      if (!res.ok) {
        setActionError(data.error || "Unable to approve installation.");
        return;
      }
      if (data.execution) {
        publishExecutionRecord(data.execution);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to approve installation."
      );
    } finally {
      setApproving(false);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/projects/${snapshot.projectId}/execution/${snapshot.executionId}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: "Installation cancelled from PATCH Agent chat.",
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        error?: string;
      };
      if (!res.ok) {
        setActionError(data.error || "Unable to cancel installation.");
        return;
      }
      if (data.execution) {
        publishExecutionRecord(data.execution);
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to cancel installation."
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="rounded-2xl rounded-bl-md border border-[#e4e2da] bg-[#faf9f6] p-3.5 text-[12px] leading-relaxed text-[#1b1a18]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceae2] pb-2">
        <div className="flex min-w-0 items-center gap-2">
          {snapshot.status === "completed" ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#3f6b18]" />
          ) : snapshot.status === "failed" ||
            snapshot.status === "timed_out" ||
            snapshot.status === "blocked" ? (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-[#8f2d27]" />
          ) : isActive ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#294c9e]" />
          ) : (
            <Clock className="h-3.5 w-3.5 shrink-0 text-[#8a5d00]" />
          )}
          <span className="truncate font-mono text-[11px] font-semibold text-[#111110]">
            {snapshot.displayCommand}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {durationLabel && (
            <span className="font-mono text-[10px] text-[#8b8980]">
              {durationLabel}
            </span>
          )}
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${meta.className}`}
          >
            {meta.label}
          </span>
        </div>
      </div>

      {/* Real progress stages emitted by the execution engine */}
      {snapshot.progress.length > 0 && (
        <ul className="mt-2.5 space-y-1 text-[11.5px]">
          {snapshot.progress.map((step, idx) => {
            const isLast = idx === snapshot.progress.length - 1;
            const isErrorStep =
              step.stage === "failed" ||
              step.stage === "timed_out" ||
              step.stage === "interrupted";
            const isCancelledStep = step.stage === "cancelled";
            const isStillRunning = isActive && isLast && !isErrorStep && !isCancelledStep;
            return (
              <li
                key={`${step.stage}-${idx}`}
                className="flex items-start gap-1.5 text-[#3b3a36]"
              >
                {isErrorStep ? (
                  <XCircle className="mt-0.5 h-3 w-3 shrink-0 text-[#8f2d27]" />
                ) : isCancelledStep ? (
                  <Clock className="mt-0.5 h-3 w-3 shrink-0 text-[#8b8980]" />
                ) : isStillRunning ? (
                  <Loader2 className="mt-0.5 h-3 w-3 shrink-0 animate-spin text-[#294c9e]" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#3f6b18]" />
                )}
                <div className="min-w-0">
                  <span>{step.label}</span>
                  {step.detail && (
                    <span className="ml-1.5 font-mono text-[10px] text-[#8b8980]">
                      ({step.detail})
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {snapshot.status === "awaiting_approval" && (
        <p className="mt-2 text-[11px] text-[#6d4a00]">
          Approval required · <span className="font-mono">{timeoutMins}m</span> timeout ·{" "}
          <code className="rounded bg-[#f3f2ed] px-1 font-mono text-[10px]">
            {isPythonInstall ? "isolated venv" : "--ignore-scripts"}
          </code>
        </p>
      )}

      {snapshot.status === "completed" && (
        <p className="mt-2 text-[11.5px] text-[#3f6b18]">
          {snapshot.verifiedPackageCount !== null
            ? `${snapshot.verifiedPackageCount} declared package${snapshot.verifiedPackageCount === 1 ? "" : "s"} verified.`
            : "Dependencies installed and verified."}{" "}
          {snapshot.cacheSaved === true
            ? "Dependency cache saved."
            : snapshot.cacheSaved === false
              ? "Cache could not be saved; next run may reinstall."
              : ""}
        </p>
      )}

      {isTerminal &&
        snapshot.status !== "completed" &&
        snapshot.errorMessage && (
          <p className="mt-2 text-[11.5px] text-[#8f2d27]">
            {snapshot.errorMessage}
          </p>
        )}

      {actionError && (
        <p className="mt-2 text-[11px] text-[#8f2d27]">{actionError}</p>
      )}

      {/* Live install output toggle */}
      {hasOutput && (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setShowOutput((v) => !v)}
            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#5c5b55] hover:text-[#111110]"
          >
            {showOutput ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
            {showOutput
              ? `Hide ${isPythonInstall ? "pip" : "npm"} output`
              : `Show ${isPythonInstall ? "pip" : "npm"} output`}
          </button>
          {showOutput && (
            <div className="patch-scroll mt-1.5 max-h-40 overflow-auto rounded-lg border border-[#2a2925] bg-[#161614] p-2.5 font-mono text-[10.5px] leading-relaxed text-[#eceae4]">
              {snapshot.stdout && (
                <pre className="whitespace-pre-wrap break-words">
                  {snapshot.stdout}
                </pre>
              )}
              {snapshot.stderr && (
                <pre className="mt-1 whitespace-pre-wrap break-words text-[#f0a59e]">
                  {snapshot.stderr}
                </pre>
              )}
              {snapshot.stdoutTruncated && (
                <p className="mt-1 text-[10px] text-[#d9a441]">
                  stdout truncated at 128 KB limit.
                </p>
              )}
              {snapshot.stderrTruncated && (
                <p className="mt-1 text-[10px] text-[#d9a441]">
                  stderr truncated at 128 KB limit.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {snapshot.status === "awaiting_approval" && (
            <button
              type="button"
              onClick={() => void handleApprove()}
              disabled={approving}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#111110] px-3 text-[11px] font-medium text-white transition hover:bg-[#2a2925] disabled:opacity-50"
            >
              {approving && <Loader2 className="h-3 w-3 animate-spin" />}
              Approve
            </button>
          )}
          {(snapshot.status === "awaiting_approval" || isActive) && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              disabled={cancelling}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#d7d4cb] bg-white px-2.5 text-[11px] font-medium text-[#8f2d27] transition hover:bg-[#fbeceb] disabled:opacity-50"
            >
              <Square className="h-2.5 w-2.5" />
              Cancel
            </button>
          )}
          {isTerminal && (
            <button
              type="button"
              onClick={() =>
                dismissLiveExecution(snapshot.projectId, snapshot.executionId)
              }
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#d7d4cb] bg-white px-2.5 text-[11px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed]"
            >
              <X className="h-3 w-3" />
              Clear
            </button>
          )}
        </div>

        {onOpenTerminal && (
          <button
            type="button"
            onClick={onOpenTerminal}
            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#5c5b55] hover:text-[#111110]"
          >
            <Terminal className="h-3 w-3" />
            Terminal
          </button>
        )}
      </div>
    </div>
  );
}
