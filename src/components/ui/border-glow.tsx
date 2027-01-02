"use client";

import React from "react";
import { cn } from "@/lib/utils";

export interface BorderGlowProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Content rendered inside the card wrapper. */
  children: React.ReactNode;
  /** Additional CSS classes for the outer wrapper. */
  className?: string;
  /** Additional CSS classes for the inner content container. */
  contentClassName?: string;
  /** Background color of the card surface. */
  backgroundColor?: string;
  /** Corner radius of the card container in pixels. */
  borderRadius?: number;
  /** Accent colors; uses the first color for the stable top-left L-corner highlight. */
  colors?: [string, string, string] | string[];
  /** Kept for API compatibility. */
  glowColor?: string;
  glowRadius?: number;
  glowIntensity?: number;
  tilt3D?: boolean;
  edgeSensitivity?: number;
  coneSpread?: number;
  animated?: boolean;
  maxTilt?: number;
}

const DEFAULT_COLOR = "#a78bfa";

export function BorderGlow({
  children,
  className = "",
  contentClassName = "",
  backgroundColor = "#ffffff",
  borderRadius = 26,
  colors,
  style,
  /* eslint-disable @typescript-eslint/no-unused-vars */
  glowColor: _glowColor,
  glowRadius: _glowRadius,
  glowIntensity: _glowIntensity,
  tilt3D: _tilt3D,
  edgeSensitivity: _edgeSensitivity,
  coneSpread: _coneSpread,
  animated: _animated,
  maxTilt: _maxTilt,
  /* eslint-enable @typescript-eslint/no-unused-vars */
  ...props
}: BorderGlowProps) {
  const accent = colors?.[0] ?? DEFAULT_COLOR;

  const cssVars = {
    "--bg-card": backgroundColor,
    "--card-radius": `${borderRadius}px`,
    "--corner-accent": accent,
    ...style,
  } as React.CSSProperties;

  return (
    <div
      className={cn("border-glow-card", className)}
      style={cssVars}
      {...props}
    >
      {/* Single stable L-shape highlight along the top-left corner */}
      <div aria-hidden="true" className="border-glow-corner-light" />

      {/* Solid white card surface */}
      <div className={cn("border-glow-content", contentClassName)}>{children}</div>
    </div>
  );
}
