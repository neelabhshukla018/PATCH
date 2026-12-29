"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Check, FileCode2, RotateCcw, MessageSquare } from "lucide-react";
import { DIFF_EXAMPLES } from "@/data/diff-demo";
import { SectionHeader } from "@/components/ui/section-header";
import { PATCH_EASE, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

type ReviewState = "pending" | "approved" | "changes";

export function CodeDiffSection() {
  const [selectedId, setSelectedId] = useState(DIFF_EXAMPLES[0].id);
  const [viewMode, setViewMode] = useState<"split" | "unified">("split");
  const [reviewStates, setReviewStates] = useState<Record<string, ReviewState>>({});

  const file = DIFF_EXAMPLES.find((f) => f.id === selectedId) ?? DIFF_EXAMPLES[0];
  const currentReview = reviewStates[file.id] ?? "pending";

  const setReview = (state: ReviewState) => {
    setReviewStates((prev) => ({ ...prev, [file.id]: state }));
  };

  return (
    <section
      id="diff-viewer"
      className="relative border-t border-[#16161a] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeader
            eyebrow="Diff Review"
            title="Inspect every line before it lands."
            description="Compare original and updated code side by side. Additions stand out in restrained green, removals in muted red, and you control final approval."
          />

          <div className="inline-flex w-fit items-center rounded-lg border border-[#1e1e23] bg-[#0c0c10] p-1">
            {(["split", "unified"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={cn(
                  "rounded-md px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors",
                  viewMode === mode
                    ? "bg-[#191920] text-[#f4f4f5]"
                    : "text-[#71717a] hover:text-[#d4d4d8]"
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={viewportOnce}
          transition={{ duration: 0.55, ease: PATCH_EASE }}
          className="mt-10 overflow-hidden rounded-xl border border-[#232329] bg-[#0b0b0e]"
        >
          {/* File selector bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1e1e23] bg-[#0f0f13] px-4 py-2.5">
            <div className="flex items-center gap-1.5 overflow-x-auto patch-scroll">
              {DIFF_EXAMPLES.map((item) => {
                const isActive = item.id === file.id;
                const state = reviewStates[item.id] ?? "pending";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-[12px] transition-colors",
                      isActive
                        ? "bg-[#18181f] text-[#f4f4f5]"
                        : "text-[#71717a] hover:bg-[#131318] hover:text-[#d4d4d8]"
                    )}
                  >
                    <FileCode2
                      className={cn(
                        "h-3.5 w-3.5",
                        isActive ? "text-[#4ade80]" : "text-[#52525b]"
                      )}
                    />
                    <span>{item.path}</span>
                    {state === "approved" && (
                      <Check className="h-3 w-3 text-[#22c55e]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 font-mono text-[11.5px]">
              <span className="text-[#4ade80]">+{file.additions}</span>
              <span className="text-[#f87171]">-{file.deletions}</span>
              <span className="rounded border border-[#27272e] bg-[#141418] px-2 py-0.5 text-[10.5px] text-[#a1a1aa]">
                {file.language}
              </span>
            </div>
          </div>

          {/* Summary subbar */}
          <div className="flex flex-col justify-between gap-2 border-b border-[#1a1a1f] bg-[#0c0c10] px-4 py-2.5 text-[12.5px] text-[#a1a1aa] sm:flex-row sm:items-center">
            <span>{file.summary}</span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#52525b]">
              Simulated diff preview
            </span>
          </div>

          {/* Diff content */}
          {viewMode === "split" ? (
            <div className="overflow-x-auto patch-scroll">
              <div className="min-w-[780px] grid grid-cols-2 divide-x divide-[#1a1a1f] font-mono text-[11.5px] leading-[1.68]">
                {/* Header row */}
                <div className="border-b border-[#1a1a1f] bg-[#0d0d11] px-4 py-1.5 text-[10.5px] uppercase tracking-[0.12em] text-[#71717a]">
                  Original
                </div>
                <div className="border-b border-[#1a1a1f] bg-[#0d0d11] px-4 py-1.5 text-[10.5px] uppercase tracking-[0.12em] text-[#4ade80]">
                  Updated by PATCH
                </div>

                {file.rows.map((row, idx) => (
                  <div key={idx} className="contents">
                    {/* Left cell */}
                    <div
                      className={cn(
                        "flex px-3",
                        row.left.type === "removed" && "bg-[#f87171]/[0.08] text-[#fecaca]",
                        row.left.type === "empty" && "bg-[#09090b]",
                        row.left.type === "context" && "text-[#a1a1aa]"
                      )}
                    >
                      <span className="mr-3 w-6 shrink-0 select-none text-right text-[#3f3f46] tabular-nums">
                        {row.left.lineNo ?? ""}
                      </span>
                      <span className="mr-2 w-3 shrink-0 select-none text-[#f87171]/80">
                        {row.left.type === "removed" ? "-" : ""}
                      </span>
                      <span className="whitespace-pre">{row.left.text || " "}</span>
                    </div>

                    {/* Right cell */}
                    <div
                      className={cn(
                        "flex px-3",
                        row.right.type === "added" && "bg-[#22c55e]/[0.08] text-[#bbf7d0]",
                        row.right.type === "empty" && "bg-[#09090b]",
                        row.right.type === "context" && "text-[#a1a1aa]"
                      )}
                    >
                      <span className="mr-3 w-6 shrink-0 select-none text-right text-[#3f3f46] tabular-nums">
                        {row.right.lineNo ?? ""}
                      </span>
                      <span className="mr-2 w-3 shrink-0 select-none text-[#4ade80]">
                        {row.right.type === "added" ? "+" : ""}
                      </span>
                      <span className="whitespace-pre">{row.right.text || " "}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto patch-scroll font-mono text-[11.5px] leading-[1.7]">
              <div className="min-w-[520px] py-1">
                {file.rows.map((row, idx) => {
                  const lines: Array<{ prefix: string; text: string; type: string; no: number | null }> = [];
                  if (row.left.type === "removed") {
                    lines.push({ prefix: "-", text: row.left.text, type: "removed", no: row.left.lineNo });
                  }
                  if (row.right.type === "added") {
                    lines.push({ prefix: "+", text: row.right.text, type: "added", no: row.right.lineNo });
                  }
                  if (row.left.type === "context" && row.right.type === "context") {
                    lines.push({ prefix: " ", text: row.right.text, type: "context", no: row.right.lineNo });
                  }
                  return lines.map((l, subIdx) => (
                    <div
                      key={`${idx}-${subIdx}`}
                      className={cn(
                        "flex px-4",
                        l.type === "removed" && "bg-[#f87171]/[0.08] text-[#fecaca]",
                        l.type === "added" && "bg-[#22c55e]/[0.08] text-[#bbf7d0]",
                        l.type === "context" && "text-[#a1a1aa]"
                      )}
                    >
                      <span className="mr-4 w-6 shrink-0 select-none text-right text-[#3f3f46] tabular-nums">
                        {l.no ?? ""}
                      </span>
                      <span
                        className={cn(
                          "mr-2 w-3 shrink-0 select-none",
                          l.type === "removed" && "text-[#f87171]",
                          l.type === "added" && "text-[#4ade80]"
                        )}
                      >
                        {l.prefix}
                      </span>
                      <span className="whitespace-pre">{l.text || " "}</span>
                    </div>
                  ));
                })}
              </div>
            </div>
          )}

          {/* Review Action Bar */}
          <div className="flex flex-col items-start justify-between gap-3 border-t border-[#1e1e23] bg-[#0e0e12] px-4 py-3 sm:flex-row sm:items-center">
            <div className="font-mono text-[11.5px]">
              {currentReview === "pending" && (
                <span className="text-[#a1a1aa]">Review status: Awaiting your decision</span>
              )}
              {currentReview === "approved" && (
                <span className="inline-flex items-center gap-1.5 text-[#4ade80]">
                  <Check className="h-3.5 w-3.5" />
                  Approved for patch application
                </span>
              )}
              {currentReview === "changes" && (
                <span className="inline-flex items-center gap-1.5 text-[#fca5a5]">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Revision requested — agent awaiting feedback
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {currentReview !== "pending" && (
                <button
                  type="button"
                  onClick={() => setReview("pending")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#27272e] px-3 py-1.5 text-[12px] text-[#a1a1aa] transition-colors hover:bg-[#16161d] hover:text-[#f4f4f5]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setReview("changes")}
                className={cn(
                  "rounded-md border px-3 py-1.5 text-[12px] font-medium transition-colors",
                  currentReview === "changes"
                    ? "border-[#f87171]/40 bg-[#f87171]/10 text-[#fca5a5]"
                    : "border-[#27272e] bg-[#141418] text-[#e4e4e7] hover:bg-[#1a1a21]"
                )}
              >
                Request changes
              </button>
              <button
                type="button"
                onClick={() => setReview("approved")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                  currentReview === "approved"
                    ? "bg-[#22c55e] text-[#052e16]"
                    : "bg-[#f4f4f5] text-[#09090b] hover:bg-white"
                )}
              >
                <Check className="h-3.5 w-3.5" />
                Approve changes
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
