"use client";

import React, { useRef, useState } from "react";
import { motion } from "framer-motion";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

export interface GlassFolderSheet {
  name: string;
  meta?: string;
}

export interface GlassFolderProps {
  className?: string;
  /** Subtle tint palette for the folder tab, inner glow & peeking sheets */
  accent?: "lime" | "lavender" | "sky";
  /** Optional small label shown on the top-left folder tab */
  tabContent?: React.ReactNode;
  /** Optional action control placed in the top-right corner */
  tabAction?: React.ReactNode;
  /** Up to 3 peeking inner document sheets that fan up on hover */
  sheets?: GlassFolderSheet[];
  /** Entrance stagger delay in seconds */
  appearDelay?: number;
  /** Main content rendered inside the frosted glass front pocket */
  children: React.ReactNode;
}

const ACCENT_STYLES: Record<
  NonNullable<GlassFolderProps["accent"]>,
  {
    backTint: string;
    tabBg: string;
    sheetTint: string;
    glow: string;
    rim: string;
  }
> = {
  lime: {
    backTint:
      "linear-gradient(155deg, rgba(221,242,114,0.42) 0%, rgba(255,255,255,0.28) 55%, rgba(210,235,140,0.28) 100%)",
    tabBg: "rgba(221, 242, 114, 0.58)",
    sheetTint: "rgba(248, 253, 224, 0.92)",
    glow: "rgba(221, 242, 114, 0.30)",
    rim: "rgba(255, 255, 255, 0.88)",
  },
  lavender: {
    backTint:
      "linear-gradient(155deg, rgba(201,190,247,0.48) 0%, rgba(255,255,255,0.28) 55%, rgba(190,178,242,0.32) 100%)",
    tabBg: "rgba(201, 190, 247, 0.62)",
    sheetTint: "rgba(244, 241, 254, 0.92)",
    glow: "rgba(201, 190, 247, 0.32)",
    rim: "rgba(255, 255, 255, 0.90)",
  },
  sky: {
    backTint:
      "linear-gradient(155deg, rgba(162,202,240,0.46) 0%, rgba(255,255,255,0.30) 55%, rgba(180,214,245,0.30) 100%)",
    tabBg: "rgba(226, 238, 250, 0.68)",
    sheetTint: "rgba(245, 250, 255, 0.92)",
    glow: "rgba(142, 186, 230, 0.28)",
    rim: "rgba(255, 255, 255, 0.90)",
  },
};

