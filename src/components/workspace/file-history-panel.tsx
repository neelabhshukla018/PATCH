"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  FileOperationHistoryItem,
  OperationActivityEvent,
} from "@/lib/agent/tools/types/file-operation-types";
import type { FileTreeNode } from "@/lib/project-types";

interface FileHistoryPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
  activityEvents: OperationActivityEvent[];
  refreshToken?: number;
  onRollbackSuccess?: (fileTree?: FileTreeNode[], path?: string) => void;
  onRollbackError?: (message: string, isConflict?: boolean) => void;
}

const OP_LABELS: Record<FileOperationHistoryItem["operation"], string> = {
  create_file: "Created file",
  edit_file: "Edited file",
  delete_file: "Deleted entry",
  rename_file: "Renamed file",
  create_directory: "Created folder",
  rename_directory: "Renamed folder",
  rollback: "Rolled back",
};

const STATUS_BADGE: Record<
  FileOperationHistoryItem["status"],
  { label: string; className: string }
> = {
  applied: { label: "Applied", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  conflict: { label: "Conflict", className: "bg-[#fcf2dc] text-[#8a5d00]" },
  rejected: { label: "Rejected", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  rolled_back: { label: "Rolled back", className: "bg-[#eef3ff] text-[#294c9e]" },
};

function HistoryListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="divide-y divide-[#e3e1da] rounded-xl border border-[#e3e1da] bg-white"
    >
      <span className="sr-only">Loading operation history...</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="space-y-2 px-3 py-3 sm:px-4" aria-hidden="true">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton height={13} width={76 + (i % 2) * 18} className="rounded" />
              <Skeleton height={16} width={52} className="rounded-md" />
              {i % 2 === 0 && (
                <Skeleton height={12} width={48} className="rounded" />
              )}
            </div>
            <Skeleton height={11} width={118} className="shrink-0 rounded" />
          </div>
          <Skeleton height={11} width={i % 2 === 0 ? "34%" : "42%"} className="rounded" />
          <Skeleton height={11} width={i % 2 === 0 ? "62%" : "50%"} className="rounded" />
        </div>
      ))}
    </div>
  );
}

export function FileHistoryPanel({
  projectId,
  projectSource,
  activityEvents,
  refreshToken = 0,
  onRollbackSuccess,
  onRollbackError,
}: FileHistoryPanelProps) {
  const [history, setHistory] = useState<FileOperationHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/files/history?limit=40`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as {
        history?: FileOperationHistoryItem[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Unable to load file operation history.");
      }
      setHistory(data.history ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load operation history."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}/files/history?limit=40`, {
      cache: "no-store",
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          history?: FileOperationHistoryItem[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || "Unable to load file operation history.");
        }
        return data.history ?? [];
      })
      .then((items) => {
        if (!active) return;
        setHistory(items);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Unable to load operation history."
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, refreshToken]);

  const handleRollback = async (item: FileOperationHistoryItem) => {
    setRollingBackId(item.id);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/files/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operationId: item.id,
          confirmRollback: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        fileTree?: FileTreeNode[];
        error?: string | { code?: string; message?: string };
      };
      if (!res.ok || data.success === false) {
        const errCode = typeof data.error === "object" ? data.error?.code : undefined;
        const msg =
          typeof data.error === "string"
            ? data.error
            : data.error?.message || "Rollback failed.";
        setError(msg);
        onRollbackError?.(msg, errCode === "VERSION_CONFLICT");
        return;
      }
      setConfirmingId(null);
      await loadHistory();
      onRollbackSuccess?.(data.fileTree, item.newPath || item.path);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Rollback failed.";
      setError(msg);
      onRollbackError?.(msg, false);
    } finally {
      setRollingBackId(null);
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#faf9f5]">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e3e1da] px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 shrink-0 text-[#5c5b55]" />
            <h2 className="text-[14px] font-semibold text-[#1b1a17]">
              File Operations & Change History
            </h2>
          </div>
          <p className="mt-0.5 text-[12px] text-[#8b8980]">
            {projectSource === "CREATED"
              ? "Database-backed virtual storage — edits, creates, deletes, and renames are tracked with rollback backups (up to 256 KB)."
              : projectSource === "LOCAL"
                ? "Local browser handle storage — metadata-only audit log. File contents stay in your browser and are never uploaded permanently."
                : "GitHub read-only repository — write operations and rollbacks are disabled in Stage 5."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#d7d4cb] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed] disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="patch-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-[#ecc8c5] bg-[#fbeceb] px-3 py-2.5 text-[12px] text-[#8f2d27]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {activityEvents.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8b8980]">
              Recent Session Activity
            </h3>
            <div className="divide-y divide-[#e3e1da] rounded-xl border border-[#e3e1da] bg-white">
              {activityEvents.slice(0, 12).map((evt) => (
                <div
                  key={evt.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        evt.status === "error" || evt.status === "conflict"
                          ? "text-[#8f2d27]"
                          : evt.status === "pending"
                            ? "text-[#8a5d00]"
                            : "text-[#3f6b18]"
                      }`}
                    />
                    <span className="truncate text-[#1b1a17]">{evt.message}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[#8b8980]">
                    {new Date(evt.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8b8980]">
            Persisted Operation Log
          </h3>

          {loading ? (
            <HistoryListSkeleton rows={5} />
          ) : error && history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#ecc8c5] bg-white px-4 py-10 text-center text-[12px] text-[#8f2d27]">
              Unable to load persisted operation log. Click Refresh to try again.
            </div>
          ) : history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d7d4cb] bg-white px-4 py-10 text-center text-[12px] text-[#8b8980]">
              No file mutations have been recorded yet for this project.
            </div>
          ) : (
            <div className="divide-y divide-[#e3e1da] rounded-xl border border-[#e3e1da] bg-white">
              {history.map((item) => {
                const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.applied;
                const isConfirming = confirmingId === item.id;
                const isBusy = rollingBackId === item.id;

                return (
                  <div key={item.id} className="space-y-2 px-3 py-3 sm:px-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-semibold text-[#1b1a17]">
                            {OP_LABELS[item.operation]}
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {item.diffStats && (
                            <span className="font-mono text-[10px] text-[#5c5b55]">
                              +{item.diffStats.addedLines} / -{item.diffStats.removedLines}
                            </span>
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-[#5c5b55]">
                          {item.newPath ? `${item.path} → ${item.newPath}` : item.path}
                        </p>
                        {item.summary && (
                          <p className="text-[11px] text-[#8b8980]">{item.summary}</p>
                        )}
                        {item.errorMessage && (
                          <p className="text-[11px] text-[#8f2d27]">{item.errorMessage}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-[10px] text-[#8b8980]">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                        {item.canRollback && !isConfirming && (
                          <button
                            type="button"
                            onClick={() => setConfirmingId(item.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[#d7d4cb] bg-[#faf9f5] px-2 py-1 text-[11px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Revert
                          </button>
                        )}
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#ead9b5] bg-[#fcf2dc]/70 px-3 py-2 text-[11px] text-[#8a5d00]">
                        <span>
                          Confirm rollback? PATCH will verify the current file version before reverting so newer edits are not overwritten.
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmingId(null)}
                            disabled={isBusy}
                            className="rounded border border-[#d7d4cb] bg-white px-2 py-1 font-medium text-[#4a4943] hover:bg-[#f3f2ed]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRollback(item)}
                            disabled={isBusy}
                            className="inline-flex items-center gap-1 rounded bg-[#8f2d27] px-2 py-1 font-medium text-white hover:bg-[#77231e] disabled:opacity-50"
                          >
                            {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                            Confirm Revert
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
