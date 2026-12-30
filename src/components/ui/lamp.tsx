"use client";

import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

interface LampBackgroundProps {
  className?: string;
}

export function LampBackground({ className }: LampBackgroundProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden bg-[#f5f7fa]",
        className
      )}
    >
      <div className="relative flex h-full w-full items-start justify-center isolate">
        {/* Left conic gradient beam */}
        <motion.div
          initial={{ opacity: 0.45, width: "14rem" }}
          animate={{ opacity: 0.9, width: "28rem" }}
          transition={{
            delay: 0.15,
            duration: 0.9,
            ease: "easeInOut",
          }}
          style={{
            backgroundImage: `conic-gradient(from 70deg at center top, #7eaee0, transparent, transparent)`,
          }}
          className="absolute right-1/2 top-0 h-64 w-[28rem] overflow-visible bg-gradient-conic [--conic-position:from_70deg_at_center_top]"
        >
          <div className="absolute bottom-0 left-0 z-20 h-40 w-full bg-[#f5f7fa] [mask-image:linear-gradient(to_top,white,transparent)]" />
          <div className="absolute bottom-0 left-0 z-20 h-full w-40 bg-[#f5f7fa] [mask-image:linear-gradient(to_right,white,transparent)]" />
        </motion.div>

        {/* Right conic gradient beam */}
        <motion.div
          initial={{ opacity: 0.45, width: "14rem" }}
          animate={{ opacity: 0.9, width: "28rem" }}
          transition={{
            delay: 0.15,
            duration: 0.9,
            ease: "easeInOut",
          }}
          style={{
            backgroundImage: `conic-gradient(from 290deg at center top, transparent, transparent, #7eaee0)`,
          }}
          className="absolute left-1/2 top-0 h-64 w-[28rem] bg-gradient-conic [--conic-position:from_290deg_at_center_top]"
        >
          <div className="absolute bottom-0 right-0 z-20 h-full w-40 bg-[#f5f7fa] [mask-image:linear-gradient(to_left,white,transparent)]" />
          <div className="absolute bottom-0 right-0 z-20 h-40 w-full bg-[#f5f7fa] [mask-image:linear-gradient(to_top,white,transparent)]" />
        </motion.div>

        {/* Soft central downward light wash */}
        <div className="absolute top-12 z-10 h-52 w-full max-w-[34rem] rounded-full bg-[#7eaee0]/35 blur-3xl" />

        {/* Focused inner glow */}
        <motion.div
          initial={{ width: "8rem", opacity: 0.4 }}
          animate={{ width: "18rem", opacity: 0.7 }}
          transition={{
            delay: 0.15,
            duration: 0.9,
            ease: "easeInOut",
          }}
          className="absolute top-10 z-20 h-32 w-72 rounded-full bg-[#60a5fa]/30 blur-2xl"
        />

        {/* Crisp glowing horizontal lamp bar */}
        <motion.div
          initial={{ width: "12rem", opacity: 0.55 }}
          animate={{ width: "28rem", opacity: 1 }}
          transition={{
            delay: 0.15,
            duration: 0.9,
            ease: "easeInOut",
          }}
          className="absolute top-0 z-30 h-[2px] w-[28rem] rounded-full bg-gradient-to-r from-transparent via-[#3b82f6]/75 to-transparent shadow-[0_0_20px_rgba(59,130,246,0.55)]"
        />

        {/* Top soft fade */}
        <div className="absolute inset-x-0 top-0 z-40 h-px bg-gradient-to-r from-transparent via-[#3b82f6]/40 to-transparent" />

        {/* Subtle warm bottom blend */}
        <div className="absolute inset-x-0 bottom-0 h-56 bg-gradient-to-t from-[#faf9f6] via-[#f6f5f0]/60 to-transparent" />
      </div>
    </div>
  );
}