export function GlassFolder({
  className,
  accent = "sky",
  tabContent,
  tabAction,
  sheets = [],
  appearDelay = 0,
  children,
}: GlassFolderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const [pointer, setPointer] = useState<{ x: number; y: number }>({
    x: 50,
    y: 50,
  });

  const palette = ACCENT_STYLES[accent];
  const visibleSheets = sheets.slice(0, 3);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setPointer({ x: px * 100, y: py * 100 });
    setTilt({
      rx: (0.5 - py) * 7,
      ry: (px - 0.5) * 9,
    });
  };

  const handleMouseEnter = () => setHovered(true);
  const handleMouseLeave = () => {
    setHovered(false);
    setTilt({ rx: 0, ry: 0 });
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 24, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.93, y: -8 }}
      transition={{
        duration: 0.48,
        delay: appearDelay,
        ease: PATCH_EASE,
        layout: { duration: 0.28, ease: PATCH_EASE },
      }}
      style={{ perspective: 1100 }}
      className={cn("relative pt-6", className)}
    >
      <div
        ref={containerRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onMouseMove={handleMouseMove}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(${hovered ? -6 : 0}px)`,
          transformStyle: "preserve-3d",
          transition: hovered
            ? "transform 120ms ease-out"
            : "transform 420ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
        className="group relative flex h-full flex-col"
      >
        {/* Top-left folder tab silhouette */}
        <div className="pointer-events-none relative z-10 flex items-end justify-between pl-0 pr-2">
          <div
            style={{
              background: palette.tabBg,
              boxShadow: `inset 0 1px 0 ${palette.rim}, 0 -1px 0 rgba(255,255,255,0.45)`,
            }}
            className="pointer-events-auto inline-flex h-[28px] max-w-[78%] items-center gap-1.5 rounded-t-[14px] border border-b-0 border-white/60 px-3.5 text-[11px] font-medium backdrop-blur-md"
          >
            {tabContent}
          </div>

          {tabAction ? (
            <div className="pointer-events-auto -mb-1">{tabAction}</div>
          ) : null}
        </div>

        {/* Folder body container */}
        <div className="relative flex-1">
          {/* Back frosted plate */}
          <div
            aria-hidden="true"
            style={{ background: palette.backTint }}
            className="absolute inset-0 rounded-[22px] rounded-tl-none border border-white/55 shadow-[0_24px_48px_-22px_rgba(17,24,39,0.28),0_4px_12px_-4px_rgba(17,24,39,0.12)] backdrop-blur-md"
          />

          {/* Peeking layered file sheets inside the folder that fan up on hover */}
          {visibleSheets.length > 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-4 top-0 z-10 h-14"
            >
              {visibleSheets.map((sheet, idx) => {
                const count = visibleSheets.length;
                const spread = idx - (count - 1) / 2;
                const baseY = -6 + idx * 3;
                const hoverY = -28 - (count - 1 - idx) * 6;
                const hoverRotate = spread * 4.2;
                const hoverX = spread * 12;

                return (
                  <div
                    key={`${sheet.name}-${idx}`}
                    style={{
                      background:
                        idx === count - 1
                          ? "rgba(255, 255, 255, 0.94)"
                          : palette.sheetTint,
                      transform: hovered
                        ? `translate3d(${hoverX}px, ${hoverY}px, 0) rotate(${hoverRotate}deg)`
                        : `translate3d(${spread * 3}px, ${baseY}px, 0) rotate(${spread * 1.1}deg)`,
                      transition:
                        "transform 460ms cubic-bezier(0.22, 1, 0.36, 1)",
                      transitionDelay: hovered ? `${idx * 35}ms` : "0ms",
                    }}
                    className="absolute inset-x-0 top-0 flex h-[54px] flex-col justify-start rounded-t-[13px] border border-white/90 px-3 pt-2 shadow-[0_6px_16px_-8px_rgba(17,24,39,0.2)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[10px] font-medium text-[#1f2937]/80">
                        {sheet.name}
                      </span>
                      {sheet.meta ? (
                        <span className="shrink-0 font-mono text-[9px] text-[#64748b]">
                          {sheet.meta}
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Front milk-glass flap pocket */}
          <div
            style={{
              background:
                "linear-gradient(165deg, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.62) 48%, rgba(250,249,246,0.74) 100%)",
              boxShadow: `inset 0 1.5px 0 ${palette.rim}, inset 0 -1px 0 rgba(255,255,255,0.35), 0 18px 36px -20px rgba(17,24,39,0.26)`,
            }}
            className="relative z-20 flex h-full flex-col justify-between overflow-hidden rounded-[22px] rounded-tl-[16px] border border-white/75 p-5 backdrop-blur-xl transition-shadow duration-300 group-hover:border-white/95 group-hover:shadow-[0_28px_54px_-22px_rgba(17,24,39,0.32)]"
          >
            {/* Cursor-tracking glass specular sheen */}
            <div
              aria-hidden="true"
              style={{
                background: `radial-gradient(280px circle at ${pointer.x}% ${pointer.y}%, ${palette.glow}, rgba(255,255,255,0.28) 38%, transparent 72%)`,
              }}
              className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            />

            {/* Subtle top glass lip highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent opacity-90"
            />

            <div className="relative z-10 flex h-full flex-col justify-between">
              {children}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default GlassFolder;
