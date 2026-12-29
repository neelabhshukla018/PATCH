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
  titleComponent?: React.ReactNode;
  rotateFrom?: number;
}

/**
 * Inspired by 21st.dev's ContainerScrollAnimation:
 * Gives macOS coding screens a silky 3D perspective tilt (rotateX 20deg -> 0deg),
 * gentle scale settle, vertical lift, and deep layered shadows as you scroll.
 */
export function MacScrollRise({
  children,
  className,
  elevation = "lg",
  yOffset = 40,
  titleComponent,
  rotateFrom = 20,
}: MacScrollRiseProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start end", "center 52%"],
  });

  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 78,
    damping: 24,
    mass: 0.9,
  });

  // Exact 3D container-scroll tilt: tilted back in perspective, smoothly flattening upright
  const rotateX = useTransform(smoothProgress, [0, 1], [rotateFrom, 0]);
  const scale = useTransform(smoothProgress, [0, 1], [0.94, 1]);
  const y = useTransform(smoothProgress, [0, 1], [yOffset, 0]);
  const titleY = useTransform(smoothProgress, [0, 1], [0, -32]);
  const glowOpacity = useTransform(smoothProgress, [0, 1], [0.2, 0.85]);
  const glowScale = useTransform(smoothProgress, [0, 1], [0.9, 1.02]);

  if (prefersReducedMotion) {
    return (
      <div className={cn("relative", className)}>
        {titleComponent && <div className="mb-10">{titleComponent}</div>}
        <div
          className={cn(
            "overflow-hidden rounded-[22px] border-[3px] border-[#e6e4dc] bg-[#f4f3ee] p-1.5 sm:p-2",
            elevation === "lg" ? "mac-window-shadow" : "mac-window-shadow-sm"
          )}
        >
          <div className="overflow-hidden rounded-[16px] bg-white">{children}</div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      className={cn("relative", className)}
      style={{ perspective: "1000px" }}
    >
      {titleComponent && (
        <motion.div
          style={{ translateY: titleY }}
          className="mb-10 sm:mb-12 will-change-transform"
        >
          {titleComponent}
        </motion.div>
      )}

      <div className="relative" style={{ perspective: "1100px" }}>
        {/* Deep grounded 3D ambient shadow beneath the tilted screen */}
        <motion.div
          aria-hidden="true"
          style={{
            opacity: glowOpacity,
            scale: glowScale,
          }}
          className="pointer-events-none absolute -inset-x-6 -bottom-10 top-12 rounded-[42px] bg-[radial-gradient(ellipse_78%_58%_at_50%_72%,rgba(17,17,16,0.18),transparent_72%)] blur-3xl"
        />

        {/* Tilting macOS bezel + screen */}
        <motion.div
          style={{
            rotateX,
            scale,
            y,
            transformStyle: "preserve-3d",
            transformOrigin: "center top",
          }}
          className={cn(
            "relative overflow-hidden rounded-[24px] border-[3px] border-[#e6e4dc]/90 bg-[#eae8e1]/65 p-1.5 backdrop-blur-sm will-change-transform sm:p-2",
            elevation === "lg" ? "mac-window-shadow" : "mac-window-shadow-sm"
          )}
        >
          <div className="overflow-hidden rounded-[17px] border border-[#e8e6df]/80 bg-white">
            {children}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
