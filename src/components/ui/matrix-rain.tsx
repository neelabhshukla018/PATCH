"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface MatrixRainProps {
  className?: string;
  color?: string;
  headColor?: string;
  backgroundColor?: string;
  fontSize?: number;
  speed?: number;
  charset?: string;
}

const DEFAULT_CHARSET =
  "01アイウエオカキクケコサシスセソタチツテトナニヌネノ{}[]<>/+-=*";

export function MatrixRain({
  className,
  color = "#4f7e21",
  headColor = "#1f2912",
  backgroundColor = "rgba(250, 249, 246, 0.12)",
  fontSize = 14,
  speed = 1,
  charset = DEFAULT_CHARSET,
}: MatrixRainProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let animationFrameId = 0;
    let width = 0;
    let height = 0;
    let columns = 0;
    let drops: number[] = [];
    let lastTime = 0;
    const frameInterval = 52 / Math.max(0.25, speed);

    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      columns = Math.max(1, Math.floor(width / fontSize));
      drops = Array.from({ length: columns }, () =>
        Math.floor(Math.random() * (height / fontSize))
      );

      // Clear to warm canvas background on resize
      ctx.fillStyle = "#faf9f6";
      ctx.fillRect(0, 0, width, height);
    };

    const drawFrame = () => {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, width, height);

      ctx.font = `500 ${fontSize}px var(--font-geist-mono), ui-monospace, SFMono-Regular, monospace`;
      ctx.textBaseline = "top";

      for (let i = 0; i < columns; i++) {
        const char = charset.charAt(Math.floor(Math.random() * charset.length));
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        // Subtle brighter leading glyph
        ctx.fillStyle = Math.random() > 0.85 ? headColor : color;
        ctx.fillText(char, x, y);

        if (y > height && Math.random() > 0.965) {
          drops[i] = 0;
        }
        drops[i] += 1;
      }
    };

    resize();

    if (prefersReducedMotion) {
      // Draw a few static frames so reduced-motion users still see subtle texture
      for (let i = 0; i < 18; i++) drawFrame();
    } else {
      const loop = (time: number) => {
        if (time - lastTime >= frameInterval) {
          drawFrame();
          lastTime = time;
        }
        animationFrameId = window.requestAnimationFrame(loop);
      };
      animationFrameId = window.requestAnimationFrame(loop);
    }

    const observer = new ResizeObserver(resize);
    if (canvas.parentElement) {
      observer.observe(canvas.parentElement);
    }

    return () => {
      window.cancelAnimationFrame(animationFrameId);
      observer.disconnect();
    };
  }, [backgroundColor, charset, color, fontSize, headColor, speed]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 h-full w-full",
        className
      )}
    />
  );
}
