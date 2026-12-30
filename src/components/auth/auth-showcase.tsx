"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, FileCode2, GitBranch, Terminal } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import { CloudShader } from "@/components/ui/cloud-shader";
import { MacTrafficLights } from "@/components/ui/mac-window-frame";
import { PATCH_EASE } from "@/lib/motion";

const WORKSPACE_SCENARIOS = [
  {
    id: "auth",
    file: "src/lib/auth.ts",
    branch: "feat/strict-auth",
    prompt: "Block implicit account creation during Sign In",
    status: "Verified · 0 errors",
    summary: "+14  -2",
    lines: [
      { num: 18, type: "ctx", text: "google: {" },
      { num: 19, type: "ctx", text: "  clientId: env.googleClientId," },
      { num: 20, type: "add", text: "  disableImplicitSignUp: true," },
      { num: 21, type: "ctx", text: "}," },
      { num: 22, type: "ctx", text: "github: {" },
      { num: 23, type: "ctx", text: "  clientId: env.githubClientId," },
      { num: 24, type: "add", text: "  disableImplicitSignUp: true," },
      { num: 25, type: "ctx", text: "}," },
    ],
  },
  {
    id: "otp",
    file: "src/lib/auth.ts",
    branch: "feat/email-otp",
    prompt: "Enforce 5-minute hashed OTP expiry & rate limit",
    status: "Tests passing",
    summary: "+9  -1",
    lines: [
      { num: 96, type: "ctx", text: "emailOTP({" },
      { num: 97, type: "del", text: "  expiresIn: 900," },
      { num: 98, type: "add", text: "  otpLength: 6," },
      { num: 99, type: "add", text: "  expiresIn: 300," },
      { num: 100, type: "add", text: "  allowedAttempts: 5," },
      { num: 101, type: "add", text: '  storeOTP: "hashed",' },
      { num: 102, type: "ctx", text: "  rateLimit: { window: 60, max: 3 }," },
      { num: 103, type: "ctx", text: "})," },
    ],
  },
  {
    id: "proxy",
    file: "src/proxy.ts",
    branch: "fix/route-guard",
    prompt: "Protect workspace and onboarding routes server-side",
    status: "Ready to merge",
    summary: "+7  -0",
    lines: [
      { num: 14, type: "ctx", text: "export function proxy(request: NextRequest) {" },
      { num: 15, type: "ctx", text: "  const { pathname } = request.nextUrl;" },
      { num: 16, type: "add", text: "  if (!hasSessionCookie(request)) {" },
      { num: 17, type: "add", text: '    return NextResponse.redirect(new URL("/login", request.url));' },
      { num: 18, type: "add", text: "  }" },
      { num: 19, type: "ctx", text: "  return NextResponse.next();" },
      { num: 20, type: "ctx", text: "}" },
    ],
  },
] as const;

export function AuthShowcase() {
  const prefersReducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % WORKSPACE_SCENARIOS.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [prefersReducedMotion]);

  const active = WORKSPACE_SCENARIOS[activeIndex];

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-[#faf9f6] px-8 py-10 lg:px-12 lg:py-12">
      {/* Subtle sky & cloud shader matching the landing page hero */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-85"
      >
        <CloudShader
          className="h-full min-h-0 w-full"
          speed={0.55}
          count={5}
          cloudColor="#fbf8f2"
          skyTopColor="#8ebae6"
          skyBottomColor="#e3effa"
        />
      </div>

      {/* Soft paper fade so typography stays crisp and editorial */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_85%_70%_at_30%_35%,rgba(255,255,255,0.48),rgba(250,249,246,0.35)_60%,rgba(250,249,246,0.82)_100%)]"
      />

      {/* Top brand header */}
      <div className="relative z-10 flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20"
          aria-label="Back to PATCH home"
        >
          <PatchLogo size="sm" variant="dark" />
        </Link>
        <span className="inline-flex items-center gap-2 rounded-full border border-white/70 bg-white/70 px-3 py-1 font-mono text-[11px] font-medium text-[#2c2b27] backdrop-blur-md pill-shadow">
          <span className="h-1.5 w-1.5 rounded-full bg-[#4f7e21]" />
          Calm workspace
        </span>
      </div>

      {/* Center Editorial Headline + Floating macOS Diff Window */}
      <div className="relative z-10 my-8 flex flex-col gap-7">
        <div className="max-w-md space-y-3">
          <h2 className="font-serif text-[38px] font-normal leading-[1.03] tracking-[-0.025em] text-[#111110] xl:text-[44px]">
            Less chaos.
            <br />
            <em className="italic">More clarity.</em>
          </h2>
          <p className="text-[14.5px] leading-[1.6] text-[#2c2b27]">
            Understand complex repositories, write focused fixes, and verify
            every diff before you ship.
          </p>
        </div>

        {/* Light macOS window card echoing the hero centerpiece */}
        <div className="mac-window-shadow-sm overflow-hidden rounded-[22px] bg-white">
          <div className="flex items-center justify-between border-b border-[#efede6] bg-[#faf9f6] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <MacTrafficLights size="sm" />
              <span className="h-3.5 w-px bg-[#e4e2da]" />
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#5c5b55]">
                <FileCode2 className="h-3 w-3 text-[#111110]" />
                {active.file}
              </span>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#edf7e3] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#2f5e10]">
              {active.summary}
            </span>
          </div>

          <div className="min-h-[212px] bg-white py-3 font-mono text-[11.5px] leading-[1.78]">
            <AnimatePresence mode="wait">
              <motion.div
                key={active.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.28, ease: PATCH_EASE }}
              >
                {active.lines.map((line) => (
                  <div
                    key={line.num}
                    className={`flex items-start px-4 ${
                      line.type === "add"
                        ? "bg-[#edf7e3]/85 text-[#2f5e10]"
                        : line.type === "del"
                          ? "bg-[#fbeceb]/85 text-[#8f2d27] line-through decoration-[#8f2d27]/40"
                          : "text-[#5c5b55]"
                    }`}
                  >
                    <span className="mr-3 w-6 shrink-0 select-none text-right text-[10px] text-[#8b8980] tabular-nums">
                      {line.num}
                    </span>
                    <span className="mr-2 w-2.5 shrink-0 select-none opacity-75">
                      {line.type === "add" ? "+" : line.type === "del" ? "-" : ""}
                    </span>
                    <span className="overflow-hidden text-ellipsis whitespace-pre">
                      {line.text}
                    </span>
                  </div>
                ))}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#efede6] bg-[#faf9f6] px-4 py-2.5 font-mono text-[10.5px]">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[#5c5b55]">
              <Terminal className="h-3 w-3 shrink-0 text-[#111110]" />
              <span className="truncate">{active.prompt}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-[#2f5e10]">
              <CheckCircle2 className="h-3 w-3" />
              {active.status}
            </span>
          </div>
        </div>

        {/* Progress indicator tabs */}
        <div className="flex items-center gap-2">
          {WORKSPACE_SCENARIOS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Preview ${item.file}`}
              className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-[#111110]/12"
            >
              {idx === activeIndex && (
                <motion.div
                  layoutId="auth-showcase-progress"
                  className="h-full w-full rounded-full bg-[#111110]"
                  transition={{ duration: 0.35, ease: PATCH_EASE }}
                />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom meta strip */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-[#111110]/10 pt-5 text-[12px] text-[#5c5b55]">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
          <GitBranch className="h-3.5 w-3.5 text-[#111110]" />
          {active.branch}
        </span>
        <span className="rounded-full bg-[#ddf272]/90 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[#2b3407]">
          Protected by Better Auth
        </span>
      </div>
    </div>
  );
}
