"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { fadeUpVariant, viewportOnce } from "@/lib/motion";

interface FinalCtaProps {
  onOpenAuth: (mode: "start" | "signin") => void;
}

export function FinalCta({ onOpenAuth }: FinalCtaProps) {
  return (
    <section className="relative border-t border-[#e8e6df] py-24 sm:py-32">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <motion.div
          variants={fadeUpVariant}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="card-float relative overflow-hidden rounded-[32px] px-6 py-16 text-center sm:px-14 sm:py-24"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-dot-subtle opacity-55 [mask-image:radial-gradient(ellipse_62%_62%_at_50%_50%,#000_22%,transparent_100%)]"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-0 h-[220px] w-[60%] -translate-x-1/2 rounded-full bg-[radial-gradient(ellipse_at_top,rgba(221,242,114,0.28),rgba(201,190,247,0.16),transparent_72%)] blur-2xl"
          />

          <div className="relative">
            <h2 className="font-serif text-[44px] font-normal leading-[1.02] tracking-[-0.025em] text-[#111110] sm:text-[64px]">
              Stop fighting your codebase.
              <br />
              <em className="italic">Start building.</em>
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-[15px] leading-[1.7] text-[#5c5b55] sm:text-[16px]">
              Bring repository understanding, structured patches, and calm diff
              reviews into one focused developer workspace.
            </p>

            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => onOpenAuth("start")}
                className="group inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-7 py-3.5 text-[14px] font-medium text-[#faf9f6] shadow-[0_14px_30px_-12px_rgba(17,17,16,0.45)] transition-all hover:bg-[#242422] sm:w-auto"
              >
                Get started free
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </button>
              <a
                href="#product"
                className="inline-flex w-full items-center justify-center rounded-full border border-[#e2e0d8] bg-white px-7 py-3.5 text-[14px] font-medium text-[#111110] pill-shadow transition-colors hover:bg-[#f6f5f1] sm:w-auto"
              >
                Explore Patch°
              </a>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
