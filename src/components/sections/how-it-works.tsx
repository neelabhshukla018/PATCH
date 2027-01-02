"use client";

import type { CSSProperties } from "react";
import { motion } from "framer-motion";
import { Compass, Code2, ShieldCheck } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { DecayCard } from "@/components/ui/decay-card";
import { fadeUpVariant, staggerContainer, viewportOnce } from "@/lib/motion";

const STEPS = [
  {
    number: "01",
    title: "Understand",
    accentBg: "#c9bef7",
    accentInk: "#25194d",
    glowColor: "258 82% 68%",
    glowColors: ["#a78bfa", "#7c65ec", "#c4b5fd"] as [string, string, string],
    description:
      "Patch° explores your repository and understands its structure, dependencies, and code relationships.",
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
    accentBg: "#fac59f",
    accentInk: "#472108",
    glowColor: "26 92% 64%",
    glowColors: ["#fb923c", "#f97316", "#fdba74"] as [string, string, string],
    description:
      "Describe what you need in natural language. Patch° plans and implements focused, minimal changes.",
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
    accentBg: "#ddf272",
    accentInk: "#2b3407",
    glowColor: "82 72% 52%",
    glowColors: ["#a3d929", "#7ec218", "#d4f060"] as [string, string, string],
    description:
      "Review code changes, inspect side-by-side diffs, and validate the implementation before merging.",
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
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          title="Three deliberate steps from prompt to"
          accentWord="verified code."
          description="Instead of blindly pasting snippets, Patch° reasons over your actual codebase, plans a focused patch, and keeps verification front and center."
          align="center"
        />

        <motion.div
          variants={staggerContainer}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="mt-14 grid gap-6 md:mt-20 md:grid-cols-3 md:items-stretch"
        >
          {STEPS.map((step, index) => {
            const Icon = step.icon;
            const isCenter = index === 1;
            return (
              <motion.article
                key={step.number}
                variants={fadeUpVariant}
                className={isCenter ? "relative z-10 h-full" : "h-full"}
              >
                <DecayCard
                  imageSrc="/images/crushed-paper.jpg"
                  accentColor={step.glowColors[0]}
                  borderRadius={26}
                  elevated={isCenter}
                  displacementScale={58}
                  className="group h-full"
                  contentClassName="flex flex-col items-center p-7 text-center"
                >
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-2xl shadow-sm transition-transform duration-300 group-hover:scale-105"
                    style={{ backgroundColor: step.accentBg, color: step.accentInk }}
                  >
                    <Icon className="h-[19px] w-[19px]" />
                  </div>

                  <h3 className="mt-5 font-serif text-[38px] font-normal leading-tight tracking-[-0.02em] text-[#111110] sm:text-[42px]">
                    {step.title}
                  </h3>
                  <p className="mt-3 text-[14.5px] leading-[1.68] text-[#46443d]">
                    {step.description}
                  </p>

                  <div className="mt-6 w-full border-t border-[#d6ccb8]/85 pt-5 font-mono text-[11.5px] text-[#46443d]">
                    <div className="mx-auto w-fit max-w-full space-y-2.5 text-left">
                      {step.preview.map((line, lineIndex) => {
                        const isHoverTarget = lineIndex === index;
                        return (
                          <div key={line} className="flex items-center gap-2.5">
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full"
                              style={{ backgroundColor: step.accentInk }}
                            />
                            <span
                              className={
                                isHoverTarget
                                  ? "truncate rounded-[5px] px-1.5 py-0.5 font-medium transition-all duration-300 ease-out [background-image:linear-gradient(var(--hl-bg),var(--hl-bg))] [background-size:0%_100%] [background-repeat:no-repeat] group-hover:[background-size:100%_100%] group-hover:text-[var(--hl-ink)]"
                                  : "truncate px-1.5 py-0.5"
                              }
                              style={
                                isHoverTarget
                                  ? ({
                                      "--hl-bg": step.accentBg,
                                      "--hl-ink": step.accentInk,
                                    } as CSSProperties)
                                  : undefined
                              }
                            >
                              {line}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </DecayCard>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
