"use client";

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import { motion, useSpring, useMotionValue, useTransform } from "framer-motion";
import { ChevronsLeftRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CompareSliderProps {
  firstContent?: ReactNode;
  secondContent?: ReactNode;
  firstLabel?: string;
  secondLabel?: string;
  initialSliderPercentage?: number;
  slideMode?: "hover" | "drag";
  showHandlebar?: boolean;
  className?: string;
}

export function CompareSlider({
  firstContent,
  secondContent,
  firstLabel = "",
  secondLabel = "",
  initialSliderPercentage = 50,
  slideMode = "drag",
  showHandlebar = true,
  className,
}: CompareSliderProps) {
  const [percent, setPercent] = useState(initialSliderPercentage);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastXRef = useRef<number | null>(null);
  const velocityRef = useRef(0);
  const decayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Subtle fluid curve bend driven by horizontal drag/hover velocity
  const rawBend = useMotionValue(0);
  const bend = useSpring(rawBend, { stiffness: 260, damping: 24, mass: 0.5 });

  // Build SVG path for a gently bending vertical divider line
  const dividerPath = useTransform(bend, (b) => {
    const clamped = Math.max(-28, Math.min(28, b));
    return `M 50 0 Q ${50 + clamped} 50 50 100`;
  });

  // Subtle horizontal chromatic split offset when moving fast
  const splitOffset = useTransform(bend, (b) => {
    const clamped = Math.max(-6, Math.min(6, b * 0.18));
    return `${clamped}px`;
  });

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (!rect.width) return;

      const x = clientX - rect.left;
      const nextPercent = Math.max(2, Math.min(98, (x / rect.width) * 100));

      if (lastXRef.current !== null) {
        const dx = clientX - lastXRef.current;
        velocityRef.current = dx;
        rawBend.set(Math.max(-26, Math.min(26, -dx * 1.15)));
      }
      lastXRef.current = clientX;
      setPercent(nextPercent);

      if (decayTimerRef.current) clearTimeout(decayTimerRef.current);
      decayTimerRef.current = setTimeout(() => {
        rawBend.set(0);
        lastXRef.current = null;
      }, 60);
    },
    [rawBend],
  );

  useEffect(() => {
    return () => {
      if (decayTimerRef.current) clearTimeout(decayTimerRef.current);
    };
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDragging(true);
      lastXRef.current = e.clientX;
      updateFromClientX(e.clientX);
    },
    [updateFromClientX],
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (slideMode === "hover" || isDragging) {
        updateFromClientX(e.clientX);
      }
    },
    [slideMode, isDragging, updateFromClientX],
  );

  const handlePointerUp = useCallback(() => {
    setIsDragging(false);
    lastXRef.current = null;
    rawBend.set(0);
  }, [rawBend]);

  const handlePointerLeave = useCallback(() => {
    setIsHovered(false);
    if (!isDragging) {
      lastXRef.current = null;
      rawBend.set(0);
      if (slideMode === "hover") {
        setPercent(initialSliderPercentage);
      }
    }
  }, [isDragging, slideMode, initialSliderPercentage, rawBend]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 10 : 4;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        setPercent((p) => Math.max(2, p - step));
        rawBend.set(12);
        setTimeout(() => rawBend.set(0), 120);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        setPercent((p) => Math.min(98, p + step));
        rawBend.set(-12);
        setTimeout(() => rawBend.set(0), 120);
      } else if (e.key === "Home") {
        e.preventDefault();
        setPercent(2);
      } else if (e.key === "End") {
        e.preventDefault();
        setPercent(98);
      }
    },
    [rawBend],
  );

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Compare before and after"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(percent)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={handlePointerLeave}
      onKeyDown={handleKeyDown}
      className={cn(
        "group relative w-full select-none overflow-hidden rounded-[32px] border border-[#e8e6df] bg-white shadow-[0_24px_60px_-28px_rgba(17,17,16,0.14),0_2px_8px_-2px_rgba(17,17,16,0.03)] touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/25",
        slideMode === "drag"
          ? isDragging
            ? "cursor-grabbing"
            : "cursor-grab"
          : "cursor-col-resize",
        className,
      )}
    >
      {/* Second (Right / After) base layer */}
      <div className="relative h-full w-full">
        {secondContent}
        {secondLabel && (
          <span className="pointer-events-none absolute right-5 top-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#d8e8c8] bg-[#edf7e3]/90 px-3 py-1 font-mono text-[11px] font-medium text-[#2f5e10] backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[#4d8c1f]" />
            {secondLabel}
          </span>
        )}
      </div>

      {/* First (Left / Before) clipped layer with subtle motion offset */}
      <motion.div
        className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        style={{
          clipPath: `inset(0 ${100 - percent}% 0 0)`,
        }}
      >
        <motion.div className="h-full w-full" style={{ x: splitOffset }}>
          {firstContent}
        </motion.div>
        {firstLabel && (
          <span className="pointer-events-none absolute left-5 top-5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#e9c8c5] bg-[#fbeceb]/90 px-3 py-1 font-mono text-[11px] font-medium text-[#8f2d27] backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-[#c94a42]" />
            {firstLabel}
          </span>
        )}
      </motion.div>

      {/* Bending divider line + soft ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 z-30 w-24 -translate-x-1/2"
        style={{ left: `${percent}%` }}
      >
        {/* Subtle edge light wash */}
        <div
          className={cn(
            "absolute inset-y-0 left-1/2 w-16 -translate-x-1/2 bg-[radial-gradient(ellipse_at_center,rgba(201,190,247,0.32),transparent_70%)] transition-opacity duration-200",
            isDragging || isHovered ? "opacity-100" : "opacity-55",
          )}
        />

        {/* Flexible SVG divider curve */}
        <svg
          className="h-full w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          fill="none"
        >
          <motion.path
            d={dividerPath}
            stroke="rgba(17,17,16,0.18)"
            strokeWidth="4"
            vectorEffect="non-scaling-stroke"
          />
          <motion.path
            d={dividerPath}
            stroke="#111110"
            strokeWidth="1.75"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {/* Handlebar */}
        {showHandlebar && (
          <motion.div
            animate={{
              scale: isDragging ? 1.12 : isHovered ? 1.05 : 1,
            }}
            transition={{ type: "spring", stiffness: 360, damping: 24 }}
            className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#111110]/12 bg-white text-[#111110] shadow-[0_8px_24px_-6px_rgba(17,17,16,0.22),0_1px_0_rgba(255,255,255,0.9)_inset]"
          >
            <ChevronsLeftRight className="h-4 w-4 text-[#111110]" />
          </motion.div>
        )}
      </div>
    </div>
  );
}

export default CompareSlider;
