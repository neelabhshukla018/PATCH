"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface AgentEmptyGreetingProps {
  userName?: string | null;
  userEmail?: string | null;
  onSelectPrompt?: (prompt: string) => void;
}

const ROTATING_GREETINGS = [
  "Ready to chase down a big feature?",
  "What are we building today?",
  "Point me at a bug and let's knock it out.",
  "Drop a prompt — let's write clean code.",
  "Time to ship something sharp.",
  "Big innings ahead. Start anywhere.",
];

const QUICK_PROMPTS = [
  "Explain how this project is structured.",
  "Where is the main entry point and how does it work?",
  "Review the code for bugs or improvements.",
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
  onSelectPrompt,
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
    <div className="my-auto flex flex-col items-center justify-center px-3 py-4 text-center">
      {/* Compact cutout image without background glow */}
      <motion.img
        src="/images/virat-celebration.png"
        alt="Virat Kohli celebrating"
        draggable={false}
        initial={
          shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 10 }
        }
        animate={
          shouldReduceMotion
            ? { opacity: 1 }
            : { opacity: 1, scale: 1, y: [0, -5, 0] }
        }
        transition={
          shouldReduceMotion
            ? { duration: 0.2 }
            : {
                opacity: { duration: 0.3, ease: "easeOut" },
                scale: { duration: 0.3, ease: "easeOut" },
                y: { duration: 2.8, repeat: Infinity, ease: "easeInOut" },
              }
        }
        className="h-36 w-auto select-none object-contain"
      />

      {/* Dynamic time-based greeting */}
      <h2 className="mt-2 font-serif text-[24px] font-normal leading-tight tracking-[-0.015em] text-[#111110]">
        {greetingPrefix}, {displayName}
      </h2>

      {/* Rotating small greeting subtitle */}
      <div className="mt-1 flex min-h-[22px] items-center justify-center overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.p
            key={phraseIndex}
            initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className="text-[12.5px] font-medium text-[#5c5b55]"
          >
            {ROTATING_GREETINGS[phraseIndex]}
          </motion.p>
        </AnimatePresence>
      </div>

      {/* Pre-ready quick prompts */}
      {onSelectPrompt && (
        <div className="mt-4 flex w-full max-w-[360px] flex-col gap-1.5">
          {QUICK_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onSelectPrompt(prompt)}
              className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2 text-left text-[12.5px] text-[#2f2e2a] transition-colors hover:border-[#c8c5ba] hover:bg-white"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
