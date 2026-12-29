"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Terminal,
  Eye,
  Lock,
  KeyRound,
  Check,
  X,
  Shield,
} from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { fadeUpVariant, staggerContainer, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

const CONTROLS = [
  {
    icon: Terminal,
    title: "Permission-based command execution",
    description:
      "Shell commands are surfaced clearly before running so you decide what executes inside your workspace.",
  },
  {
    icon: Eye,
    title: "Review before applying changes",
    description:
      "Every suggested edit is presented as a readable diff. Approve hunks individually or reject an entire plan.",
  },
  {
    icon: Lock,
    title: "Repository access controls",
    description:
      "Scope agent access to specific repositories and branches rather than granting blanket permissions.",
  },
  {
    icon: KeyRound,
    title: "Secure handling of credentials",
    description:
      "Environment files and secret keys are kept out of generated patches and excluded from routine diff previews.",
  },
];

export function SecuritySection() {
  const [commandDecision, setCommandDecision] = useState<"pending" | "allowed" | "denied">(
    "pending"
  );

  return (
    <section
      id="security"
      className="relative border-t border-[#16161a] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div>
            <SectionHeader
              eyebrow="Control & Permissions"
              title="Developers stay in control at every step."
              description="PATCH is designed as an assistant that asks before acting on sensitive operations. No silent pushes, no surprise terminal commands, no opaque changes."
            />

            <motion.div
              variants={staggerContainer}
              initial="hidden"
              whileInView="visible"
              viewport={viewportOnce}
              className="mt-10 grid gap-4 sm:grid-cols-2"
            >
              {CONTROLS.map((ctrl) => {
                const Icon = ctrl.icon;
                return (
                  <motion.div
                    key={ctrl.title}
                    variants={fadeUpVariant}
                    className="rounded-xl border border-[#1e1e23] bg-[#0c0c0f] p-4.5"
                  >
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#23232a] bg-[#121216] text-[#4ade80]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <h3 className="mt-3.5 text-[14.5px] font-medium text-[#f4f4f5]">
                      {ctrl.title}
                    </h3>
                    <p className="mt-1.5 text-[13px] leading-[1.6] text-[#a1a1aa]">
                      {ctrl.description}
                    </p>
                  </motion.div>
                );
              })}
            </motion.div>
          </div>

          {/* Interactive Permission Gate Preview */}
          <motion.div
            variants={fadeUpVariant}
            initial="hidden"
            whileInView="visible"
            viewport={viewportOnce}
            className="rounded-xl border border-[#23232a] bg-[#0b0b0e] overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-[#1e1e23] bg-[#0f0f13] px-4 py-3">
              <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-[#a1a1aa]">
                <Shield className="h-3.5 w-3.5 text-[#4ade80]" />
                Approval Required
              </span>
              <span className="font-mono text-[10.5px] text-[#52525b]">
                Simulated prompt
              </span>
            </div>

            <div className="p-5">
              <p className="text-[13.5px] text-[#d4d4d8]">
                PATCH wants to execute the following test command inside{" "}
                <code className="rounded bg-[#16161c] px-1.5 py-0.5 font-mono text-[12px] text-[#f4f4f5]">
                  acme-web
                </code>
                :
              </p>

              <div className="mt-4 rounded-lg border border-[#23232a] bg-[#08080a] p-3.5 font-mono text-[12px] text-[#e4e4e7]">
                <span className="mr-2 text-[#4ade80]">$</span>
                npm test -- tests/auth.test.ts
              </div>

              <div className="mt-4 space-y-2 rounded-lg border border-[#1a1a1f] bg-[#0e0e12] p-3 font-mono text-[11px] text-[#a1a1aa]">
                <div className="flex items-center justify-between">
                  <span>Scope</span>
                  <span className="text-[#e4e4e7]">Local workspace (read/test)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Network access</span>
                  <span className="text-[#e4e4e7]">Disabled</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Secrets exposure</span>
                  <span className="text-[#4ade80]">.env excluded</span>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCommandDecision("allowed")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-[13px] font-medium transition-colors",
                    commandDecision === "allowed"
                      ? "bg-[#22c55e] text-[#052e16]"
                      : "bg-[#f4f4f5] text-[#09090b] hover:bg-white"
                  )}
                >
                  <Check className="h-4 w-4" />
                  {commandDecision === "allowed" ? "Approved once" : "Allow once"}
                </button>
                <button
                  type="button"
                  onClick={() => setCommandDecision("denied")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-4 py-2.5 text-[13px] font-medium transition-colors",
                    commandDecision === "denied"
                      ? "border-[#f87171]/40 bg-[#f87171]/10 text-[#fca5a5]"
                      : "border-[#27272e] bg-[#121216] text-[#d4d4d8] hover:bg-[#191920]"
                  )}
                >
                  <X className="h-4 w-4" />
                  {commandDecision === "denied" ? "Denied" : "Deny"}
                </button>
              </div>

              {commandDecision !== "pending" && (
                <div className="mt-3 flex items-center justify-between font-mono text-[11px] text-[#71717a]">
                  <span>
                    {commandDecision === "allowed"
                      ? "Preview: command queued with scoped permissions."
                      : "Preview: command cancelled. Agent paused."}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCommandDecision("pending")}
                    className="underline hover:text-[#d4d4d8]"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
