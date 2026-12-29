"use client";

import { motion } from "framer-motion";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface SectionHeaderProps {
  eyebrow?: string;
  title: string;
  accentWord?: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
}

export function SectionHeader({
  title,
  accentWord,
  description,
  align = "center",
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
