"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { SectionHeader } from "@/components/ui/section-header";
import { PATCH_EASE, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface TraceEntry {
  key: string;
  value: string;
}

interface Stage {
  id: string;
  short: string;
  label: string;
  subtitle: string;
  phaseIndex: number;
  detail: string;
  artifact: string;
  trace: TraceEntry[];
}

interface Phase {
  id: string;
  numeral: string;
  name: string;
  summary: string;
  accentBg: string;
  accentInk: string;
  stageRange: [number, number];
}

const PHASES: Phase[] = [
  {
    id: "context",
    numeral: "I",
    name: "Context",
    summary: "Understand before editing",
    accentBg: "#c9bef7",
    accentInk: "#25194d",
    stageRange: [0, 1],
  },
  {
    id: "execution",
    numeral: "II",
    name: "Execution",
    summary: "Minimal scoped diffs",
    accentBg: "#fac59f",
    accentInk: "#472108",
    stageRange: [2, 3],
  },
  {
    id: "verification",
    numeral: "III",
    name: "Verification",
    summary: "Prove & approve changes",
    accentBg: "#ddf272",
    accentInk: "#2b3407",
    stageRange: [4, 5],
  },
];

const STAGES: Stage[] = [
  {
    id: "prompt",
    short: "01",
    label: "Prompt",
    subtitle: "Intent & constraints",
    phaseIndex: 0,
    detail:
      "Describe the feature, bug fix, or refactor in plain engineering language. Boundaries and invariants are captured upfront.",
    artifact: 'input: "Add session auth to protected routes"',
    trace: [
      { key: "goal", value: "Add session auth to protected routes" },
      { key: "scope", value: "src/app/api/**, src/middleware.ts" },
      { key: "constraint", value: "Preserve existing public routes" },
    ],
  },
  {
    id: "analysis",
    short: "02",
    label: "Repository Analysis",
    subtitle: "Dependency graph",
    phaseIndex: 0,
    detail:
      "Index relevant files, types, route boundaries, and test harnesses before a single line of code is proposed.",
    artifact: "graph: 42 modules · 18 edges resolved",
    trace: [
      { key: "modules", value: "42 indexed · 18 edges resolved" },
      { key: "types", value: "SessionUser, AuthContext mapped" },
      { key: "harness", value: "vitest detected in tests/" },
    ],
  },
  {
    id: "planning",
    short: "03",
    label: "Planning",
    subtitle: "Minimal patch plan",
    phaseIndex: 1,
    detail:
      "Outline the exact files to add or modify so changes stay minimal, reviewable, and strictly scoped to the task.",
    artifact: "plan: 3 new files · 2 targeted updates",
    trace: [
      { key: "create", value: "3 files (lib/auth, guard, spec)" },
      { key: "modify", value: "2 files (middleware, route.ts)" },
      { key: "risk", value: "Low · no schema migrations" },
    ],
  },
  {
    id: "changes",
    short: "04",
    label: "Code Changes",
    subtitle: "Structured diffs",
    phaseIndex: 1,
    detail:
      "Apply structured patches that follow your repository conventions, naming patterns, and TypeScript strictness.",
    artifact: "diff: +85 additions · -5 deletions",
    trace: [
      { key: "diff", value: "+85 additions · -5 deletions" },
      { key: "style", value: "Matched ESLint & module layout" },
      { key: "status", value: "Staged locally (uncommitted)" },
    ],
  },
  {
    id: "testing",
    short: "05",
    label: "Testing",
    subtitle: "Automated checks",
    phaseIndex: 2,
    detail:
      "Run relevant unit tests and type checks to catch regressions automatically before handing the patch back to you.",
    artifact: "vitest: 2 passed (2) · typecheck OK",
    trace: [
      { key: "vitest", value: "2 passed (2) · 184ms" },
      { key: "tsc", value: "0 errors across workspace" },
      { key: "lint", value: "0 warnings introduced" },
    ],
  },
  {
    id: "review",
    short: "06",
    label: "Review",
    subtitle: "Human approval gate",
    phaseIndex: 2,
    detail:
      "Inspect the side-by-side diff, request adjustments inline, and approve only the hunks you actually trust.",
    artifact: "state: ready for developer approval",
    trace: [
      { key: "hunks", value: "5 hunks ready for inspection" },
      { key: "state", value: "Awaiting developer approval" },
      { key: "safety", value: "No silent pushes or auto-apply" },
    ],
  },
];

const AUTO_CYCLE_MS = 2000;

export function WorkflowSection() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);

  useEffect(() => {
    if (isHovered) return;
    const timer = setTimeout(() => {
      setActiveIdx((prev) => (prev + 1) % STAGES.length);
    }, AUTO_CYCLE_MS);
    return () => clearTimeout(timer);
  }, [activeIdx, isHovered]);

  const activeStage = STAGES[activeIdx];
  const activePhase = PHASES[activeStage.phaseIndex];
  const railProgressWidth = `calc(${(activeIdx / STAGES.length) * 100}% + 21.5px)`;

  const selectStage = (idx: number) => {
    setActiveIdx((idx + STAGES.length) % STAGES.length);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      selectStage(activeIdx + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectStage(activeIdx - 1);
    }
  };

  return (
    <section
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
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={viewportOnce}
          transition={{ duration: 0.55, ease: PATCH_EASE }}
          onKeyDown={handleKeyDown}
          className="mt-14 sm:mt-16"
        >
          {/* Open architectural hierarchy frame */}
          <div className="border-t border-[#111110]/15 pt-6">
            {/* Hover zone: pauses auto-loop only while hovering the phase/stage hierarchy rail */}
            <div
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
            >
            {/* Tier 1: Horizontal phase brackets (desktop) */}
            <div className="hidden lg:grid lg:grid-cols-6 lg:gap-0">
              {PHASES.map((phase) => {
                const isPhaseActive = activeStage.phaseIndex === PHASES.indexOf(phase);
                return (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => selectStage(phase.stageRange[0])}
                    className="group col-span-2 flex flex-col px-3 pb-3 text-left focus-visible:outline-offset-[-2px]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-[2px] transition-opacity duration-300"
                          style={{
                            backgroundColor: isPhaseActive
                              ? phase.accentInk
                              : "#c9c6bc",
                            opacity: isPhaseActive ? 1 : 0.7,
                          }}
                        />
                        <span
                          className={cn(
                            "whitespace-nowrap font-mono text-[10.5px] uppercase tracking-[0.14em] transition-colors",
                            isPhaseActive
                              ? "font-medium text-[#111110]"
                              : "text-[#8b8980] group-hover:text-[#5c5b55]"
                          )}
                        >
                          Phase {phase.numeral} · {phase.name}
                        </span>
                      </div>
                      <span className="hidden shrink-0 whitespace-nowrap font-mono text-[10.5px] text-[#9b988e] xl:inline">
                        {phase.summary}
                      </span>
                    </div>

                    {/* Architectural bracket line spanning the 2 child stages */}
                    <div className="relative mt-2.5 flex items-end">
                      <span
                        className={cn(
                          "h-2 w-px transition-colors",
                          isPhaseActive ? "bg-[#111110]/45" : "bg-[#dcd9cf]"
                        )}
                      />
                      <span
                        className={cn(
                          "h-px flex-1 -translate-y-[7px] transition-colors",
                          isPhaseActive ? "bg-[#111110]/45" : "bg-[#dcd9cf]"
                        )}
                      />
                      <span
                        className={cn(
                          "h-2 w-px transition-colors",
                          isPhaseActive ? "bg-[#111110]/45" : "bg-[#dcd9cf]"
                        )}
                      />
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Tier 2: Horizontal stage spine + nodes */}
            <div className="relative">
              {/* Continuous horizontal hairline rail (desktop only) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-[9px] hidden h-px bg-[#e2e0d7] lg:block"
              />
              <motion.div
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-[9px] hidden h-px bg-[#111110] lg:block"
                initial={false}
                animate={{ width: railProgressWidth }}
                transition={{ duration: 0.45, ease: PATCH_EASE }}
              />

              <div
                role="tablist"
                aria-label="Workflow stages"
                className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:grid-cols-6 lg:gap-0"
              >
                {STAGES.map((stage, idx) => {
                  const isActive = idx === activeIdx;
                  const isPast = idx < activeIdx;
                  const stagePhase = PHASES[stage.phaseIndex];

                  return (
                    <button
                      key={stage.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-controls={`workflow-panel-${stage.id}`}
                      onClick={() => selectStage(idx)}
                      className={cn(
                        "group relative flex flex-col items-start text-left transition-colors focus-visible:outline-offset-2",
                        "rounded-sm pb-5 lg:px-3 lg:pb-8"
                      )}
                    >
                      {/* Node marker sitting directly on the horizontal rail */}
                      <div className="relative z-10 flex h-[19px] items-center gap-2">
                        <span
                          className={cn(
                            "flex h-[19px] w-[19px] items-center justify-center rounded-full border bg-[#faf9f6] transition-all duration-300",
                            isActive
                              ? "border-[#111110]"
                              : isPast
                              ? "border-[#111110]/70"
                              : "border-[#d4d1c7] group-hover:border-[#8b8980]"
                          )}
                        >
                          <span
                            className={cn(
                              "rounded-full transition-all duration-300",
                              isActive
                                ? "h-2.5 w-2.5"
                                : isPast
                                ? "h-1.5 w-1.5 bg-[#111110]"
                                : "h-1.5 w-1.5 bg-transparent group-hover:bg-[#b7b4aa]"
                            )}
                            style={
                              isActive
                                ? { backgroundColor: stagePhase.accentInk }
                                : undefined
                            }
                          />
                        </span>
                        <span
                          className={cn(
                            "font-mono text-[11px] tabular-nums tracking-[0.06em] lg:hidden",
                            isActive ? "font-medium text-[#111110]" : "text-[#8b8980]"
                          )}
                        >
                          {stagePhase.numeral}.{stage.short}
                        </span>
                      </div>

                      {/* Desktop stage index */}
                      <div className="mt-4 flex items-center gap-2">
                        <span
                          className={cn(
                            "hidden font-mono text-[11px] tabular-nums tracking-[0.08em] lg:inline",
                            isActive
                              ? "font-medium text-[#111110]"
                              : isPast
                              ? "text-[#5c5b55]"
                              : "text-[#9c998f]"
                          )}
                        >
                          {stage.short}
                        </span>
                        {isActive && (
                          <span
                            className="hidden h-[5px] w-[5px] rounded-full lg:inline-block"
                            style={{ backgroundColor: stagePhase.accentInk }}
                          />
                        )}
                      </div>

                      {/* Stage label */}
                      <span
                        className={cn(
                          "mt-1 text-[14.5px] leading-snug tracking-[-0.01em] transition-colors",
                          isActive
                            ? "font-semibold text-[#111110]"
                            : isPast
                            ? "font-medium text-[#3b3a36] group-hover:text-[#111110]"
                            : "font-normal text-[#78766e] group-hover:text-[#111110]"
                        )}
                      >
                        {stage.label}
                      </span>

                      {/* Subtitle for quick horizontal hierarchy scan */}
                      <span
                        className={cn(
                          "mt-0.5 text-[12px] leading-snug transition-colors",
                          isActive ? "text-[#5c5b55]" : "text-[#9c998f]"
                        )}
                      >
                        {stage.subtitle}
                      </span>

                      {/* Mobile active underline */}
                      {isActive && (
                        <motion.span
                          layoutId="workflow-mobile-underline"
                          className="absolute inset-x-0 bottom-0 h-[2px] bg-[#111110] lg:hidden"
                          transition={{ duration: 0.3, ease: PATCH_EASE }}
                        />
                      )}

                      {/* Desktop vertical connector stem + notch anchoring active stage to ledger below */}
                      {isActive && (
                        <>
                          <motion.span
                            layoutId="workflow-active-stem"
                            aria-hidden="true"
                            className="absolute bottom-0 left-[21px] hidden h-5 w-px bg-[#111110] lg:block"
                            transition={{ duration: 0.35, ease: PATCH_EASE }}
                          />
                          <motion.span
                            layoutId="workflow-active-notch"
                            aria-hidden="true"
                            className="absolute -bottom-[2px] left-[21px] z-10 hidden h-[3px] w-10 -translate-x-1/2 lg:block"
                            style={{ backgroundColor: stagePhase.accentInk }}
                            transition={{ duration: 0.35, ease: PATCH_EASE }}
                          />
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
            </div>

            {/* Tier 3: Integrated editorial detail ledger */}
            <div
              id={`workflow-panel-${activeStage.id}`}
              role="tabpanel"
              aria-live="polite"
              className="relative border-b border-t border-b-[#e2e0d7] border-t-[#111110]/20 bg-white/60 px-5 py-8 sm:px-8 sm:py-10 lg:px-10"
            >

              <AnimatePresence mode="wait">
                <motion.div
                  key={activeStage.id}
                  initial={{ opacity: 0, x: 10 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -10 }}
                  transition={{ duration: 0.26, ease: PATCH_EASE }}
                  className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-14"
                >
                  {/* Left: Editorial copy */}
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#5c5b55]">
                      <span
                        className="inline-flex items-center px-2 py-0.5 text-[10px] font-medium"
                        style={{
                          backgroundColor: activePhase.accentBg,
                          color: activePhase.accentInk,
                        }}
                      >
                        Phase {activePhase.numeral} · {activePhase.name}
                      </span>
                      <span className="text-[#c5c2b8]">/</span>
                      <span className="tabular-nums text-[#111110]">
                        Stage {activeStage.short} of 06
                      </span>
                    </div>

                    <h3 className="mt-4 font-serif text-[36px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[44px]">
                      {activeStage.label}
                    </h3>

                    <p className="mt-3.5 max-w-xl text-[15.5px] leading-[1.68] text-[#4c4b45]">
                      {activeStage.detail}
                    </p>
                  </div>

                  {/* Right: Architectural monospace trace tree */}
                  <div className="border border-[#e2e0d7] bg-[#f6f5f0]">
                    <div className="flex items-center justify-between border-b border-[#e2e0d7] px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#78766e]">
                      <span>Output trace</span>
                      <span className="normal-case tracking-normal text-[#111110]">
                        stage.{activeStage.id}
                      </span>
                    </div>

                    <div className="divide-y divide-[#eceae2] font-mono text-[12px]">
                      {activeStage.trace.map((row, rowIdx) => {
                        const isLast = rowIdx === activeStage.trace.length - 1;
                        return (
                          <div
                            key={row.key}
                            className="flex items-baseline gap-3 px-4 py-3"
                          >
                            <span
                              aria-hidden="true"
                              className="select-none text-[#b9b6ab]"
                            >
                              {isLast ? "└─" : "├─"}
                            </span>
                            <span className="w-24 shrink-0 text-[#78766e]">
                              {row.key}
                            </span>
                            <span className="min-w-0 flex-1 text-[#111110]">
                              {row.value}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    <div className="border-t border-[#e2e0d7] bg-[#efede6]/70 px-4 py-2 font-mono text-[11px] text-[#5c5b55]">
                      {activeStage.artifact}
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
