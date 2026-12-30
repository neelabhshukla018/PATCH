"use client";

import { AlertTriangle, Check, FileDiff, Loader2, X } from "lucide-react";
import type { FileDiffResult } from "@/lib/agent/tools/diff/diff-types";

interface FileDiffViewerProps {
  diff: FileDiffResult;
  title?: string;
  reason?: string;
  risks?: string[];
  storageLabel?: string;
  applying?: boolean;
  error?: string | null;
  destructive?: boolean;
  onApply?: () => void;
  onCancel?: () => void;
  applyLabel?: string;
}

export function FileDiffViewer({
  diff,
  title,
  reason,
  risks,
  storageLabel,
  applying = false,
  error,
  destructive = false,
  onApply,
  onCancel,
  applyLabel,
}: FileDiffViewerProps) {
  const opLabel = (() => {
    switch (diff.operation) {
      case "create_file":
        return "Create file";
      case "delete_file":
        return "Delete file";
      case "rename_file":
        return "Rename file";
      default:
        return "Edit file";
    }
  })();

  const defaultApplyLabel =
    applyLabel ?? (destructive ? `Confirm ${opLabel}` : `Apply ${opLabel}`);

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#e3e1da] bg-[#faf9f5]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e3e1da] bg-[#f3f2ed] px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <FileDiff className="h-4 w-4 shrink-0 text-[#5c5b55]" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-mono text-[12px] font-medium text-[#1b1a17]">
                {diff.newPath ? `${diff.path} → ${diff.newPath}` : diff.path}
              </span>
              <span className="rounded-md bg-[#e8e6de] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#5c5b55]">
                {title || opLabel}
              </span>
              {storageLabel && (
                <span className="rounded-md bg-[#eef3ff] px-1.5 py-0.5 text-[10px] font-medium text-[#294c9e]">
                  {storageLabel}
                </span>
              )}
            </div>
            {reason && (
              <p className="mt-0.5 text-[11px] text-[#5c5b55]">{reason}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="rounded bg-[#edf5e4] px-1.5 py-0.5 text-[#3f6b18]">
            +{diff.stats.addedLines}
          </span>
          <span className="rounded bg-[#fbeceb] px-1.5 py-0.5 text-[#8f2d27]">
            -{diff.stats.removedLines}
          </span>
        </div>
      </div>

      {risks && risks.length > 0 && (
        <div className="flex items-start gap-2 border-b border-[#ead9b5] bg-[#fcf2dc]/70 px-3 py-2 text-[11px] text-[#8a5d00] sm:px-4">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <ul className="space-y-0.5">
            {risks.map((risk, idx) => (
              <li key={idx}>{risk}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="max-h-[420px] min-w-0 overflow-auto bg-[#fffdf9] font-mono text-[12px] leading-5">
        {!diff.hasChanges ? (
          <div className="px-4 py-6 text-center font-sans text-[12px] text-[#8b8980]">
            No textual differences detected between original and proposed content.
          </div>
        ) : diff.hunks.length === 0 && diff.stats.isRename ? (
          <div className="px-4 py-6 text-center font-sans text-[12px] text-[#5c5b55]">
            Path rename only: <code className="rounded bg-[#f3f2ed] px-1">{diff.path}</code> →{" "}
            <code className="rounded bg-[#f3f2ed] px-1">{diff.newPath}</code>
          </div>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {diff.hunks.map((hunk, hunkIdx) => (
                <FragmentHunk key={hunkIdx} hunk={hunk} />
              ))}
            </tbody>
          </table>
        )}
      </div>

      {error && (
        <div className="border-t border-[#ecc8c5] bg-[#fbeceb] px-3 py-2 text-[12px] text-[#8f2d27] sm:px-4">
          {error}
        </div>
      )}

      {(onApply || onCancel) && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#e3e1da] bg-[#f3f2ed]/70 px-3 py-2.5 sm:px-4">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={applying}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d7d4cb] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed] disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          )}
          {onApply && (
            <button
              type="button"
              onClick={onApply}
              disabled={applying || (!diff.hasChanges && diff.operation === "edit_file")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium text-white transition disabled:opacity-50 ${
                destructive
                  ? "bg-[#8f2d27] hover:bg-[#77231e]"
                  : "bg-[#1b1a17] hover:bg-[#312f2a]"
              }`}
            >
              {applying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              {applying ? "Applying..." : defaultApplyLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function FragmentHunk({
  hunk,
}: {
  hunk: FileDiffResult["hunks"][number];
}) {
  return (
    <>
      <tr className="bg-[#f3f2ed]/70 text-[#8b8980]">
        <td colSpan={4} className="select-none px-3 py-1 text-[11px]">
          @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
        </td>
      </tr>
      {hunk.lines.map((line, lineIdx) => {
        const rowClass =
          line.type === "add"
            ? "bg-[#edf5e4]/80 text-[#26410f]"
            : line.type === "remove"
              ? "bg-[#fbeceb]/80 text-[#6e1f1b]"
              : "text-[#3d3c37]";
        const sign = line.type === "add" ? "+" : line.type === "remove" ? "-" : " ";

        return (
          <tr key={lineIdx} className={rowClass}>
            <td className="w-10 select-none border-r border-[#e3e1da]/60 px-2 text-right text-[10px] text-[#8b8980]">
              {line.oldLineNumber ?? ""}
            </td>
            <td className="w-10 select-none border-r border-[#e3e1da]/60 px-2 text-right text-[10px] text-[#8b8980]">
              {line.newLineNumber ?? ""}
            </td>
            <td className="w-5 select-none px-1.5 text-center font-semibold">
              {sign}
            </td>
            <td className="whitespace-pre pr-4">{line.content || " "}</td>
          </tr>
        );
      })}
    </>
  );
}
