"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  GitPullRequest,
  Play,
  Terminal,
  Target,
  CheckCircle2,
  AudioLines,
} from "lucide-react";
import { HeroShowcaseAnimation } from "@/components/sections/hero-showcase-animation";
import { CloudShader } from "@/components/ui/cloud-shader";
import { AnimatedButton } from "@/components/ui/animated-button";
import { MacTrafficLights } from "@/components/ui/mac-window-frame";
import { PATCH_EASE } from "@/lib/motion";

interface HeroProps {
  onOpenAuth?: (mode: "start" | "signin") => void;
}

function FourPointStar({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 1.5L14.1 9.9L22.5 12L14.1 14.1L12 22.5L9.9 14.1L1.5 12L9.9 9.9L12 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

/* Circular editorial stamp badge echoing the reference top-right mark */
function CircularStamp() {
  return (
    <div
      className="relative hidden h-[88px] w-[88px] items-center justify-center lg:flex"
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" className="h-full w-full animate-spin-slow">
        <defs>
          <path
            id="patchStampPath"
            d="M 50, 50 m -36, 0 a 36,36 0 1,1 72,0 a 36,36 0 1,1 -72,0"
          />
        </defs>
        <text
          fill="#2f2e2a"
          fontSize="7.4"
          fontWeight="500"
          letterSpacing="2.2"
          className="font-sans uppercase"
        >
          <textPath href="#patchStampPath" startOffset="0%">
            • A MORE FOCUSED CODEBASE • EVERYDAY
          </textPath>
        </text>
      </svg>
      <FourPointStar className="absolute h-5 w-5 text-[#111110]" />
    </div>
  );
}

const AVATARS = [
  { name: "Marcus Kim", src: "/avatars/avatar-1.jpg" },
  { name: "Ananya Rao", src: "/avatars/avatar-2.jpg" },
  { name: "Jonah Lee", src: "/avatars/avatar-3.jpg" },
  { name: "Sora Nguyen", src: "/avatars/avatar-4.jpg" },
];

const HERO_TAGLINES = [
  { line1: "Trusted by engineers", line2: "shipping real code." },
  { line1: "Built for teams who", line2: "ship with confidence." },
  { line1: "Loved by builders", line2: "who care about craft." },
];

export function Hero({ onOpenAuth }: HeroProps) {
  const [reelOpen, setReelOpen] = useState(false);
  const [taglineIndex, setTaglineIndex] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setTaglineIndex((prev) => (prev + 1) % HERO_TAGLINES.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  const currentTagline = HERO_TAGLINES[taglineIndex];

  return (
    <section
      id="top"
      className="relative w-full overflow-hidden bg-[#faf9f6] pb-14 pt-[calc(74px+2rem)] sm:pb-20 sm:pt-[calc(74px+3rem)] lg:pt-[calc(74px+3.5rem)]"
    >
      {/* Aceternity UI Cloud Shader background spanning navbar + hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <CloudShader
          className="h-full min-h-0 w-full"
          speed={0.8}
          count={6}
          cloudColor="#fbf8f2"
          skyTopColor="#5e97d9"
          skyBottomColor="#b0d4f5"
        />
      </div>

      {/* Ultra-soft radial veil behind hero headline for crisp editorial legibility */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[660px] bg-[radial-gradient(ellipse_72%_58%_at_50%_26%,rgba(255,255,255,0.42),transparent_74%)]"
      />

      {/* Smooth atmospheric fade into the warm paper canvas below */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-b from-transparent via-[#faf9f6]/65 to-[#faf9f6]"
      />

      {/* Animated hairline connector threads behind floating cards (desktop) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 720"
        fill="none"
        className="pointer-events-none absolute left-1/2 top-[98px] hidden h-[720px] w-[1440px] -translate-x-1/2 lg:block"
      >
        <defs>
          <linearGradient id="threadPulseLeft" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.25)" />
            <stop offset="50%" stopColor="rgba(255,255,255,1)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.55)" />
          </linearGradient>
          <linearGradient id="threadPulseRight" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.25)" />
            <stop offset="50%" stopColor="rgba(255,255,255,1)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.55)" />
          </linearGradient>
        </defs>

        {/* Subtle static base threads */}
        <path
          d="M 190 270 C 205 420, 320 495, 500 505"
          stroke="rgba(255,255,255,0.34)"
          strokeWidth="1.15"
          strokeLinecap="round"
        />
        <path
          d="M 1245 335 C 1220 455, 1110 505, 945 505"
          stroke="rgba(255,255,255,0.34)"
          strokeWidth="1.15"
          strokeLinecap="round"
        />

        {/* Soft glow halo strokes (avoids expensive SVG feGaussianBlur repaints) */}
        <path
          d="M 190 270 C 205 420, 320 495, 500 505"
          pathLength={100}
          stroke="rgba(255,255,255,0.32)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="16 84"
          className="animate-thread-flow"
        />
        <path
          d="M 1245 335 C 1220 455, 1110 505, 945 505"
          pathLength={100}
          stroke="rgba(255,255,255,0.32)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="16 84"
          className="animate-thread-flow"
        />

        {/* Animated flowing light pulses along the white threads */}
        <path
          d="M 190 270 C 205 420, 320 495, 500 505"
          pathLength={100}
          stroke="url(#threadPulseLeft)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeDasharray="16 84"
          className="animate-thread-flow"
        />
        <path
          d="M 1245 335 C 1220 455, 1110 505, 945 505"
          pathLength={100}
          stroke="url(#threadPulseRight)"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeDasharray="16 84"
          className="animate-thread-flow"
        />

        {/* Secondary subtle trailing shimmer */}
        <path
          d="M 190 270 C 205 420, 320 495, 500 505"
          pathLength={100}
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1"
          strokeLinecap="round"
          strokeDasharray="4 20"
          className="animate-thread-flow-reverse"
        />
        <path
          d="M 1245 335 C 1220 455, 1110 505, 945 505"
          pathLength={100}
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1"
          strokeLinecap="round"
          strokeDasharray="4 20"
          className="animate-thread-flow-reverse"
        />
      </svg>

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Top-right rotating stamp */}
        <div className="pointer-events-none absolute right-6 top-8 z-10 hidden lg:block xl:right-12">
          <CircularStamp />
        </div>

        {/* Left floating tilted micro-card */}
        <motion.div
          initial={{ opacity: 0, y: 20, rotate: -6 }}
          animate={{ opacity: 1, y: 0, rotate: -5 }}
          transition={{ duration: 0.7, delay: 0.18, ease: PATCH_EASE }}
          whileHover={{ rotate: -2, y: -4 }}
          className="card-float absolute left-3 top-[168px] z-20 hidden w-[212px] rounded-[24px] p-5 lg:block xl:left-8"
        >
          <div className="mb-3.5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f2ed] text-[#111110]">
            <AudioLines className="h-4 w-4" />
          </div>
          <h3 className="text-[15.5px] font-semibold leading-[1.28] tracking-[-0.02em] text-[#111110]">
            Turn prompts
            <br />
            into progress.
          </h3>
          <p className="mt-2 text-[12px] leading-[1.55] text-[#7c7a72]">
            Understand, patch and ship cleaner code.
          </p>
        </motion.div>

        {/* Right floating tilted micro-card */}
        <motion.div
          initial={{ opacity: 0, y: 22, rotate: 6 }}
          animate={{ opacity: 1, y: 0, rotate: 5 }}
          transition={{ duration: 0.7, delay: 0.24, ease: PATCH_EASE }}
          whileHover={{ rotate: 2, y: -4 }}
          className="card-float absolute right-3 top-[236px] z-20 hidden w-[218px] rounded-[24px] p-5 lg:block xl:right-8"
        >
          <div className="mb-3.5 flex items-center -space-x-2">
            {AVATARS.slice(0, 3).map((a) => (
              <Image
                key={a.src}
                src={a.src}
                alt={a.name}
                width={28}
                height={28}
                className="h-7 w-7 rounded-full border-2 border-white object-cover shadow-xs"
              />
            ))}
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#f3f2ed] text-[11px] font-medium text-[#111110]">
              +
            </span>
          </div>
          <h3 className="text-[15.5px] font-semibold leading-[1.42] tracking-[-0.02em] text-[#111110]">
            <span className="box-decoration-clone rounded-[6px] bg-gradient-to-r from-[#ddf272]/90 via-[#e8f896]/95 to-[#d6ef65]/85 px-1.5 py-[1px] text-[#111110]">
              Clean diffs, anytime,
              <br />
              anywhere.
            </span>
          </h3>
          <p className="mt-2 text-[12px] leading-[1.55] text-[#7c7a72]">
            Sync context across your entire repo.
          </p>
        </motion.div>

        {/* Center editorial hero headline */}
        <div className="mx-auto max-w-3xl text-center">
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: PATCH_EASE }}
            className="font-serif text-[52px] font-normal leading-[0.98] tracking-[-0.025em] text-[#111110] sm:text-[74px] lg:text-[90px]"
          >
            A clearer codebase
            <br />
            <em className="italic">for faster shipping.</em>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: PATCH_EASE }}
            className="mx-auto mt-6 max-w-lg text-[15px] leading-[1.68] text-[#2c2b27] sm:text-[16px]"
          >
            Patch° helps you understand repositories, write focused fixes, and
            verify every diff — all in one calm workspace.
          </motion.p>

          {/* Pill CTAs */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.18, ease: PATCH_EASE }}
            className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row"
          >
            <AnimatedButton
              variant="primary"
              onClick={() => onOpenAuth?.("start")}
              className="w-full px-7 py-3.5 text-[14px] sm:w-auto"
            >
              Get Started
              <ArrowRight className="h-4 w-4 transition-transform duration-300 ease-out group-hover/anim-btn:translate-x-0.5" />
            </AnimatedButton>

            <AnimatedButton
              variant="secondary"
              onClick={() => setReelOpen(true)}
              className="w-full px-6 py-3.5 text-[14px] sm:w-auto"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#111110] text-white transition-colors duration-[500ms] group-hover/anim-btn:bg-[#faf9f6] group-hover/anim-btn:text-[#111110]">
                <Play className="ml-0.5 h-2.5 w-2.5 fill-current" />
              </span>
              Watch demo
            </AnimatedButton>
          </motion.div>
        </div>

        {/* Centerpiece floating frosted card cluster echoing Mindly's orbiting chips */}
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.25, ease: PATCH_EASE }}
          className="relative mx-auto mt-14 max-w-[780px] sm:mt-16"
        >
          {/* Soft subtle halo behind cluster */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 h-[280px] w-[92%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(201,190,247,0.22),rgba(221,242,114,0.16),transparent_72%)]"
          />

          <div className="relative flex flex-col items-center gap-4 md:grid md:grid-cols-[1fr_1.45fr_1fr] md:items-center md:gap-5">
            {/* Orbiting Chip 1: Focus (Lime accent) */}
            <motion.div
              whileHover={{ y: -4, rotate: -1 }}
              transition={{ duration: 0.25 }}
              className="card-glass w-full rounded-[22px] p-4 md:-rotate-3 md:translate-y-3"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407] shadow-[0_6px_14px_-6px_rgba(120,148,16,0.5)]">
                  <Target className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
                    Focus
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5c5b55]">
                    Deep work, smaller diffs.
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-[#faf9f6]/90 px-3 py-1.5 font-mono text-[10.5px] text-[#4f7e21]">
                <span className="truncate">tests/auth.test.ts</span>
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              </div>
            </motion.div>

            {/* Center Focal Card: Minimal macOS Prompt & Context Window */}
            <motion.div
              whileHover={{ y: -5 }}
              transition={{ duration: 0.25 }}
              className="mac-window-shadow-sm relative z-10 w-full rounded-[22px] p-5"
            >
              <div className="flex items-center justify-between border-b border-[#efede6] pb-3">
                <div className="flex items-center gap-2.5">
                  <MacTrafficLights size="sm" />
                  <span className="h-3.5 w-px bg-[#e4e2da]" />
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[#5c5b55]">
                    <Terminal className="h-3 w-3 text-[#111110]" />
                    acme-web
                  </span>
                </div>
              </div>

              <div className="mt-3.5 rounded-2xl bg-[#f5f4ef] px-3.5 py-3 font-mono text-[12px] leading-relaxed text-[#111110]">
                <span className="mr-1.5 text-[#8b8980]">›</span>
                Add session auth middleware with clean tests
              </div>

              <div className="mt-3.5 space-y-1.5 font-mono text-[11px]">
                <div className="flex items-center justify-between rounded-xl bg-[#edf7e3]/75 px-3 py-1.5 text-[#2f5e10]">
                  <span className="truncate">src/middleware.ts</span>
                  <span className="font-medium">+14 / -3</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[#f3f2ed]/80 px-3 py-1.5 text-[#5c5b55]">
                  <span className="truncate">src/lib/auth.ts</span>
                  <span className="text-[#111110]">+34</span>
                </div>
              </div>

              <a
                href="#product"
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111110] px-4 py-2 text-[12px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624]"
              >
                Open interactive workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            </motion.div>

            {/* Right Stack: Ideas (Lavender) + Plan (Peach) */}
            <div className="flex w-full flex-col gap-3.5 md:translate-y-1">
              <motion.div
                whileHover={{ y: -3, rotate: 1 }}
                transition={{ duration: 0.25 }}
                className="card-glass rounded-[22px] p-4 md:rotate-2"
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
                    Context
                  </div>
                  <p className="mt-0.5 text-[11.5px] leading-snug text-[#5c5b55]">
                    Reads your entire repo graph.
                  </p>
                </div>
              </motion.div>

              <motion.div
                whileHover={{ y: -3, rotate: -1 }}
                transition={{ duration: 0.25 }}
                className="card-glass rounded-[22px] p-4 md:-rotate-2"
              >
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fac59f] text-[#472108] shadow-[0_6px_14px_-6px_rgba(191,100,40,0.38)]">
                    <GitPullRequest className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#111110]">
                      Plan
                    </div>
                    <p className="mt-0.5 text-[11.5px] leading-snug text-[#5c5b55]">
                      Turn ideas into reviewed PRs.
                    </p>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </motion.div>

        {/* Editorial bottom corners echoing Mindly's quiet balance */}
        <div className="mt-12 flex flex-col items-start justify-between gap-6 border-t border-[#eceae2] pt-6 sm:flex-row sm:items-end lg:mt-16 lg:border-t-0 lg:pt-0">
          <div>
            <div className="mb-2 h-px w-5 bg-[#8b8980]" />
            <div className="relative min-h-[2.7rem] min-w-[180px] sm:min-h-[2.9rem]">
              <AnimatePresence mode="wait">
                <motion.p
                  key={taglineIndex}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.4, ease: PATCH_EASE }}
                  className="text-[14.5px] leading-[1.35] tracking-[-0.01em] text-[#5c5b55] sm:text-[15.5px]"
                >
                  {currentTagline.line1}
                  <br />
                  <span className="font-medium text-[#111110]">
                    {currentTagline.line2}
                  </span>
                </motion.p>
              </AnimatePresence>
            </div>
          </div>

          <div className="text-left sm:text-right">
            <FourPointStar className="mb-2 h-4 w-4 text-[#111110] sm:ml-auto" />
            <div className="mb-1.5 h-px w-5 bg-[#8b8980] sm:ml-auto" />
            <p className="text-[12.5px] leading-snug text-[#5c5b55]">
              Less chaos.
              <br />
              <span className="font-medium text-[#111110]">More clarity.</span>
            </p>
          </div>
        </div>
      </div>

      {/* Clean product walkthrough modal */}
      <AnimatePresence>
        {reelOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Patch product walkthrough"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setReelOpen(false)}
              className="absolute inset-0 bg-[#111110]/40 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.22, ease: PATCH_EASE }}
              className="relative z-10 h-[82svh] max-h-[720px] w-full max-w-5xl overflow-hidden rounded-[24px] border border-[#dfdcd3] bg-[#faf9f6] shadow-[0_32px_90px_-24px_rgba(17,17,16,0.32)]"
            >
              <HeroShowcaseAnimation onClose={() => setReelOpen(false)} />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </section>
  );
}
