"use client";

import { useState } from "react";
import { Check, FileCode2, RotateCcw, MessageSquare } from "lucide-react";
import { DIFF_EXAMPLES } from "@/data/diff-demo";
import { SectionHeader } from "@/components/ui/section-header";
import { MacScrollRise, MacTrafficLights } from "@/components/ui/mac-window-frame";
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
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <SectionHeader
            eyebrow="Diff Review"
            title="Inspect every line before it"
            accentWord="lands."
            description="Compare original and updated code side by side. Additions read softly in sage green, removals in muted rose, and you keep final approval."
          />

          <div className="inline-flex w-fit items-center rounded-full border border-[#e6e4dc] bg-[#f2f1ec] p-1 pill-shadow">
            {(["split", "unified"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setViewMode(mode)}
                className={cn(
                  "rounded-full px-4 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] transition-all",
                  viewMode === mode
                    ? "bg-white text-[#111110] shadow-[0_2px_8px_-2px_rgba(17,17,16,0.12)]"
                    : "text-[#8b8980] hover:text-[#111110]"
                )}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        <MacScrollRise elevation="lg" yOffset={76} className="mt-10">
          {/* macOS File selector bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8e6df] bg-[#f4f3ee]/95 px-5 py-3 backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-3.5 overflow-x-auto patch-scroll">
              <MacTrafficLights />
              <div className="hidden h-4 w-px shrink-0 bg-[#dfdcd3] sm:block" />
              <div className="flex items-center gap-1.5">
              {DIFF_EXAMPLES.map((item) => {
                const isActive = item.id === file.id;
                const state = reviewStates[item.id] ?? "pending";
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      "inline-flex items-center gap-2 whitespace-nowrap rounded-full px-3.5 py-1.5 font-mono text-[12px] transition-all",
                      isActive
                        ? "bg-white font-medium text-[#111110] shadow-[0_2px_8px_-3px_rgba(17,17,16,0.12)]"
                        : "text-[#5c5b55] hover:bg-[#ebe9e1] hover:text-[#111110]"
                    )}
                  >
                    <FileCode2
                      className={cn(
                        "h-3.5 w-3.5",
                        isActive ? "text-[#5b3ec9]" : "text-[#b6b3a8]"
                      )}
                    />
                    <span>{item.path}</span>
                    {state === "approved" && (
                      <Check className="h-3 w-3 text-[#639b2d]" />
                    )}
                  </button>
                );
              })}
              </div>
            </div>

            <div className="flex items-center gap-3 font-mono text-[11.5px] font-medium">
              <span className="text-[#2f5e10]">+{file.additions}</span>
              <span className="text-[#8f2d27]">-{file.deletions}</span>
              <span className="rounded-full border border-[#e2e0d8] bg-white px-2.5 py-0.5 text-[10.5px] font-normal text-[#5c5b55]">
                {file.language}
              </span>
            </div>
          </div>

          {/* Summary subbar */}
          <div className="flex flex-col justify-between gap-2 border-b border-[#eceae2] bg-[#faf9f6] px-5 py-2.5 text-[12.5px] text-[#5c5b55] sm:flex-row sm:items-center">
            <span>{file.summary}</span>
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#8b8980]">
              Simulated diff preview
            </span>
          </div>

          {/* Diff content */}
          {viewMode === "split" ? (
            <div className="overflow-x-auto bg-white patch-scroll">
              <div className="grid min-w-[780px] grid-cols-2 divide-x divide-[#eceae2] font-mono text-[11.5px] leading-[1.72]">
                <div className="border-b border-[#eceae2] bg-[#f8f7f3] px-4 py-2 text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#8b8980]">
                  Original
                </div>
                <div className="border-b border-[#eceae2] bg-[#f8f7f3] px-4 py-2 text-[10.5px] font-medium uppercase tracking-[0.12em] text-[#2f5e10]">
                  Updated by Patch°
                </div>

                {file.rows.map((row, idx) => (
                  <div key={idx} className="contents">
                    <div
                      className={cn(
                        "flex px-3",
                        row.left.type === "removed" && "bg-[#fbeceb] text-[#8f2d27]",
                        row.left.type === "empty" && "bg-[#faf9f6]",
                        row.left.type === "context" && "text-[#5c5b55]"
                      )}
                    >
                      <span className="mr-3 w-6 shrink-0 select-none text-right text-[#b6b3a8] tabular-nums">
                        {row.left.lineNo ?? ""}
                      </span>
                      <span className="mr-2 w-3 shrink-0 select-none text-[#c85a53]">
                        {row.left.type === "removed" ? "-" : ""}
                      </span>
                      <span className="whitespace-pre">{row.left.text || " "}</span>
                    </div>

                    <div
                      className={cn(
                        "flex px-3",
                        row.right.type === "added" && "bg-[#edf7e3] text-[#2f5e10]",
                        row.right.type === "empty" && "bg-[#faf9f6]",
                        row.right.type === "context" && "text-[#5c5b55]"
                      )}
                    >
                      <span className="mr-3 w-6 shrink-0 select-none text-right text-[#b6b3a8] tabular-nums">
                        {row.right.lineNo ?? ""}
                      </span>
                      <span className="mr-2 w-3 shrink-0 select-none text-[#639b2d]">
                        {row.right.type === "added" ? "+" : ""}
                      </span>
                      <span className="whitespace-pre">{row.right.text || " "}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto bg-white patch-scroll font-mono text-[11.5px] leading-[1.72]">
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
                        l.type === "removed" && "bg-[#fbeceb] text-[#8f2d27]",
                        l.type === "added" && "bg-[#edf7e3] text-[#2f5e10]",
                        l.type === "context" && "text-[#5c5b55]"
                      )}
                    >
                      <span className="mr-4 w-6 shrink-0 select-none text-right text-[#b6b3a8] tabular-nums">
                        {l.no ?? ""}
                      </span>
                      <span
                        className={cn(
                          "mr-2 w-3 shrink-0 select-none",
                          l.type === "removed" && "text-[#c85a53]",
                          l.type === "added" && "text-[#639b2d]"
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
          <div className="flex flex-col items-start justify-between gap-3 border-t border-[#eceae2] bg-[#faf9f6] px-5 py-3.5 sm:flex-row sm:items-center">
            <div className="font-mono text-[11.5px]">
              {currentReview === "pending" && (
                <span className="text-[#5c5b55]">Review status: Awaiting your decision</span>
              )}
              {currentReview === "approved" && (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#2f5e10]">
                  <Check className="h-3.5 w-3.5" />
                  Approved for patch application
                </span>
              )}
              {currentReview === "changes" && (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#8f2d27]">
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
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e0d8] bg-white px-3.5 py-1.5 text-[12px] text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setReview("changes")}
                className={cn(
                  "rounded-full border px-4 py-1.5 text-[12px] font-medium transition-colors",
                  currentReview === "changes"
                    ? "border-[#f2c8c5] bg-[#fbeceb] text-[#8f2d27]"
                    : "border-[#e2e0d8] bg-white text-[#111110] hover:bg-[#f3f2ed]"
                )}
              >
                Request changes
              </button>
              <button
                type="button"
                onClick={() => setReview("approved")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[12px] font-medium transition-colors",
                  currentReview === "approved"
                    ? "bg-[#ddf272] text-[#2b3407]"
                    : "bg-[#111110] text-[#faf9f6] hover:bg-[#262624]"
                )}
              >
                <Check className="h-3.5 w-3.5" />
                Approve changes
              </button>
            </div>
          </div>
        </MacScrollRise>
      </div>
    </section>
  );
}
