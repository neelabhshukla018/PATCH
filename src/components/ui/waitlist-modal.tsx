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
            className="absolute inset-0 bg-[#111110]/30 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-[#e8e6df] bg-[#faf9f6] shadow-[0_30px_90px_-20px_rgba(17,17,16,0.22)]"
          >
            <div className="flex items-center justify-between border-b border-[#e8e6df] px-6 py-4">
              <PatchLogo size="sm" />
              <button
                type="button"
                onClick={resetAndClose}
                aria-label="Close modal"
                className="rounded-full p-1.5 text-[#8b8980] transition-colors hover:bg-[#eceae3] hover:text-[#111110]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-7">
              {submitted ? (
                <div className="py-4 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-[#ddf272] text-[#2b3407]">
                    <Check className="h-5 w-5" />
                  </div>
                  <h3 className="font-serif text-3xl text-[#111110]">
                    {mode === "signin" ? "Demo link simulated" : "You are on the list"}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#5c5b55]">
                    This is a frontend preview of Patch°. No backend request was sent for{" "}
                    <span className="font-mono text-[#111110]">{email}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 py-3 text-sm font-medium text-[#faf9f6] transition-colors hover:bg-[#262624]"
                  >
                    Back to Patch°
                  </button>
                </div>
              ) : (
                <>
                  <h3 className="font-serif text-3xl leading-tight text-[#111110]">
                    {mode === "signin" ? (
                      <>
                        Sign in to your <em className="italic">workspace.</em>
                      </>
                    ) : (
                      <>
                        Request early <em className="italic">access.</em>
                      </>
                    )}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5c5b55]">
                    {mode === "signin"
                      ? "Enter your work email to continue. Authentication is simulated in this preview build."
                      : "Patch° is built for engineering teams who want a calm AI engineer inside their repository workflow."}
                  </p>

                  <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                    <div>
                      <label
                        htmlFor="patch-email"
                        className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8b8980]"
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
                        className="w-full rounded-full border border-[#dedbd2] bg-white px-4 py-3 text-sm text-[#111110] placeholder-[#a09d93] outline-none transition-all focus:border-[#111110] focus:ring-2 focus:ring-[#111110]/10"
                      />
                    </div>
                    <button
                      type="submit"
                      className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 py-3 text-sm font-medium text-[#faf9f6] transition-colors hover:bg-[#242422]"
                    >
                      {mode === "signin" ? "Continue with Email" : "Get started free"}
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </form>

                  <div className="mt-5 flex items-center gap-2 rounded-full border border-[#e8e6df] bg-white px-3.5 py-2 font-mono text-[11px] text-[#5c5b55]">
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-[#639b2d]" />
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
