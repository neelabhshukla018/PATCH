"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  MessageSquareText,
  FolderSearch,
  ListChecks,
  FileDiff,
  FlaskConical,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { PATCH_EASE, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

const STAGES = [
  {
    id: "prompt",
    label: "Prompt",
    short: "01",
    icon: MessageSquareText,
    detail: "Describe the feature, bug fix, or refactor in plain engineering language.",
    artifact: 'input: "Add session auth to protected routes"',
  },
  {
    id: "analysis",
    label: "Repository Analysis",
    short: "02",
    icon: FolderSearch,
    detail: "Index relevant files, types, route boundaries, and test harnesses before editing.",
    artifact: "graph: 42 modules · 18 edges resolved",
  },
  {
    id: "planning",
    label: "Planning",
    short: "03",
    icon: ListChecks,
    detail: "Outline the exact files to add or modify so changes stay minimal and scoped.",
    artifact: "plan: 3 new files · 2 targeted updates",
  },
  {
    id: "changes",
    label: "Code Changes",
    short: "04",
    icon: FileDiff,
    detail: "Apply structured patches matching your repository conventions and TypeScript types.",
    artifact: "diff: +85 additions · -5 deletions",
  },
  {
    id: "testing",
    label: "Testing",
    short: "05",
    icon: FlaskConical,
    detail: "Run relevant unit tests and checks to catch regressions before handoff.",
    artifact: "vitest: 2 passed (2) · typecheck OK",
  },
  {
    id: "review",
    label: "Review",
    short: "06",
    icon: CheckCircle2,
    detail: "Inspect the side-by-side diff, leave feedback, and approve only what you trust.",
    artifact: "state: ready for developer approval",
  },
];

export function WorkflowSection() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [autoCycle, setAutoCycle] = useState(true);
  const [inView, setInView] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry?.isIntersecting ?? false),
      { threshold: 0.1 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!autoCycle || !inView) return;
    const timer = setInterval(() => {
      setActiveIdx((prev) => (prev + 1) % STAGES.length);
    }, 2600);
    return () => clearInterval(timer);
  }, [autoCycle, inView]);

  const activeStage = STAGES[activeIdx];

  return (
    <section
      ref={sectionRef}
      id="workflow"
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          title="A predictable loop built around"
          accentWord="engineering judgment."
          description="Every task follows the same transparent pipeline from initial prompt through final human review."
          align="center"
        />

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={viewportOnce}
          transition={{ duration: 0.55, ease: PATCH_EASE }}
          className="mt-14"
        >
          {/* Connected node strip */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {STAGES.map((stage, idx) => {
              const Icon = stage.icon;
              const isActive = idx === activeIdx;
              const isPast = idx < activeIdx;

              return (
                <div key={stage.id} className="relative flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoCycle(false);
                      setActiveIdx(idx);
                    }}
                    className={cn(
                      "group relative flex w-full flex-col items-start rounded-2xl border p-4 text-left transition-all duration-300",
                      isActive
                        ? "border-[#111110]/20 bg-white shadow-[0_14px_34px_-16px_rgba(17,17,16,0.16)]"
                        : isPast
                        ? "border-[#e6e4dc] bg-white/80"
                        : "border-[#eceae2] bg-[#f5f4ef]/70 hover:bg-white"
                    )}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={cn(
                          "font-mono text-[10.5px] font-medium tracking-[0.1em]",
                          isActive ? "text-[#111110]" : "text-[#8b8980]"
                        )}
                      >
                        {stage.short}
                      </span>
                      <span
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-lg transition-colors",
                          isActive
                            ? "bg-[#ddf272] text-[#2b3407]"
                            : isPast
                            ? "bg-[#f3f2ed] text-[#5c5b55]"
                            : "bg-transparent text-[#b6b3a8] group-hover:text-[#5c5b55]"
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <div
                      className={cn(
                        "mt-3 text-[13.5px] font-medium leading-snug",
                        isActive ? "text-[#111110]" : "text-[#5c5b55]"
                      )}
                    >
                      {stage.label}
                    </div>
                    {isActive && (
                      <motion.div
                        layoutId="workflow-active-bar"
                        className="absolute inset-x-4 bottom-0 h-[2px] rounded-full bg-[#111110]"
                        transition={{ duration: 0.35, ease: PATCH_EASE }}
                      />
                    )}
                  </button>

                  {idx < STAGES.length - 1 && (
                    <ArrowRight
                      aria-hidden="true"
                      className="hidden h-3.5 w-3.5 shrink-0 text-[#c2bfb4] lg:-mx-1.5 lg:z-10 lg:block"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Active stage detail panel */}
          <div className="card-float mt-6 flex flex-col justify-between gap-4 rounded-[22px] px-6 py-5 sm:flex-row sm:items-center">
            <div>
              <div className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#5b3ec9]">
                Stage {activeStage.short} · {activeStage.label}
              </div>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-[#3b3a36]">
                {activeStage.detail}
              </p>
            </div>
            <div className="shrink-0 rounded-full border border-[#e6e4dc] bg-[#faf9f6] px-4 py-2 font-mono text-[11.5px] text-[#5c5b55]">
              {activeStage.artifact}
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
