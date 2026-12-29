"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from "framer-motion";
import { cn } from "@/lib/utils";

interface MacTrafficLightsProps {
  size?: "sm" | "md";
  className?: string;
}

export function MacTrafficLights({ size = "md", className }: MacTrafficLightsProps) {
  const dot = size === "sm" ? "h-2.5 w-2.5" : "h-3 w-3";
  return (
    <div
      className={cn("flex shrink-0 items-center", size === "sm" ? "gap-1.5" : "gap-2", className)}
      aria-hidden="true"
    >
      <span
        className={cn(
          dot,
          "rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.14)]"
        )}
      />
      <span
        className={cn(
          dot,
          "rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.14)]"
        )}
      />
      <span
        className={cn(
          dot,
          "rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.14)]"
        )}
      />
    </div>
  );
}

interface MacScrollRiseProps {
  children: React.ReactNode;
  className?: string;
  elevation?: "lg" | "sm";
  yOffset?: number;
}

/**
 * Wraps a macOS-styled coding screen so it smoothly rises off the page
 * with parallax momentum and deep floating shadow as the user scrolls.
 */
export function MacScrollRise({
  children,
  className,
  elevation = "lg",
  yOffset = 72,
}: MacScrollRiseProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "center 58%"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 90,
    damping: 26,
    mass: 0.9,
  });

  const y = useTransform(smoothProgress, [0, 1], [yOffset, 0]);
  const scale = useTransform(smoothProgress, [0, 1], [0.955, 1]);
  const opacity = useTransform(smoothProgress, [0, 0.32, 1], [0.35, 0.85, 1]);
  const glowOpacity = useTransform(smoothProgress, [0, 1], [0.15, 0.7]);
  const glowScale = useTransform(smoothProgress, [0, 1], [0.88, 1]);

  if (prefersReducedMotion) {
    return (
      <div
        className={cn(
          "overflow-hidden rounded-[22px]",
          elevation === "lg" ? "mac-window-shadow" : "mac-window-shadow-sm",
          className
        )}
      >
        {children}
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      {/* Grounded ambient glow beneath the elevated window */}
      <motion.div
        aria-hidden="true"
        style={{
          opacity: glowOpacity,
          scale: glowScale,
        }}
        className="pointer-events-none absolute -inset-x-4 -bottom-6 top-10 rounded-[36px] bg-[radial-gradient(ellipse_75%_60%_at_50%_75%,rgba(17,17,16,0.14),transparent_72%)] blur-2xl"
      />

      <motion.div
        style={{ y, scale, opacity }}
        className={cn(
          "relative overflow-hidden rounded-[22px] will-change-transform",
          elevation === "lg" ? "mac-window-shadow" : "mac-window-shadow-sm",
          className
        )}
      >
        {children}
      </motion.div>
    </div>
  );
}
