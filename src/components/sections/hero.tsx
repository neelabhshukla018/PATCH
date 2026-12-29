"use client";

import { motion } from "framer-motion";
import { ArrowRight, Play, Check } from "lucide-react";
import { PATCH_EASE } from "@/lib/motion";

interface HeroProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

const TRUST_ITEMS = [
  "No setup complexity.",
  "Built for developers.",
  "AI-powered engineering.",
];

export function Hero({ onOpenAuth }: HeroProps) {
  return (
    <section
      id="top"
      className="relative overflow-hidden pt-16 pb-12 sm:pt-24 sm:pb-16 lg:pt-28 lg:pb-20"
    >
      {/* Subtle architectural grid with radial fade mask */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-grid-subtle [mask-image:radial-gradient(ellipse_75%_65%_at_50%_18%,#000_40%,transparent_100%)]"
      />
      {/* Very restrained top ambient highlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-0 h-[360px] w-[720px] -translate-x-1/2 rounded-full bg-[#22c55e]/[0.045] blur-[120px]"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: PATCH_EASE }}
            className="mb-6 inline-flex items-center gap-2.5 rounded-full border border-[#1e1e23] bg-[#0e0e12]/90 px-3.5 py-1.5 font-mono text-[11px] tracking-[0.06em] text-[#a1a1aa]"
          >
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#22c55e] opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
            </span>
            <span>Your codebase. Your AI engineer.</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.06, ease: PATCH_EASE }}
            className="text-[36px] font-medium leading-[1.08] tracking-[-0.035em] text-[#f4f4f5] sm:text-5xl lg:text-[62px]"
          >
            Your codebase.
            <br />
            <span className="text-[#a1a1aa]">Understood. Improved. </span>
            <span className="text-[#f4f4f5]">Shipped.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.14, ease: PATCH_EASE }}
            className="mx-auto mt-6 max-w-2xl text-[15px] leading-[1.7] text-[#a1a1aa] sm:text-[17px]"
          >
            Meet PATCH, your AI coding workspace. Understand complex repositories,
            fix bugs, generate code, and ship changes with an AI engineer that
            works alongside you.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.22, ease: PATCH_EASE }}
            className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row"
          >
            <button
              type="button"
              onClick={() => onOpenAuth("start")}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#f4f4f5] px-6 py-3 text-sm font-medium text-[#09090b] transition-colors hover:bg-white sm:w-auto"
            >
              Start Building
              <ArrowRight className="h-4 w-4" />
            </button>
            <a
              href="#product"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[#27272e] bg-[#0e0e12] px-6 py-3 text-sm font-medium text-[#e4e4e7] transition-colors hover:border-[#3a3a44] hover:bg-[#141419] sm:w-auto"
            >
              <Play className="h-3.5 w-3.5 text-[#4ade80]" />
              Explore Demo
            </a>
          </motion.div>

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.34 }}
            className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-[13px] text-[#71717a]"
          >
            {TRUST_ITEMS.map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                {item}
              </span>
            ))}
          </motion.div>
        </div>
      </div>
    </section>
  );
}
