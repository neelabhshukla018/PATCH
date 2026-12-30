"use client";

import { motion } from "framer-motion";
import { PATCH_EASE } from "@/lib/motion";

interface WelcomeSectionProps {
  displayName: string;
  isReturningUser: boolean;
}

export function WelcomeSection({
  displayName,
  isReturningUser,
}: WelcomeSectionProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: PATCH_EASE }}
      className="flex flex-col items-center space-y-3 text-center"
    >
      {isReturningUser ? (
        <>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8b8980]">
            Welcome back, {displayName}
          </p>
          <h1 className="font-serif text-[36px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[46px]">
            Pick up where you left off.
          </h1>
          <p className="max-w-xl text-[15px] leading-relaxed text-[#5c5b55]">
            Open a recent project, connect another repository, or start a clean
            workspace from scratch.
          </p>
        </>
      ) : (
        <>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8b8980]">
            Signed in as {displayName}
          </p>
          <h1 className="font-serif text-[38px] font-normal leading-[1.05] tracking-[-0.025em] text-[#111110] sm:text-[50px]">
            Welcome to your own coding workspace.
          </h1>
          <p className="max-w-xl text-[15.5px] leading-relaxed text-[#5c5b55]">
            Your codebase. Your environment. Your AI coding partner.
          </p>
        </>
      )}
    </motion.section>
  );
}
