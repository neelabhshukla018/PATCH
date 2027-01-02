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
import { BorderGlow } from "@/components/ui/border-glow";
import { MacScrollRise, MacTrafficLights } from "@/components/ui/mac-window-frame";
import { fadeUpVariant, staggerContainer, viewportOnce } from "@/lib/motion";
import { cn } from "@/lib/utils";

const CONTROLS = [
  {
    icon: Terminal,
    badgeBg: "#ddf272",
    badgeInk: "#2b3407",
    glowColor: "82 72% 52%",
    glowColors: ["#a3d929", "#7ec218", "#d4f060"] as [string, string, string],
    title: "Permission-based command execution",
    description:
      "Shell commands are surfaced clearly before running so you decide what executes inside your workspace.",
  },
  {
    icon: Eye,
    badgeBg: "#c9bef7",
    badgeInk: "#25194d",
    glowColor: "258 82% 68%",
    glowColors: ["#a78bfa", "#7c65ec", "#c4b5fd"] as [string, string, string],
    title: "Review before applying changes",
    description:
      "Every suggested edit is presented as a readable diff. Approve hunks individually or reject an entire plan.",
  },
  {
    icon: Lock,
    badgeBg: "#fac59f",
    badgeInk: "#472108",
    glowColor: "26 92% 64%",
    glowColors: ["#fb923c", "#f97316", "#fdba74"] as [string, string, string],
    title: "Repository access controls",
    description:
      "Scope agent access to specific repositories and branches rather than granting blanket permissions.",
  },
  {
    icon: KeyRound,
    badgeBg: "#f3f2ed",
    badgeInk: "#111110",
    glowColor: "258 45% 68%",
    glowColors: ["#c9bef7", "#ddf272", "#fac59f"] as [string, string, string],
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
      className="relative border-t border-[#e8e6df] py-20 sm:py-28"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <SectionHeader
          title="Developers stay in control at"
          accentWord="every step."
          description="Patch° is designed as an assistant that asks before acting on sensitive operations. No silent pushes, no surprise terminal commands, no opaque changes."
          align="center"
        />

        <div className="mt-12 grid gap-12 lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
          <div>
            <motion.div
              variants={staggerContainer}
              initial="hidden"
              whileInView="visible"
              viewport={viewportOnce}
              className="grid gap-4 sm:grid-cols-2"
            >
              {CONTROLS.map((ctrl) => {
                const Icon = ctrl.icon;
                return (
                  <motion.div
                    key={ctrl.title}
                    variants={fadeUpVariant}
                    className="h-full"
                  >
                    <BorderGlow
                      edgeSensitivity={30}
                      glowColor={ctrl.glowColor}
                      colors={ctrl.glowColors}
                      backgroundColor="#ffffff"
                      borderRadius={22}
                      glowRadius={34}
                      glowIntensity={0.95}
                      coneSpread={28}
                      tilt3D
                      maxTilt={5}
                      className="h-full"
                      contentClassName="p-5"
                    >
                      <div
                        className="flex h-9 w-9 items-center justify-center rounded-xl"
                        style={{ backgroundColor: ctrl.badgeBg, color: ctrl.badgeInk }}
                      >
                        <Icon className="h-4 w-4" />
                      </div>
                      <h3 className="mt-3.5 text-[15px] font-semibold tracking-[-0.015em] text-[#111110]">
                        {ctrl.title}
                      </h3>
                      <p className="mt-1.5 text-[13px] leading-[1.62] text-[#5c5b55]">
                        {ctrl.description}
                      </p>
                    </BorderGlow>
                  </motion.div>
                );
              })}
            </motion.div>
          </div>

          {/* Interactive macOS Permission Gate Preview */}
          <MacScrollRise elevation="sm" yOffset={36} rotateFrom={14}>
            <div className="flex items-center justify-between border-b border-[#e8e6df] bg-[#f4f3ee]/95 px-5 py-3.5 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <MacTrafficLights />
                <div className="h-4 w-px bg-[#dfdcd3]" />
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#111110]">
                  <Shield className="h-3.5 w-3.5 text-[#5b3ec9]" />
                  Approval Required
                </span>
              </div>
              <span className="hidden font-mono text-[10.5px] text-[#8b8980] sm:inline">
                Simulated prompt
              </span>
            </div>

            <div className="p-6">
              <p className="text-[14px] leading-relaxed text-[#3b3a36]">
                Patch° wants to execute the following test command inside{" "}
                <code className="rounded-md bg-[#f3f2ed] px-1.5 py-0.5 font-mono text-[12px] text-[#111110]">
                  acme-web
                </code>
                :
              </p>

              <div className="mt-4 rounded-2xl border border-[#eceae2] bg-[#faf9f6] p-4 font-mono text-[12.5px] text-[#111110]">
                <span className="mr-2 text-[#639b2d]">$</span>
                npm test -- tests/auth.test.ts
              </div>

              <div className="mt-4 space-y-2 rounded-2xl border border-[#efede6] bg-[#faf9f6] p-4 font-mono text-[11.5px] text-[#5c5b55]">
                <div className="flex items-center justify-between">
                  <span>Scope</span>
                  <span className="font-medium text-[#111110]">Local workspace (read/test)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Network access</span>
                  <span className="font-medium text-[#111110]">Disabled</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Secrets exposure</span>
                  <span className="font-medium text-[#2f5e10]">.env excluded</span>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCommandDecision("allowed")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-5 py-2.5 text-[13px] font-medium transition-colors",
                    commandDecision === "allowed"
                      ? "bg-[#ddf272] text-[#2b3407]"
                      : "bg-[#111110] text-[#faf9f6] hover:bg-[#262624]"
                  )}
                >
                  <Check className="h-4 w-4" />
                  {commandDecision === "allowed" ? "Approved once" : "Allow once"}
                </button>
                <button
                  type="button"
                  onClick={() => setCommandDecision("denied")}
                  className={cn(
                    "inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border px-5 py-2.5 text-[13px] font-medium transition-colors",
                    commandDecision === "denied"
                      ? "border-[#f2c8c5] bg-[#fbeceb] text-[#8f2d27]"
                      : "border-[#e2e0d8] bg-white text-[#111110] hover:bg-[#f3f2ed]"
                  )}
                >
                  <X className="h-4 w-4" />
                  {commandDecision === "denied" ? "Denied" : "Deny"}
                </button>
              </div>

              {commandDecision !== "pending" && (
                <div className="mt-3.5 flex items-center justify-between font-mono text-[11px] text-[#8b8980]">
                  <span>
                    {commandDecision === "allowed"
                      ? "Preview: command queued with scoped permissions."
                      : "Preview: command cancelled. Agent paused."}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCommandDecision("pending")}
                    className="underline hover:text-[#111110]"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>
          </MacScrollRise>
        </div>
      </div>
    </section>
  );
}
