"use client";

import { useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

export type StatusPillTone =
  | "ready"
  | "success"
  | "blocked"
  | "failure"
  | "running"
  | "warning"
  | "info"
  | "terminated"
  | "neutral";

interface StatusPillProps {
  label: string;
  tone?: StatusPillTone;
  className?: string;
  onClick?: () => void;
  title?: string;
}

const TONE_STYLES: Record<
  StatusPillTone,
  {
    shell: string;
    shimmer: string;
  }
> = {
  ready: {
    shell:
      "border-[#cfe3b9] bg-[#f7fbf2] text-[#2e5210] hover:border-[#9ec479] hover:bg-[#edf5e4]",
    shimmer: "via-[#ddf272]/45",
  },
  success: {
    shell:
      "border-[#cfe3b9] bg-[#f7fbf2] text-[#2e5210] hover:border-[#9ec479] hover:bg-[#edf5e4]",
    shimmer: "via-[#ddf272]/45",
  },
  blocked: {
    shell:
      "border-[#e3d2cf] bg-[#fbf8f7] text-[#6d2420] hover:border-[#c89f9a] hover:bg-[#f7eeec]",
    shimmer: "via-[#e8b4ae]/40",
  },
  failure: {
    shell:
      "border-[#e3d2cf] bg-[#fbf8f7] text-[#6d2420] hover:border-[#c89f9a] hover:bg-[#f7eeec]",
    shimmer: "via-[#e8b4ae]/40",
  },
  running: {
    shell:
      "border-[#e6d7b3] bg-[#fcfaf4] text-[#6e4b00] hover:border-[#cbb074] hover:bg-[#f8f1df]",
    shimmer: "via-[#f7df9d]/50",
  },
  warning: {
    shell:
      "border-[#e6d7b3] bg-[#fcfaf4] text-[#6e4b00] hover:border-[#cbb074] hover:bg-[#f8f1df]",
    shimmer: "via-[#f7df9d]/50",
  },
  info: {
    shell:
      "border-[#ccd8f3] bg-[#f6f9ff] text-[#22418a] hover:border-[#9eb7ea] hover:bg-[#edf3ff]",
    shimmer: "via-[#c4d7fb]/50",
  },
  terminated: {
    shell:
      "border-[#d8d5cb] bg-[#f7f6f2] text-[#3d3c37] hover:border-[#b7b3a6] hover:bg-[#efede6]",
    shimmer: "via-white/60",
  },
  neutral: {
    shell:
      "border-[#e0ded6] bg-[#faf9f6] text-[#4a4942] hover:border-[#c8c5ba] hover:bg-[#f3f2ed]",
    shimmer: "via-white/60",
  },
};

export function mapToneToPillTone(
  tone: "neutral" | "info" | "warn" | "success" | "danger"
): StatusPillTone {
  switch (tone) {
    case "success":
      return "ready";
    case "danger":
      return "blocked";
    case "warn":
      return "running";
    case "info":
      return "info";
    default:
      return "neutral";
  }
}

export function StatusPill({
  label,
  tone = "neutral",
  className,
  onClick,
  title,
}: StatusPillProps) {
  const shouldReduceMotion = useReducedMotion();
  const styles = TONE_STYLES[tone];

  const baseClass = cn(
    "group/pill relative inline-flex shrink-0 items-center justify-center overflow-hidden whitespace-nowrap rounded-none border px-2.5 py-1 font-mono text-[10.5px] font-medium tracking-[0.04em] transition-all duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]",
    onClick ? "cursor-pointer active:scale-[0.97]" : "cursor-default",
    styles.shell,
    className
  );

  const content = (
    <>
      {!shouldReduceMotion && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent to-transparent transition-transform duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover/pill:translate-x-full",
            styles.shimmer
          )}
        />
      )}
      <span className="relative z-10">{label}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title}
        className={baseClass}
      >
        {content}
      </button>
    );
  }

  return (
    <span title={title} className={baseClass}>
      {content}
    </span>
  );
}
