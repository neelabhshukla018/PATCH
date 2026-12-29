"use client";

import React from "react";
import {
  motion,
  MotionValue,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { PATCH_EASE } from "@/lib/motion";

interface HeroEnvironmentProps {
  parallaxX: MotionValue<number>;
  parallaxY: MotionValue<number>;
}

const PARTICLES = [
  { id: 1, left: "8%", top: "22%", size: 2.5, delay: 0.1, duration: 9, mobile: true },
  { id: 2, left: "16%", top: "68%", size: 2, delay: 1.2, duration: 11, mobile: false },
  { id: 3, left: "24%", top: "38%", size: 3, delay: 0.5, duration: 8.5, mobile: true },
  { id: 4, left: "34%", top: "18%", size: 2, delay: 2.0, duration: 10.5, mobile: false },
  { id: 5, left: "46%", top: "78%", size: 2.5, delay: 1.6, duration: 12, mobile: true },
  { id: 6, left: "58%", top: "14%", size: 2, delay: 0.8, duration: 9.5, mobile: false },
  { id: 7, left: "66%", top: "54%", size: 3, delay: 2.4, duration: 11.5, mobile: true },
  { id: 8, left: "76%", top: "28%", size: 2, delay: 0.3, duration: 10, mobile: true },
  { id: 9, left: "84%", top: "72%", size: 2.5, delay: 1.9, duration: 13, mobile: false },
  { id: 10, left: "91%", top: "42%", size: 2, delay: 1.1, duration: 9, mobile: true },
  { id: 11, left: "42%", top: "28%", size: 1.5, delay: 2.7, duration: 12.5, mobile: false },
  { id: 12, left: "71%", top: "82%", size: 2, delay: 0.6, duration: 10.8, mobile: false },
];

export function HeroEnvironment({ parallaxX, parallaxY }: HeroEnvironmentProps) {
  const prefersReduced = useReducedMotion();

  const farX = useTransform(parallaxX, (v) => v * -10);
  const farY = useTransform(parallaxY, (v) => v * -8);
  const midX = useTransform(parallaxX, (v) => v * -20);
  const midY = useTransform(parallaxY, (v) => v * -14);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Layer 1: Atmospheric radial illumination (beats 1 of entrance sequence) */}
      <motion.div
        initial={{ opacity: prefersReduced ? 1 : 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 1.2, ease: PATCH_EASE }}
        style={{ x: farX, y: farY }}
        className="absolute inset-0"
      >
        {/* Top-center soft charcoal/emerald crown light */}
        <div className="absolute left-1/2 top-[-18%] h-[680px] w-[1100px] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(134,197,94,0.13)_0%,rgba(45,84,42,0.08)_38%,transparent_72%)] blur-[60px]" />

        {/* Subtle secondary lime accent glow behind right side */}
        <div className="hero-drift-slow absolute right-[-8%] top-[18%] h-[420px] w-[520px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(221,242,114,0.065)_0%,rgba(52,110,60,0.04)_48%,transparent_74%)] blur-[72px]" />

        {/* Subtle left deep forest counterweight */}
        <div className="hero-drift-reverse absolute bottom-[12%] left-[-10%] h-[460px] w-[540px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(74,222,128,0.07)_0%,rgba(26,56,34,0.05)_50%,transparent_75%)] blur-[76px]" />
      </motion.div>

      {/* Layer 2: Subtle animated architectural grid */}
      <motion.div
        initial={{ opacity: prefersReduced ? 0.55 : 0 }}
        animate={{ opacity: 0.55 }}
        transition={{ duration: 1.1, delay: 0.1, ease: PATCH_EASE }}
        className="hero-grid-lines absolute inset-0"
        style={{
          maskImage:
            "radial-gradient(ellipse 82% 72% at 50% 44%, black 22%, transparent 88%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 82% 72% at 50% 44%, black 22%, transparent 88%)",
        }}
      />

      {/* Layer 3: Animated vector connection paths & subtle light pulses (desktop+) */}
      <motion.svg
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        initial={{ opacity: prefersReduced ? 0.65 : 0 }}
        animate={{ opacity: 0.65 }}
        transition={{ duration: 1.2, delay: 0.3, ease: PATCH_EASE }}
        style={{ x: midX, y: midY }}
        className="absolute inset-0 hidden h-full w-full md:block"
      >
        <defs>
          <linearGradient id="patchTrailA" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgba(163,217,94,0)" />
            <stop offset="50%" stopColor="rgba(221,242,114,0.55)" />
            <stop offset="100%" stopColor="rgba(74,222,128,0)" />
          </linearGradient>
          <linearGradient id="patchTrailB" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(74,222,128,0)" />
            <stop offset="50%" stopColor="rgba(126,231,135,0.45)" />
            <stop offset="100%" stopColor="rgba(221,242,114,0)" />
          </linearGradient>
        </defs>

        {/* Subtle static structural graph lines */}
        <path
          d="M 110 210 L 340 210 L 420 290 L 610 290"
          stroke="rgba(255,255,255,0.055)"
          strokeWidth="1"
        />
        <path
          d="M 1330 250 L 1120 250 L 1030 340 L 850 340"
          stroke="rgba(255,255,255,0.055)"
          strokeWidth="1"
        />
        <path
          d="M 180 650 L 390 650 L 470 570 L 660 570"
          stroke="rgba(255,255,255,0.045)"
          strokeWidth="1"
        />
        <path
          d="M 1260 610 L 1040 610 L 960 530 L 800 530"
          stroke="rgba(255,255,255,0.045)"
          strokeWidth="1"
        />

        {/* Connection nodes */}
        {[
          [340, 210],
          [420, 290],
          [1120, 250],
          [1030, 340],
          [390, 650],
          [1040, 610],
        ].map(([cx, cy], idx) => (
          <g key={idx}>
            <circle
              cx={cx}
              cy={cy}
              r="3"
              fill="rgba(163,217,94,0.4)"
            />
            <circle
              cx={cx}
              cy={cy}
              r="7"
              fill="rgba(163,217,94,0.08)"
            />
          </g>
        ))}

        {/* Moving light trails along circuit paths */}
        {!prefersReduced && (
          <>
            <path
              d="M 110 210 L 340 210 L 420 290 L 610 290"
              stroke="url(#patchTrailA)"
              strokeWidth="1.5"
              strokeDasharray="110 520"
              className="hero-trail-a"
            />
            <path
              d="M 1330 250 L 1120 250 L 1030 340 L 850 340"
              stroke="url(#patchTrailB)"
              strokeWidth="1.5"
              strokeDasharray="120 560"
              className="hero-trail-b"
            />
            <path
              d="M 180 650 L 390 650 L 470 570 L 660 570"
              stroke="url(#patchTrailA)"
              strokeWidth="1.25"
              strokeDasharray="95 540"
              className="hero-trail-c"
            />
          </>
        )}
      </motion.svg>

      {/* Layer 4: Subtle horizontal light beams gliding across viewport */}
      {!prefersReduced && (
        <>
          <div className="hero-beam-horizontal top-[31%]" />
          <div className="hero-beam-horizontal hero-beam-delayed top-[67%]" />
        </>
      )}

      {/* Layer 5: Fine floating atmospheric particles */}
      <div className="absolute inset-0">
        {PARTICLES.map((p) => (
          <motion.span
            key={p.id}
            initial={{ opacity: 0, y: 8 }}
            animate={
              prefersReduced
                ? { opacity: 0.35, y: 0 }
                : {
                    opacity: [0.15, 0.55, 0.18],
                    y: [0, -18, 0],
                    x: [0, p.id % 2 === 0 ? 8 : -8, 0],
                  }
            }
            transition={
              prefersReduced
                ? { duration: 0.6, delay: p.delay }
                : {
                    duration: p.duration,
                    delay: p.delay,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }
            }
            style={{
              left: p.left,
              top: p.top,
              width: p.size,
              height: p.size,
            }}
            className={
              p.mobile
                ? "absolute rounded-full bg-[#c9eb86] shadow-[0_0_8px_rgba(185,230,111,0.55)]"
                : "absolute hidden rounded-full bg-[#9ce69e] shadow-[0_0_8px_rgba(126,231,135,0.45)] sm:block"
            }
          />
        ))}
      </div>

      {/* Layer 6: Ultra-subtle tactile film noise texture */}
      <div className="hero-noise absolute inset-0 opacity-[0.032]" />

      {/* Layer 7: Smooth bottom fade bridging dark hero into light InteractiveWorkspace (#faf9f6) */}
      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent via-[#090b09]/70 to-[#090b09]" />
      <div className="absolute inset-x-0 bottom-0 h-[1px] bg-gradient-to-r from-transparent via-[#a3d95e]/25 to-transparent" />
    </div>
  );
}
