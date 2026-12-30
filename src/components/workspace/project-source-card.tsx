"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { PATCH_EASE } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface ProjectSourceCardProps {
  icon: React.ReactNode;
  iconBgClass: string;
  title: string;
  description: string;
  accessNote: string;
  actionLabel: string;
  onAction: () => void;
  delay?: number;
  badge?: string;
}

export function ProjectSourceCard({
  icon,
  iconBgClass,
  title,
  description,
  accessNote,
  actionLabel,
  onAction,
  delay = 0,
  badge,
}: ProjectSourceCardProps) {
  const [coords, setCoords] = useState<{ x: number; y: number } | null>(null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay, ease: PATCH_EASE }}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setCoords({ x: e.clientX - rect.left, y: e.clientY - rect.top });
      }}
      onMouseLeave={() => setCoords(null)}
      className="group relative flex h-full flex-col justify-between overflow-hidden rounded-[22px] border border-[#e8e6df] bg-white p-6 transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[#d5d2c8] hover:shadow-[0_18px_40px_-24px_rgba(17,17,16,0.16),0_2px_6px_-2px_rgba(17,17,16,0.04)]"
    >
      {/* Subtle Aceternity-inspired warm spotlight sheen on hover */}
      {coords && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          style={{
            background: `radial-gradient(280px circle at ${coords.x}px ${coords.y}px, rgba(221, 242, 114, 0.14), transparent 70%)`,
          }}
        />
      )}

      <div className="relative z-10 flex flex-1 flex-col">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div
            className={cn(
              "inline-flex h-11 w-11 items-center justify-center rounded-2xl transition-transform duration-300 ease-out group-hover:scale-[1.04]",
              iconBgClass
            )}
          >
            {icon}
          </div>
          {badge && (
            <span className="rounded-full border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.06em] text-[#5c5b55]">
              {badge}
            </span>
          )}
        </div>

        <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#111110]">
          {title}
        </h2>
        <p className="mt-2 text-[14px] leading-[1.6] text-[#5c5b55]">
          {description}
        </p>
        <p className="mt-3 text-[12px] leading-relaxed text-[#8b8980]">
          {accessNote}
        </p>
      </div>

      <div className="relative z-10 mt-6 pt-1">
        <button
          type="button"
          onClick={onAction}
          className="inline-flex w-full items-center justify-between rounded-full border border-[#e4e2da] bg-[#faf9f6] px-4 py-2.5 text-[13px] font-medium text-[#111110] transition-all duration-200 hover:border-[#111110] hover:bg-[#111110] hover:text-[#faf9f6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
        >
          <span>{actionLabel}</span>
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
        </button>
      </div>
    </motion.div>
  );
}
