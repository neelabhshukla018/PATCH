"use client";

import React, { useEffect, useId, useRef } from "react";
import Image from "next/image";
import { gsap } from "gsap";
import { cn } from "@/lib/utils";

export interface DecayCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  imageSrc?: string;
  borderRadius?: number;
  accentColor?: string;
  elevated?: boolean;
  displacementScale?: number;
  baseScale?: number;
}

const lerp = (a: number, b: number, n: number) => (1 - n) * a + n * b;

const map = (x: number, a: number, b: number, c: number, d: number) =>
  ((x - a) * (d - c)) / (b - a) + c;

export function DecayCard({
  children,
  className = "",
  contentClassName = "",
  imageSrc = "/images/crushed-paper.jpg",
  borderRadius = 26,
  accentColor = "#a78bfa",
  elevated = false,
  displacementScale = 64,
  baseScale = 22,
  style,
  ...props
}: DecayCardProps) {
  const reactId = useId();
  const filterId = `decay-filter-${reactId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const rootRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const turbulenceRef = useRef<SVGFETurbulenceElement>(null);
  const displacementRef = useRef<SVGFEDisplacementMapElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const surface = surfaceRef.current;
    const displacement = displacementRef.current;
    const turbulence = turbulenceRef.current;
    if (!root || !surface || !displacement) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (prefersReducedMotion) return;

    let rafId = 0;
    let isHovered = false;
    let pointer = { x: 0.5, y: 0.5 };
    let lastPointer = { x: 0.5, y: 0.5 };

    const state = {
      x: 0,
      y: 0,
      rz: 0,
      scale: baseScale,
      freq: 0.024,
    };

    const getPointerNormalized = (e: MouseEvent) => {
      const rect = root.getBoundingClientRect();
      return {
        x: (e.clientX - rect.left) / Math.max(rect.width, 1),
        y: (e.clientY - rect.top) / Math.max(rect.height, 1),
      };
    };

    const handleMouseEnter = (e: MouseEvent) => {
      isHovered = true;
      const p = getPointerNormalized(e);
      pointer = p;
      lastPointer = p;
    };

    const handleMouseMove = (e: MouseEvent) => {
      pointer = getPointerNormalized(e);
    };

    const handleMouseLeave = () => {
      isHovered = false;
      pointer = { x: 0.5, y: 0.5 };
    };

    const render = () => {
      const targetX = isHovered ? map(pointer.x, 0, 1, -10, 10) : 0;
      const targetY = isHovered ? map(pointer.y, 0, 1, -10, 10) : 0;
      const targetRz = isHovered ? map(pointer.x, 0, 1, -1.6, 1.6) : 0;

      state.x = lerp(state.x, targetX, 0.12);
      state.y = lerp(state.y, targetY, 0.12);
      state.rz = lerp(state.rz, targetRz, 0.12);

      // Compute local cursor velocity for authentic DecayCard distortion burst
      const dx = (pointer.x - lastPointer.x) * 320;
      const dy = (pointer.y - lastPointer.y) * 320;
      const distance = Math.hypot(dx, dy);
      lastPointer.x = lerp(lastPointer.x, pointer.x, 0.18);
      lastPointer.y = lerp(lastPointer.y, pointer.y, 0.18);

      const targetScale = isHovered
        ? Math.min(
          displacementScale,
          map(distance, 0, 90, Math.max(baseScale + 8, 28), displacementScale)
        )
        : baseScale;
      state.scale = lerp(state.scale, targetScale, isHovered ? 0.18 : 0.08);

      const targetFreq = isHovered
        ? map(Math.min(distance, 100), 0, 100, 0.024, 0.038)
        : 0.024;
      state.freq = lerp(state.freq, targetFreq, 0.12);

      gsap.set(surface, {
        x: state.x,
        y: state.y,
        rotateZ: state.rz,
      });

      displacement.setAttribute("scale", state.scale.toFixed(2));
      if (turbulence) {
        turbulence.setAttribute(
          "baseFrequency",
          `${state.freq.toFixed(4)} ${(state.freq * 1.15).toFixed(4)}`
        );
      }

      rafId = requestAnimationFrame(render);
    };

    root.addEventListener("mouseenter", handleMouseEnter);
    root.addEventListener("mousemove", handleMouseMove);
    root.addEventListener("mouseleave", handleMouseLeave);
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      root.removeEventListener("mouseenter", handleMouseEnter);
      root.removeEventListener("mousemove", handleMouseMove);
      root.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [baseScale, displacementScale]);

  const cssVars = {
    "--card-radius": `${borderRadius}px`,
    "--corner-accent": accentColor,
    ...style,
  } as React.CSSProperties;

  return (
    <div
      ref={rootRef}
      className={cn(
        "border-glow-card decay-card-shell",
        elevated && "border-glow-card-elevated",
        className
      )}
      style={cssVars}
      {...props}
    >
      {/* Hidden SVG turbulence + displacement filter for the React Bits DecayCard effect */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute h-0 w-0 overflow-hidden"
        width="0"
        height="0"
      >
        <defs>
          <filter
            id={filterId}
            x="-25%"
            y="-25%"
            width="150%"
            height="150%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              ref={turbulenceRef}
              type="turbulence"
              baseFrequency="0.024 0.026"
              numOctaves="3"
              seed="4"
              stitchTiles="stitch"
              result="turbulence"
            />
            <feDisplacementMap
              ref={displacementRef}
              in="SourceGraphic"
              in2="turbulence"
              scale={baseScale}
              xChannelSelector="R"
              yChannelSelector="G"
              result="displaced"
            />
          </filter>
        </defs>
      </svg>

      {/* Single stable L-shape highlight along the top-left corner */}
      <div aria-hidden="true" className="border-glow-corner-light" />

      {/* Clipped old crushed-paper surface that warps with the DecayCard filter */}
      <div
        aria-hidden="true"
        className="decay-paper-surface pointer-events-none absolute inset-0 overflow-hidden border border-[#111110]/[0.07] bg-[#f4efe3]"
        style={{ borderRadius: `${borderRadius}px` }}
      >
        <div
          ref={surfaceRef}
          className="absolute -inset-6 will-change-transform"
          style={{ filter: `url(#${filterId})` }}
        >
          <Image
            src={imageSrc}
            alt=""
            fill
            sizes="(max-width: 768px) 100vw, 33vw"
            className="object-cover opacity-90"
            draggable={false}
          />
          {/* Subtle warm parchment vignette so edges feel like aged paper */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at 50% 42%, rgba(255,252,245,0.42) 0%, rgba(235,226,208,0.28) 70%, rgba(206,193,168,0.34) 100%)",
            }}
          />
        </div>
        {/* Fine paper fiber grain overlay */}
        <div className="decay-paper-grain pointer-events-none absolute inset-0" />
      </div>

      {/* Crisp foreground text content */}
      <div className={cn("relative z-10 h-full", contentClassName)}>
        {children}
      </div>
    </div>
  );
}
