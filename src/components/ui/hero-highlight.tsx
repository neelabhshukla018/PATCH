"use client";

import React from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
} from "framer-motion";
import { cn } from "@/lib/utils";
import { PATCH_EASE } from "@/lib/motion";

interface HeroHighlightProps {
  children: React.ReactNode;
  className?: string;
  containerClassName?: string;
  /** Optional shared motion values so parent parallax stays unified */
  onPointerMove?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * Aceternity-inspired HeroHighlight adapted for PATCH's dark charcoal
 * and restrained green identity.
 */
export function HeroHighlight({
  children,
  className,
  containerClassName,
  onPointerMove,
}: HeroHighlightProps) {
  const prefersReduced = useReducedMotion();
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const { currentTarget, clientX, clientY } = e;
    if (!currentTarget) return;
    const { left, top } = currentTarget.getBoundingClientRect();
    mouseX.set(clientX - left);
    mouseY.set(clientY - top);
    onPointerMove?.(e);
  }

  const maskImage = useMotionTemplate`radial-gradient(280px circle at ${mouseX}px ${mouseY}px, black 0%, transparent 100%)`;
  const ambientMask = useMotionTemplate`radial-gradient(460px circle at ${mouseX}px ${mouseY}px, rgba(163, 217, 94, 0.08) 0%, transparent 70%)`;

  return (
    <div
      className={cn(
        "group relative flex w-full items-center justify-center overflow-hidden bg-[#090b09]",
        containerClassName
      )}
      onMouseMove={prefersReduced ? undefined : handleMouseMove}
    >
      {/* Base subtle dot matrix */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-dot-patch-base opacity-70"
      />

      {/* Interactive green dot-matrix spotlight revealed on hover */}
      {!prefersReduced && (
        <>
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-patch-active opacity-0 transition-opacity duration-500 group-hover:opacity-100"
            style={{
              WebkitMaskImage: maskImage,
              maskImage,
            }}
          />
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
            style={{
              background: ambientMask,
            }}
          />
        </>
      )}

      <div className={cn("relative z-20 w-full", className)}>{children}</div>
    </div>
  );
}

interface HighlightProps {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  duration?: number;
  variant?: "lime" | "emerald";
}

/**
 * Animated inline text highlight inspired by Aceternity UI's Highlight
 * component, featuring a sweeping gradient fill and a subtle glowing stroke.
 */
export function Highlight({
  children,
  className,
  delay = 0.65,
  duration = 0.95,
  variant = "lime",
}: HighlightProps) {
  const prefersReduced = useReducedMotion();

  const gradientClass =
    variant === "lime"
      ? "from-[#d4f268]/26 via-[#a3d95e]/20 to-[#4ade80]/16"
      : "from-[#34d399]/26 via-[#4ade80]/18 to-[#ddf272]/18";

  const strokeClass =
    variant === "lime"
      ? "from-transparent via-[#ddf272]/85 to-[#7ee787]/60"
      : "from-transparent via-[#4ade80]/80 to-[#ddf272]/65";

  const glowClass =
    variant === "lime"
      ? "shadow-[0_0_24px_-6px_rgba(221,242,114,0.35)]"
      : "shadow-[0_0_24px_-6px_rgba(74,222,128,0.32)]";

  return (
    <motion.span
      initial={
        prefersReduced
          ? { backgroundSize: "100% 100%", y: 0 }
          : { backgroundSize: "0% 100%", y: 4 }
      }
      animate={{ backgroundSize: "100% 100%", y: 0 }}
      transition={{
        backgroundSize: { duration, ease: PATCH_EASE, delay },
        y: { duration: 0.6, ease: PATCH_EASE, delay },
      }}
      style={{
        backgroundRepeat: "no-repeat",
        backgroundPosition: "left center",
        display: "inline",
      }}
      className={cn(
        "relative inline-block rounded-[10px] bg-gradient-to-r px-2.5 pb-[0.06em] pt-[0.02em] text-[#f4f7f1]",
        gradientClass,
        className
      )}
    >
      {/* Subtle inner luminous border sweep */}
      <motion.span
        aria-hidden="true"
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.5, delay: delay + duration * 0.45 }}
        className={cn(
          "pointer-events-none absolute inset-0 rounded-[10px] border border-[#b9e66f]/25",
          glowClass
        )}
      />

      {/* Animated bottom glowing stroke */}
      <motion.span
        aria-hidden="true"
        initial={prefersReduced ? { scaleX: 1, opacity: 1 } : { scaleX: 0, opacity: 0 }}
        animate={{ scaleX: 1, opacity: 1 }}
        transition={{
          duration: duration * 0.85,
          delay: delay + 0.08,
          ease: PATCH_EASE,
        }}
        style={{ transformOrigin: "left center" }}
        className={cn(
          "pointer-events-none absolute inset-x-1.5 -bottom-[2px] h-[2px] rounded-full bg-gradient-to-r",
          strokeClass
        )}
      />

      <span className="relative z-10">{children}</span>
    </motion.span>
  );
}
