"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { MotionConfig, motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";
import { PatchLogo } from "@/components/ui/patch-logo";
import { AuthShowcase } from "@/components/auth/auth-showcase";
import { MatrixRain } from "@/components/ui/matrix-rain";
import { PATCH_EASE } from "@/lib/motion";

interface AuthShellProps {
  children: ReactNode;
}

export function AuthShell({ children }: AuthShellProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-screen w-full grid-cols-1 bg-[#faf9f6] text-[#111110] lg:grid-cols-[minmax(0,1.08fr)_minmax(420px,0.92fr)]">
        {/* Left column: warm editorial product showcase matching the landing page */}
        <aside className="hidden border-r border-[#e8e6df] lg:block">
          <div className="sticky top-0 h-screen">
            <AuthShowcase />
          </div>
        </aside>

        {/* Right column: clean light authentication form panel with Matrix Rain */}
        <main className="relative flex min-h-screen flex-col items-center justify-between overflow-hidden bg-[#faf9f6] px-5 py-8 sm:px-8 sm:py-10">
          <MatrixRain
            className="opacity-45"
            color="#4f7e21"
            headColor="#111110"
            backgroundColor="rgba(250, 249, 246, 0.14)"
            fontSize={14}
            speed={0.85}
          />
          {/* Soft radial veil behind the auth card for clean readability */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_62%_56%_at_50%_50%,rgba(250,249,246,0.78),rgba(250,249,246,0.18)_75%,transparent_100%)]"
          />

          {/* Top navigation */}
          <div className="relative z-10 flex w-full max-w-[400px] items-center justify-between lg:justify-end">
            <Link
              href="/"
              className="inline-flex items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/20 lg:hidden"
              aria-label="Back to PATCH home"
            >
              <PatchLogo size="sm" variant="dark" />
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-white/90 px-3.5 py-1.5 text-[12.5px] font-medium text-[#5c5b55] backdrop-blur-sm pill-shadow transition-colors hover:border-[#d8d5cb] hover:bg-white hover:text-[#111110]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to site
            </Link>
          </div>

          {/* Centered Form Content */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: PATCH_EASE }}
            className="relative z-10 my-10 w-full max-w-[400px]"
          >
            {children}
          </motion.div>

          {/* Subtle Legal Footer */}
          <p className="relative z-10 w-full max-w-[400px] text-center text-[12px] leading-relaxed text-[#8b8980]">
            By continuing, you agree to PATCH&apos;s{" "}
            <Link
              href="/terms"
              className="text-[#5c5b55] underline decoration-[#d8d5cb] underline-offset-4 transition-colors hover:text-[#111110]"
            >
              Terms
            </Link>{" "}
            and{" "}
            <Link
              href="/privacy"
              className="text-[#5c5b55] underline decoration-[#d8d5cb] underline-offset-4 transition-colors hover:text-[#111110]"
            >
              Privacy Policy
            </Link>
            .
          </p>
        </main>
      </div>
    </MotionConfig>
  );
}
