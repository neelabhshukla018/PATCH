"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X, Check, ArrowRight, Terminal } from "lucide-react";
import { PatchLogo } from "./patch-logo";

interface WaitlistModalProps {
  open: boolean;
  mode: "start" | "signin";
  onClose: () => void;
}

export function WaitlistModal({ open, mode, onClose }: WaitlistModalProps) {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) {
      document.addEventListener("keydown", onKeyDown);
      document.body.style.overflow = "hidden";
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitted(true);
  };

  const resetAndClose = () => {
    onClose();
    setTimeout(() => {
      setSubmitted(false);
      setEmail("");
    }, 200);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={mode === "signin" ? "Sign in to PATCH" : "Get started with PATCH"}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={resetAndClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-[#27272e] bg-[#0e0e12] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#1e1e23] px-5 py-4">
              <PatchLogo size="sm" />
              <button
                type="button"
                onClick={resetAndClose}
                aria-label="Close modal"
                className="rounded-md p-1.5 text-[#71717a] transition-colors hover:bg-[#1a1a20] hover:text-[#f4f4f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6">
              {submitted ? (
                <div className="py-4 text-center">
                  <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-[#22c55e]/30 bg-[#22c55e]/10 text-[#4ade80]">
                    <Check className="h-5 w-5" />
                  </div>
                  <h3 className="text-lg font-medium text-[#f4f4f5]">
                    {mode === "signin" ? "Demo link simulated" : "You are on the list"}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#a1a1aa]">
                    This is a frontend preview of PATCH. No backend request was sent for{" "}
                    <span className="font-mono text-[#e4e4e7]">{email}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#f4f4f5] px-4 py-2.5 text-sm font-medium text-[#09090b] transition-colors hover:bg-white"
                  >
                    Back to PATCH
                  </button>
                </div>
              ) : (
                <>
                  <h3 className="text-xl font-medium tracking-[-0.02em] text-[#f4f4f5]">
                    {mode === "signin"
                      ? "Sign in to your workspace"
                      : "Request early workspace access"}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#a1a1aa]">
                    {mode === "signin"
                      ? "Enter your work email to continue. Authentication is simulated in this preview build."
                      : "PATCH is built for engineering teams who want an AI engineer inside their repository workflow."}
                  </p>

                  <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
                    <div>
                      <label
                        htmlFor="patch-email"
                        className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.12em] text-[#71717a]"
                      >
                        Developer email
                      </label>
                      <input
                        id="patch-email"
                        type="email"
                        required
                        autoFocus
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@company.com"
                        className="w-full rounded-lg border border-[#27272e] bg-[#08080a] px-3.5 py-2.5 text-sm text-[#f4f4f5] placeholder-[#52525b] outline-none transition-colors focus:border-[#22c55e]/70"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#22c55e] px-4 py-2.5 text-sm font-medium text-[#052e16] transition-colors hover:bg-[#4ade80]"
                    >
                      {mode === "signin" ? "Continue with Email" : "Start Building"}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>

                  <div className="mt-5 flex items-center gap-2 rounded-lg border border-[#1e1e23] bg-[#0a0a0d] px-3 py-2 font-mono text-[11px] text-[#71717a]">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-[#4ade80]" />
                    <span>Preview mode · Simulated frontend interaction</span>
                  </div>
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
