"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";

interface FinalCtaProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

export function FinalCta({ onOpenAuth }: FinalCtaProps) {
  return (
    <section className="relative border-t border-[#16161a] py-24 sm:py-32">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <motion.div
          variants={fadeUpVariant}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="relative overflow-hidden rounded-2xl border border-[#23232a] bg-[#0c0c10] px-6 py-16 text-center sm:px-12 sm:py-20"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-subtle opacity-45 [mask-image:radial-gradient(ellipse_60%_60%_at_50%_50%,#000_25%,transparent_100%)]"
          />

          <div className="relative">
            <h2 className="text-3xl font-medium tracking-[-0.03em] text-[#f4f4f5] sm:text-5xl sm:leading-[1.1]">
              Stop fighting your codebase.
              <br />
              <span className="text-[#4ade80]">Start building.</span>
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-[15px] leading-[1.68] text-[#a1a1aa] sm:text-base">
              Bring repository understanding, structured patches, and clear diff
              reviews into one focused developer workspace.
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => onOpenAuth("start")}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#f4f4f5] px-6 py-3 text-sm font-medium text-[#09090b] transition-colors hover:bg-white sm:w-auto"
              >
                Get Started
                <ArrowRight className="h-4 w-4" />
              </button>
              <a
                href="#product"
                className="inline-flex w-full items-center justify-center rounded-lg border border-[#27272e] bg-[#121216] px-6 py-3 text-sm font-medium text-[#e4e4e7] transition-colors hover:border-[#3a3a44] hover:bg-[#18181f] sm:w-auto"
              >
                Explore PATCH
              </a>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
