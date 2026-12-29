"use client";

import { motion } from "framer-motion";
import { Compass, Code2, ShieldCheck } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { fadeUpVariant, staggerContainer, viewportOnce } from "@/lib/motion";

const STEPS = [
  {
    number: "01",
    title: "Understand",
    description:
      "PATCH explores your repository and understands its structure, dependencies and code relationships.",
    icon: Compass,
    preview: [
      "Scanned 148 files across 4 packages",
      "Mapped import graph & route boundaries",
      "Detected Next.js, TypeScript, Vitest",
    ],
  },
  {
    number: "02",
    title: "Implement",
    description:
      "Describe what you need in natural language. PATCH plans and implements changes.",
    icon: Code2,
    preview: [
      "Drafted minimal 5-file patch plan",
      "Preserved existing naming conventions",
      "Generated typed helpers & API route",
    ],
  },
  {
    number: "03",
    title: "Verify",
    description:
      "Review code changes, inspect diffs and validate the implementation.",
    icon: ShieldCheck,
    preview: [
      "Side-by-side diff ready for approval",
      "Unit tests & typecheck executed",
      "No unapproved shell commands run",
    ],
  },
];

export function HowItWorks() {
  return (
    <section
      id="how-it-works"
      className="relative border-t border-[#16161a] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          eyebrow="How PATCH Works"
          title="Three deliberate steps from prompt to verified code."
          description="Instead of blindly pasting snippets, PATCH reasons over your actual codebase, plans a focused patch, and keeps verification front and center."
        />

        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="mt-14 grid gap-5 md:grid-cols-3"
        >
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <motion.article
                key={step.number}
                variants={fadeUpVariant}
                className="group relative flex flex-col rounded-xl border border-[#1e1e23] bg-[#0c0c0f] p-6 transition-colors duration-300 hover:border-[#2c2c35]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs tracking-[0.14em] text-[#4ade80]">
                    {step.number}
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#23232a] bg-[#121216] text-[#a1a1aa] transition-colors group-hover:border-[#22c55e]/30 group-hover:text-[#4ade80]">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>

                <h3 className="mt-6 text-xl font-medium tracking-[-0.02em] text-[#f4f4f5]">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-[14.5px] leading-[1.68] text-[#a1a1aa]">
                  {step.description}
                </p>

                <div className="mt-6 space-y-2 border-t border-[#1a1a1f] pt-4 font-mono text-[11.5px] text-[#71717a]">
                  {step.preview.map((line) => (
                    <div key={line} className="flex items-center gap-2">
                      <span className="h-1 w-1 shrink-0 rounded-full bg-[#22c55e]/70" />
                      <span className="truncate">{line}</span>
                    </div>
                  ))}
                </div>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
