"use client";

import { motion } from "framer-motion";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  eyebrow: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
}

export function SectionHeader({
  eyebrow,
  title,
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
          "mb-4 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-[#4ade80]",
          align === "center" && "justify-center"
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
        {eyebrow}
      </div>
      <h2 className="text-3xl font-medium tracking-[-0.03em] text-[#f4f4f5] sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
        {title}
      </h2>
      {description && (
        <p className="mt-4 text-[15px] leading-[1.68] text-[#a1a1aa] sm:text-base">
          {description}
        </p>
      )}
    </motion.div>
  );
}
