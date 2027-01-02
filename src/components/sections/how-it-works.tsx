"use client";

import { motion } from "framer-motion";
import { Compass, Code2, ShieldCheck } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { BorderGlow } from "@/components/ui/border-glow";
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
          className="mt-14 grid gap-6 md:grid-cols-3"
        >
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <motion.article
                key={step.number}
                variants={fadeUpVariant}
                className="h-full"
              >
                <BorderGlow
                  edgeSensitivity={30}
                  glowColor={step.glowColor}
                  colors={step.glowColors}
                  backgroundColor="#ffffff"
                  borderRadius={26}
                  glowRadius={40}
                  glowIntensity={1.0}
                  coneSpread={28}
                  tilt3D
                  maxTilt={5}
                  className="group h-full"
                  contentClassName="flex flex-col p-7"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[12px] font-medium tracking-[0.14em] text-[#8b8980]">
                      {step.number}
                    </span>
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-105"
                      style={{ backgroundColor: step.accentBg, color: step.accentInk }}
                    >
                      <Icon className="h-[18px] w-[18px]" />
                    </div>
                  </div>

                  <h3 className="mt-7 font-serif text-[32px] font-normal leading-tight tracking-[-0.015em] text-[#111110]">
                    {step.title}
                  </h3>
                  <p className="mt-2.5 text-[14.5px] leading-[1.68] text-[#5c5b55]">
                    {step.description}
                  </p>

                  <div className="mt-6 space-y-2.5 border-t border-[#efede6] pt-5 font-mono text-[11.5px] text-[#5c5b55]">
                    {step.preview.map((line) => (
                      <div key={line} className="flex items-center gap-2.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: step.accentBg }}
                        />
                        <span className="truncate">{line}</span>
                      </div>
                    ))}
                  </div>
                </BorderGlow>
              </motion.article>
            );
          })}
        </motion.div>
      </div>
    </section>
  );
}
