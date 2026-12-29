"use client";

import React, { useEffect, useState } from "react";
import {
  AnimatePresence,
  motion,
  MotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import {
  CheckCircle2,
  FileCode2,
  FolderOpen,
  GitCompare,
  Sparkles,
  Terminal,
} from "lucide-react";
import { PATCH_EASE } from "@/lib/motion";

interface HeroFloatingUIProps {
  parallaxX: MotionValue<number>;
  parallaxY: MotionValue<number>;
}

const AGENT_STATUSES = [
  "Indexing 142 repository files",
  "Mapping middleware dependencies",
  "Applying minimal safe diff",
  "Running 24 verification tests",
];

const FILE_ITEMS = [
  { name: "src/lib/auth.ts", badge: "A", tone: "text-[#86efac] bg-[#4ade80]/12" },
  { name: "src/middleware.ts", badge: "M", tone: "text-[#ddf272] bg-[#ddf272]/12" },
  { name: "tests/auth.test.ts", badge: "✓", tone: "text-[#a3d95e] bg-[#a3d95e]/12" },
];

export function HeroFloatingUI({ parallaxX, parallaxY }: HeroFloatingUIProps) {
  const prefersReduced = useReducedMotion();
  const [statusIdx, setStatusIdx] = useState(0);

  useEffect(() => {
    if (prefersReduced) return;
    const timer = setInterval(() => {
      setStatusIdx((prev) => (prev + 1) % AGENT_STATUSES.length);
    }, 3200);
    return () => clearInterval(timer);
  }, [prefersReduced]);

  // Subtle multi-plane depth parallax transforms
  const nearX = useTransform(parallaxX, (v) => v * 16);
  const nearY = useTransform(parallaxY, (v) => v * 12);
  const farX = useTransform(parallaxX, (v) => v * 8);
  const farY = useTransform(parallaxY, (v) => v * 7);
  const invX = useTransform(parallaxX, (v) => v * -12);
  const invY = useTransform(parallaxY, (v) => v * -9);

  const floatLoop = (yOffset: number, duration: number, delay = 0) =>
    prefersReduced
      ? undefined
      : {
          y: [0, yOffset, 0],
          transition: {
            duration,
            delay,
            repeat: Infinity,
            ease: "easeInOut" as const,
          },
        };

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 hidden lg:block"
    >
      <div className="relative mx-auto h-full max-w-[1440px]">
        {/* 1. Top-Left: Miniature Terminal */}
        <motion.div
          style={{ x: farX, y: farY }}
          className="absolute left-6 top-[16%] xl:left-10"
        >
          <motion.div
            initial={{ opacity: 0, x: -24, y: 12 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.75, delay: 0.75, ease: PATCH_EASE }}
          >
            <motion.div
              animate={floatLoop(-6, 7.2, 0.2)}
              className="hero-glass-card w-[248px] rounded-2xl p-3.5 xl:w-[264px]"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-white/20" />
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                  <span className="h-2 w-2 rounded-full bg-white/15" />
                </div>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#8d968a]">
                  <Terminal className="h-2.5 w-2.5 text-[#a3d95e]" />
                  patch-cli
                </span>
              </div>
              <div className="mt-2.5 space-y-1.5 font-mono text-[11px] leading-relaxed">
                <div className="flex items-center gap-1.5 text-[#e6ece3]">
                  <span className="text-[#a3d95e]">$</span>
                  <span className="truncate">patch run &quot;add session auth&quot;</span>
                </div>
                <div className="flex items-center gap-1.5 text-[#889485]">
                  <span className="text-[#4ade80]">→</span>
                  <span>planning 3 scoped edits...</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </motion.div>

        {/* 2. Bottom-Left: Code Diff Card */}
        <motion.div
          style={{ x: nearX, y: nearY }}
          className="absolute bottom-[15%] left-8 xl:left-16"
        >
          <motion.div
            initial={{ opacity: 0, x: -20, y: 20 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.8, delay: 0.9, ease: PATCH_EASE }}
          >
            <motion.div
              animate={floatLoop(-8, 8.4, 0.9)}
              className="hero-glass-card w-[274px] rounded-2xl p-3.5 xl:w-[298px]"
            >
              <div className="mb-2.5 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium text-[#d8e0d4]">
                  <GitCompare className="h-3 w-3 text-[#a3d95e]" />
                  src/middleware.ts
                </span>
                <span className="font-mono text-[10px]">
                  <span className="text-[#86efac]">+11</span>
                  <span className="mx-1 text-white/25">/</span>
                  <span className="text-[#f87171]">-3</span>
                </span>
              </div>
              <div className="space-y-1 overflow-hidden rounded-xl border border-white/[0.05] bg-black/35 p-2 font-mono text-[10.5px] leading-[1.45]">
                <div className="flex items-center gap-2 rounded bg-[#ef4444]/[0.11] px-1.5 py-0.5 text-[#fca5a5]/90">
                  <span className="select-none text-[#f87171]">-</span>
                  <span className="truncate">if (path.startsWith(&quot;/admin&quot;))</span>
                </div>
                <div className="flex items-center gap-2 rounded bg-[#4ade80]/[0.11] px-1.5 py-0.5 text-[#bbf7d0]">
                  <span className="select-none text-[#4ade80]">+</span>
                  <span className="truncate">const needsAuth = PROTECTED.some()</span>
                </div>
                <div className="flex items-center gap-2 rounded bg-[#4ade80]/[0.11] px-1.5 py-0.5 text-[#bbf7d0]">
                  <span className="select-none text-[#4ade80]">+</span>
                  <span className="truncate">const token = req.cookies.get()</span>
                </div>
              </div>
            </motion.div>
          </motion.div>
        </motion.div>

        {/* 3. Top-Right: AI Agent Activity Indicator */}
        <motion.div
          style={{ x: invX, y: invY }}
          className="absolute right-6 top-[18%] xl:right-12"
        >
          <motion.div
            initial={{ opacity: 0, x: 24, y: 10 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.75, delay: 0.82, ease: PATCH_EASE }}
          >
            <motion.div
              animate={floatLoop(-7, 7.8, 0.4)}
              className="hero-glass-card w-[248px] rounded-2xl p-3.5 xl:w-[264px]"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#e9efe6]">
                  <Sparkles className="h-3 w-3 text-[#ddf272]" />
                  PATCH Agent
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#4ade80]/12 px-2 py-0.5 font-mono text-[9.5px] font-medium text-[#86efac]">
                  <span className="relative flex h-1.5 w-1.5">
                    {!prefersReduced && (
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#4ade80] opacity-75" />
                    )}
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
                  </span>
                  Active
                </span>
              </div>
              <div className="mt-2.5 h-[18px] overflow-hidden">
                <AnimatePresence mode="wait">
                  <motion.p
                    key={statusIdx}
                    initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.3, ease: PATCH_EASE }}
                    className="truncate font-mono text-[10.5px] text-[#98a395]"
                  >
                    {AGENT_STATUSES[statusIdx]}
                  </motion.p>
                </AnimatePresence>
              </div>
              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <motion.div
                  animate={
                    prefersReduced
                      ? { width: "78%" }
                      : { width: ["24%", "88%", "64%", "100%"] }
                  }
                  transition={{
                    duration: 12.8,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                  className="h-full rounded-full bg-gradient-to-r from-[#4ade80]/80 to-[#ddf272]/90"
                />
              </div>
            </motion.div>
          </motion.div>
        </motion.div>

        {/* 4. Mid-Lower Right: Compact File Explorer Card */}
        <motion.div
          style={{ x: farX, y: invY }}
          className="absolute bottom-[24%] right-8 xl:right-16"
        >
          <motion.div
            initial={{ opacity: 0, x: 20, y: 18 }}
            animate={{ opacity: 1, x: 0, y: 0 }}
            transition={{ duration: 0.8, delay: 0.98, ease: PATCH_EASE }}
          >
            <motion.div
              animate={floatLoop(6, 8.8, 1.1)}
              className="hero-glass-card w-[236px] rounded-2xl p-3 xl:w-[252px]"
            >
              <div className="mb-2 flex items-center gap-1.5 border-b border-white/[0.06] pb-2 font-mono text-[10px] text-[#8d968a]">
                <FolderOpen className="h-3 w-3 text-[#a3d95e]" />
                acme-web / changed
              </div>
              <div className="space-y-1">
                {FILE_ITEMS.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between rounded-lg px-2 py-1 font-mono text-[10.5px] text-[#cfd7cc]"
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <FileCode2 className="h-3 w-3 shrink-0 text-[#7d887a]" />
                      <span className="truncate">{item.name}</span>
                    </span>
                    <span
                      className={`ml-2 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[9.5px] font-semibold ${item.tone}`}
                    >
                      {item.badge}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        </motion.div>

        {/* 5. Bottom-Right: Successful Test Status Pill */}
        <motion.div
          style={{ x: invX, y: nearY }}
          className="absolute bottom-[13%] right-[11%] xl:right-[14%]"
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.65, delay: 1.08, ease: PATCH_EASE }}
          >
            <motion.div
              animate={floatLoop(-5, 6.8, 1.5)}
              className="hero-glass-card inline-flex items-center gap-2 rounded-full px-3.5 py-2"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#4ade80]" />
              <span className="font-mono text-[11px] font-medium text-[#e6ece3]">
                24/24 tests passed
              </span>
              <span className="font-mono text-[10px] text-[#7e8a7b]">1.4s</span>
            </motion.div>
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}

/**
 * Simplified compact developer strip for mobile & tablet viewports
 * so the hero retains its product storytelling without overcrowding.
 */
export function HeroFloatingStripMobile() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.65, delay: 0.95, ease: PATCH_EASE }}
      className="mx-auto mt-10 flex max-w-md flex-wrap items-center justify-center gap-2.5 lg:hidden"
      aria-hidden="true"
    >
      <div className="hero-glass-card inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[10.5px] text-[#dce4d9]">
        <Terminal className="h-3 w-3 text-[#a3d95e]" />
        <span>$ patch run &quot;add auth&quot;</span>
      </div>
      <div className="hero-glass-card inline-flex items-center gap-2 rounded-full px-3 py-1.5 font-mono text-[10.5px] text-[#dce4d9]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" />
        <span>Agent active</span>
      </div>
      <div className="hero-glass-card inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-[10.5px] text-[#bbf7d0]">
        <CheckCircle2 className="h-3 w-3 text-[#4ade80]" />
        <span>24/24 tests passed</span>
      </div>
    </motion.div>
  );
}
