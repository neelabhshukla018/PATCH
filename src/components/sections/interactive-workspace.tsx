"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowUp,
  CheckCircle2,
  Circle,
  FileCode2,
  Loader2,
  Terminal,
  ChevronRight,
} from "lucide-react";
import { AGENT_STEPS, DEMO_FILES } from "@/data/workspace-demo";
import { SyntaxCodeBlock } from "@/components/ui/syntax-code";
import { MacScrollRise } from "@/components/ui/mac-window-frame";
import { cn } from "@/lib/utils";

type MobilePane = "agent" | "code" | "files" | "terminal";

export function InteractiveWorkspace() {
  const [promptInput, setPromptInput] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [selectedFilePath, setSelectedFilePath] = useState(AGENT_STEPS[0].activeFile);
  const [mobilePane, setMobilePane] = useState<MobilePane>("agent");
  const [inView, setInView] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const terminalRef = useRef<HTMLDivElement | null>(null);

  const isComplete = stepIndex >= AGENT_STEPS.length;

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
    if (!isPlaying || !inView) return;

    if (stepIndex >= AGENT_STEPS.length) {
      // Brief pause after all 5 steps complete, then loop cleanly
      const restartTimer = setTimeout(() => {
        setStepIndex(0);
        setSelectedFilePath(AGENT_STEPS[0].activeFile);
      }, 3200);
      return () => clearTimeout(restartTimer);
    }

    const timer = setTimeout(() => {
      const next = stepIndex + 1;
      setStepIndex(next);
      if (next < AGENT_STEPS.length) {
        setSelectedFilePath(AGENT_STEPS[next].activeFile);
      } else {
        setSelectedFilePath("src/lib/auth.ts");
      }
    }, 2200);

    return () => clearTimeout(timer);
  }, [isPlaying, stepIndex, inView]);

  const handleSelectStep = (idx: number) => {
    setStepIndex(idx);
    setSelectedFilePath(AGENT_STEPS[idx].activeFile);
    setIsPlaying(true);
  };

  const selectedFile = useMemo(
    () => DEMO_FILES.find((f) => f.path === selectedFilePath) ?? DEMO_FILES[0],
    [selectedFilePath]
  );

  const visibleTerminalLines = useMemo(() => {
    const count = isComplete ? AGENT_STEPS.length : Math.max(1, stepIndex + 1);
    return AGENT_STEPS.slice(0, count).flatMap((s) => s.terminalLines);
  }, [isComplete, stepIndex]);

  useEffect(() => {
    const el = terminalRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [visibleTerminalLines.length]);

  return (
    <section
      ref={sectionRef}
      id="product"
      aria-label="Interactive coding workspace demonstration"
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <MacScrollRise
          elevation="lg"
          yOffset={48}
          rotateFrom={20}
        >
          {/* Mobile / Tablet Pane Switcher */}
          <div className="grid grid-cols-4 border-b border-[#eceae2] bg-[#faf9f6] lg:hidden">
            {(
              [
                { id: "agent", label: "Agent" },
                { id: "code", label: "Editor" },
                { id: "files", label: "Files" },
                { id: "terminal", label: "Terminal" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMobilePane(tab.id)}
                className={cn(
                  "py-2.5 font-mono text-[11px] uppercase tracking-[0.08em] transition-colors",
                  mobilePane === tab.id
                    ? "border-b-2 border-[#111110] bg-white font-medium text-[#111110]"
                    : "text-[#8b8980] hover:text-[#111110]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Main 3-Column IDE Grid */}
          <div className="grid min-h-[500px] lg:grid-cols-[235px_minmax(0,1fr)_330px]">
            {/* 1. File Explorer */}
            <aside
              aria-label="Project file explorer"
              className={cn(
                "border-r border-[#c8c5b9] bg-[#faf9f6] p-3.5",
                mobilePane !== "files" && "hidden lg:block"
              )}
            >
              <div className="mb-2.5 flex items-center justify-between px-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#8b8980]">
                <span>Explorer</span>
                <span className="text-[#b6b3a8]">6 files</span>
              </div>

              <div className="space-y-0.5">
                {DEMO_FILES.map((file) => {
                  const isActive = file.path === selectedFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => {
                        setSelectedFilePath(file.path);
                        setMobilePane("code");
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left font-mono text-[12px] transition-colors",
                        isActive
                          ? "bg-white font-medium text-[#111110] shadow-[0_2px_8px_-3px_rgba(17,17,16,0.1)]"
                          : "text-[#5c5b55] hover:bg-[#f2f1ec] hover:text-[#111110]"
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <FileCode2
                          className={cn(
                            "h-3.5 w-3.5 shrink-0",
                            isActive ? "text-[#111110]" : "text-[#b6b3a8]"
                          )}
                        />
                        <span className="truncate">{file.path.replace("src/", "")}</span>
                      </span>
                      {file.status === "added" && (
                        <span className="shrink-0 rounded bg-[#ddf272]/70 px-1.5 text-[9.5px] font-semibold text-[#2b3407]">
                          A
                        </span>
                      )}
                      {file.status === "modified" && (
                        <span className="shrink-0 rounded bg-[#fac59f]/65 px-1.5 text-[9.5px] font-semibold text-[#472108]">
                          M
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-6 rounded-2xl border border-[#eceae2] bg-white p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8b8980]">
                  Patch summary
                </div>
                <div className="mt-2 flex items-center gap-3 font-mono text-[12px] font-medium">
                  <span className="text-[#2f5e10]">+85</span>
                  <span className="text-[#8f2d27]">-5</span>
                  <span className="font-normal text-[#8b8980]">5 files</span>
                </div>
              </div>
            </aside>

            {/* 2. Code Editor + Terminal */}
            <div
              className={cn(
                "flex min-w-0 flex-col bg-white",
                mobilePane !== "code" && mobilePane !== "terminal" && "hidden lg:flex"
              )}
            >
              {/* Editor Tab */}
              <div
                className={cn(
                  "flex items-center justify-between border-b border-[#c8c5b9] bg-[#f8f7f3] px-3",
                  mobilePane === "terminal" && "hidden lg:flex"
                )}
              >
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-2 border-b-2 border-[#111110] bg-white px-3.5 py-2.5 font-mono text-[12px] font-medium text-[#111110] whitespace-nowrap">
                    <FileCode2 className="h-3.5 w-3.5 text-[#5b3ec9]" />
                    {selectedFile.path}
                  </div>
                </div>
                <span className="hidden shrink-0 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#8b8980] sm:inline">
                  {selectedFile.language}
                </span>
              </div>

              {/* Code Viewport */}
              <div
                className={cn(
                  "h-[310px] overflow-auto border-b border-[#c8c5b9] py-3 no-scrollbar lg:h-[325px]",
                  mobilePane === "terminal" && "hidden lg:block"
                )}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={selectedFile.path}
                    initial={{ opacity: 0.45 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0.45 }}
                    transition={{ duration: 0.16 }}
                  >
                    <SyntaxCodeBlock
                      code={selectedFile.code}
                      highlightLines={selectedFile.highlightLines}
                    />
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Terminal Window */}
              <div
                className={cn(
                  "flex flex-1 flex-col bg-[#faf9f6]",
                  mobilePane === "code" && "hidden lg:flex"
                )}
              >
                <div className="flex items-center justify-between border-b border-[#d5d2c7] bg-[#f4f3ee] px-4 py-2">
                  <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#5c5b55]">
                    <Terminal className="h-3.5 w-3.5 text-[#111110]" />
                    Terminal
                  </div>
                  <span className="font-mono text-[10.5px] text-[#8b8980]">
                    zsh · workspace
                  </span>
                </div>
                <div
                  ref={terminalRef}
                  className="h-[225px] overflow-y-auto px-4 py-3 font-mono text-[11.5px] leading-[1.68] no-scrollbar lg:h-[240px]"
                >
                  {visibleTerminalLines.length === 0 ? (
                    <div className="flex items-center gap-1.5 text-[#8b8980]">
                      <span>$</span>
                      <span className="inline-block h-3.5 w-1.5 animate-pulse bg-[#111110]" />
                    </div>
                  ) : (
                    visibleTerminalLines.map((line, i) => (
                      <div
                        key={i}
                        className={cn(
                          "whitespace-pre-wrap break-words",
                          line.type === "cmd" && "mt-1.5 font-medium text-[#111110] first:mt-0",
                          line.type === "info" && "text-[#5c5b55]",
                          line.type === "muted" && "text-[#8b8980]",
                          line.type === "success" && "font-medium text-[#2f5e10]"
                        )}
                      >
                        {line.text}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* 3. Right Panel */}
            <aside
              aria-label="Patch prompt and activity"
              className={cn(
                "flex flex-col border-l border-[#c8c5b9] bg-[#faf9f6]",
                mobilePane !== "agent" && "hidden lg:flex"
              )}
            >
              {/* Step Timeline */}
              <div className="flex-1 space-y-1.5 overflow-y-auto p-3 no-scrollbar">
                {AGENT_STEPS.map((step, idx) => {
                  const isDone = isComplete || stepIndex > idx;
                  const isCurrent = !isComplete && stepIndex === idx;

                  return (
                    <button
                      key={step.id}
                      type="button"
                      onClick={() => handleSelectStep(idx)}
                      className={cn(
                        "group flex w-full items-start gap-2.5 rounded-2xl border px-3 py-2.5 text-left transition-all",
                        isCurrent
                          ? "border-[#c9bef7] bg-white shadow-[0_6px_18px_-10px_rgba(91,62,201,0.28)]"
                          : isDone
                          ? "border-transparent bg-white/80 hover:border-[#e6e4dc] hover:bg-white"
                          : "border-transparent opacity-55 hover:opacity-90"
                      )}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isDone ? (
                          <CheckCircle2 className="h-4 w-4 text-[#639b2d]" />
                        ) : isCurrent ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#5b3ec9]" />
                        ) : (
                          <Circle className="h-4 w-4 text-[#c2bfb4]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8b8980]">
                            {step.number}
                          </span>
                          <span className="font-mono text-[10px] text-[#8b8980]">
                            {isDone ? step.duration : isCurrent ? "running" : ""}
                          </span>
                        </div>
                        <div
                          className={cn(
                            "mt-0.5 text-[12.5px] font-medium",
                            isCurrent || isDone ? "text-[#111110]" : "text-[#5c5b55]"
                          )}
                        >
                          {step.label}
                        </div>
                        <p className="mt-1 text-[11.5px] leading-relaxed text-[#7c7a72]">
                          {step.detail}
                        </p>
                      </div>
                      <ChevronRight className="mt-1 h-3.5 w-3.5 shrink-0 text-[#b6b3a8] opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  );
                })}
              </div>

              {/* Large Square Prompt Box + Execution Status */}
              <div className="border-t border-[#eceae2] bg-[#f5f4ef] p-3">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = promptInput.trim();
                    if (!trimmed) return;
                    setPromptInput("");
                    setStepIndex(0);
                    setSelectedFilePath(AGENT_STEPS[0].activeFile);
                    setIsPlaying(true);
                  }}
                  className="flex min-h-[124px] flex-col justify-between rounded-2xl border border-[#e2e0d8] bg-white p-3.5 shadow-[0_2px_10px_-4px_rgba(17,17,16,0.08)] transition-colors focus-within:border-[#111110]/30"
                >
                  <textarea
                    rows={3}
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder="Ask Patch to edit your repo..."
                    aria-label="Enter a prompt for Patch"
                    className="w-full flex-1 resize-none bg-transparent text-[13px] leading-relaxed text-[#111110] placeholder:text-[#9c998f] focus:outline-none no-scrollbar"
                  />
                  <div className="mt-2 flex items-center justify-between pt-2 border-t border-[#f2f0e9]">
                    <span className="font-mono text-[10px] text-[#9c998f]">
                      Enter to send
                    </span>
                    <button
                      type="submit"
                      disabled={!promptInput.trim()}
                      aria-label="Send prompt"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#111110] text-white transition-all hover:bg-[#2a2a27] disabled:bg-[#e6e4dc] disabled:text-[#a29f95]"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                  </div>
                </form>
                <div className="mt-2.5 flex items-center justify-between px-1 font-mono text-[10.5px]">
                  <span className="text-[#8b8980]">Execution status</span>
                  <span
                    className={cn(
                      "font-medium",
                      isComplete ? "text-[#2f5e10]" : "text-[#111110]"
                    )}
                  >
                    {isComplete
                      ? "Completed · 2/2 passed"
                      : stepIndex === -1
                      ? "Preparing"
                      : "In progress"}
                  </span>
                </div>
              </div>
            </aside>
          </div>
        </MacScrollRise>
      </div>
    </section>
  );
}
