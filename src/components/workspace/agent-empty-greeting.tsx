"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface AgentEmptyGreetingProps {
  userName?: string | null;
  userEmail?: string | null;
}

const ROTATING_GREETINGS = [
  "Ready to chase down a big feature?",
  "What are we building today?",
  "Point me at a bug and let's knock it out.",
  "Drop a prompt — let's write clean code.",
  "Time to ship something sharp.",
  "Big innings ahead. Start anywhere.",
];

function resolveDisplayName(
  userName?: string | null,
  userEmail?: string | null
): string {
  const cleanName = userName?.trim();
  if (cleanName) {
    return cleanName.split(/\s+/)[0] || cleanName;
  }
  const cleanEmail = userEmail?.trim();
  if (cleanEmail && cleanEmail.includes("@")) {
    const localPart = cleanEmail.split("@")[0] ?? "";
    const formatted = localPart.replace(/[._-]+/g, " ").trim();
    if (formatted) {
      return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    }
  }
  return "champ";
}

function getTimeGreeting(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 21) return "Good evening";
  return "Good night";
}

export function AgentEmptyGreeting({
  userName,
  userEmail,
}: AgentEmptyGreetingProps) {
  const shouldReduceMotion = useReducedMotion();
  const [greetingPrefix, setGreetingPrefix] = useState("Welcome back");
  const [phraseIndex, setPhraseIndex] = useState(0);

  useEffect(() => {
    const updateGreeting = () => {
      setGreetingPrefix(getTimeGreeting(new Date().getHours()));
    };
    updateGreeting();
    const clockTimer = window.setInterval(updateGreeting, 60_000);
    return () => window.clearInterval(clockTimer);
  }, []);

  useEffect(() => {
    const rotateTimer = window.setInterval(() => {
      setPhraseIndex((prev) => (prev + 1) % ROTATING_GREETINGS.length);
    }, 3200);
    return () => window.clearInterval(rotateTimer);
  }, []);

  const displayName = resolveDisplayName(userName, userEmail);

  return (
    <div className="my-auto flex flex-col items-center justify-center px-3 py-5 text-center">
      {/* Uploaded celebration image with energetic float & soft glow ring */}
      <div className="relative flex items-center justify-center">
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute h-44 w-44 rounded-full bg-gradient-to-tr from-[#22d3ee]/25 via-[#1d4ed8]/20 to-[#ddf272]/30 blur-xl"
          animate={
            shouldReduceMotion
              ? undefined
              : { scale: [0.96, 1.08, 0.96], opacity: [0.55, 0.9, 0.55] }
          }
          transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
        />

        <motion.img
          src="/images/virat-celebration.png"
          alt="Virat Kohli celebrating"
          draggable={false}
          initial={
            shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 12 }
          }
          animate={
            shouldReduceMotion
              ? { opacity: 1 }
              : { opacity: 1, scale: 1, y: [0, -6, 0] }
          }
          transition={
            shouldReduceMotion
              ? { duration: 0.2 }
              : {
                  opacity: { duration: 0.35, ease: "easeOut" },
                  scale: { duration: 0.35, ease: "easeOut" },
                  y: { duration: 2.8, repeat: Infinity, ease: "easeInOut" },
                }
          }
          className="relative z-10 h-56 w-auto select-none object-contain drop-shadow-[0_14px_24px_rgba(29,78,216,0.22)]"
        />
      </div>

      {/* Dynamic time-based greeting */}
      <h2 className="mt-2 font-serif text-[26px] font-normal leading-tight tracking-[-0.015em] text-[#111110]">
        {greetingPrefix}, {displayName}
      </h2>

      {/* Rotating small greeting subtitle */}
      <div className="mt-1.5 flex min-h-[24px] items-center justify-center overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.p
            key={phraseIndex}
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: "easeOut" }}
            className="text-[13px] font-medium text-[#5c5b55]"
          >
            {ROTATING_GREETINGS[phraseIndex]}
          </motion.p>
        </AnimatePresence>
      </div>
    </div>
  );
}
