"use client";

import { motion } from "framer-motion";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  accentWord?: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
}

export function SectionHeader({
  eyebrow,
  title,
  accentWord,
  description,
  align = "left",
  className,
}: SectionHeaderProps) {
  return (
    <motion.div
      variants={fadeUpVariant}
      initial="hidden"
      whileInView="visible"
      viewport={viewportOnce}
      className={cn(
        "max-w-2xl",
        align === "center" && "mx-auto text-center",
        className
      )}
    >
      <div
        className={cn(
          "mb-5 inline-flex items-center gap-2 rounded-full border border-[#e6e4dc] bg-white px-3.5 py-1 text-[11px] font-medium uppercase tracking-[0.14em] text-[#5c5b55] pill-shadow",
          align === "center" && "justify-center"
        )}
      >
        <svg viewBox="0 0 16 16" className="h-3 w-3 text-[#111110]" aria-hidden="true">
          <path
            d="M8 1L9.5 6.5L15 8L9.5 9.5L8 15L6.5 9.5L1 8L6.5 6.5L8 1Z"
            fill="currentColor"
          />
        </svg>
        {eyebrow}
      </div>
      <h2 className="font-serif text-4xl font-normal tracking-[-0.02em] text-[#111110] sm:text-5xl lg:text-[54px] lg:leading-[1.05]">
        {title}
        {accentWord && (
          <>
            {" "}
            <em className="italic">{accentWord}</em>
          </>
        )}
      </h2>
      {description && (
        <p className="mt-4 text-[15px] leading-[1.7] text-[#5c5b55] sm:text-[16px]">
          {description}
        </p>
      )}
    </motion.div>
  );
}
