"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mail,
} from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { getFriendlyAuthError } from "@/lib/auth-errors";
import {
  clearPendingVerificationEmail,
  getPendingVerificationEmail,
  getPendingVerificationMode,
  getRemainingResendCooldown,
  startResendCooldown,
  type VerificationMode,
} from "@/lib/auth-state";
import { VerifyEmailSkeleton } from "@/components/skeletons";

const OTP_LENGTH = 6;

export function VerifyEmailForm() {
  const router = useRouter();
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<VerificationMode>("login");
  const [digits, setDigits] = useState<string[]>(() =>
    Array.from({ length: OTP_LENGTH }, () => "")
  );
  const [cooldown, setCooldown] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const storedEmail = getPendingVerificationEmail();
      const storedMode = getPendingVerificationMode();
      setEmail(storedEmail);
      setMode(storedMode);
      setCooldown(getRemainingResendCooldown());
      setHydrated(true);
      if (storedEmail) {
        inputRefs.current[0]?.focus();
        router.prefetch(storedMode === "signup" ? "/onboarding" : "/workspace");
      }
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const code = digits.join("");
  const backRoute = mode === "signup" ? "/signup" : "/login";

  const verifyCode = useCallback(
    async (otpValue: string) => {
      if (!email || otpValue.length !== OTP_LENGTH || isVerifying || verified) {
        return;
      }

      setError(null);
      setStatusMessage(null);
      setIsVerifying(true);

      try {
        const { data, error: verifyError } = await authClient.signIn.emailOtp({
          email,
          otp: otpValue,
        });

        if (verifyError) {
          setError(getFriendlyAuthError(verifyError));
          setDigits(Array.from({ length: OTP_LENGTH }, () => ""));
          setIsVerifying(false);
          inputRefs.current[0]?.focus();
          return;
        }

        setVerified(true);
        setStatusMessage("Email verified. Taking you to PATCH...");
        clearPendingVerificationEmail();

        // /api/auth/email/start already enforced strict login vs signup separation,
        // so navigate directly instead of hopping through /auth/callback.
        const signedInUser = data?.user as
          | { onboardingCompleted?: boolean }
          | undefined;
        const nextRoute =
          signedInUser?.onboardingCompleted === true
            ? "/workspace"
            : "/onboarding";
        router.replace(nextRoute);
      } catch (err) {
        setError(
          getFriendlyAuthError(
            err instanceof Error ? err.message : "Verification failed."
          )
        );
        setIsVerifying(false);
      }
    },
    [email, isVerifying, router, verified]
  );

  const handleDigitChange = (index: number, rawValue: string) => {
    if (error) setError(null);
    if (statusMessage) setStatusMessage(null);

    const cleaned = rawValue.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits];
      next[index] = "";
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const next = [...digits];
      for (let i = 0; i < cleaned.length && index + i < OTP_LENGTH; i++) {
        next[index + i] = cleaned[i];
      }
      setDigits(next);
      const nextFocus = Math.min(index + cleaned.length, OTP_LENGTH - 1);
      inputRefs.current[nextFocus]?.focus();
      const joined = next.join("");
      if (joined.length === OTP_LENGTH) {
        void verifyCode(joined);
      }
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);

    if (index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    } else {
      const joined = next.join("");
      if (joined.length === OTP_LENGTH) {
        void verifyCode(joined);
      }
    }
  };

  const handleKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === "Backspace") {
      if (!digits[index] && index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = "";
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, OTP_LENGTH);
    if (!pasted) return;

    const next = Array.from({ length: OTP_LENGTH }, (_, i) => pasted[i] ?? "");
    setDigits(next);
    setError(null);
    setStatusMessage(null);

    const focusIdx = Math.min(pasted.length, OTP_LENGTH - 1);
    inputRefs.current[focusIdx]?.focus();

    if (pasted.length === OTP_LENGTH) {
      void verifyCode(pasted);
    }
  };

  const handleResend = async () => {
    if (!email || cooldown > 0 || isResending || verified) return;
    setError(null);
    setStatusMessage(null);
    setIsResending(true);

    try {
      const response = await fetch("/api/auth/email/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, mode }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
      };

      if (!response.ok) {
        setError(
          getFriendlyAuthError({
            code: data.code,
            message: data.error,
            status: response.status,
          })
        );
        setIsResending(false);
        return;
      }

      setCooldown(startResendCooldown(45));
      setDigits(Array.from({ length: OTP_LENGTH }, () => ""));
      setStatusMessage("A new 6-digit code has been sent.");
      inputRefs.current[0]?.focus();
    } catch (err) {
      setError(
        getFriendlyAuthError(
          err instanceof Error ? err.message : "Unable to resend code."
        )
      );
    } finally {
      setIsResending(false);
    }
  };

  const handleChangeEmail = () => {
    clearPendingVerificationEmail();
    router.push(backRoute);
  };

  if (!hydrated) {
    return <VerifyEmailSkeleton />;
  }

  if (!email) {
    return (
      <div className="card-float space-y-5 rounded-[24px] p-6 sm:p-8">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ddf272] text-[#2b3407]">
          <Mail className="h-4 w-4" />
        </div>
        <div className="space-y-2">
          <h1 className="font-serif text-[32px] font-normal leading-[1.08] tracking-[-0.02em] text-[#111110]">
            Enter your email first
          </h1>
          <p className="text-[14px] leading-[1.6] text-[#5c5b55]">
            We couldn&apos;t find a pending verification email for this session.
            Head back to request a fresh 6-digit code.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 text-[13.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#242422]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="card-float space-y-6 rounded-[24px] p-6 sm:p-8">
      <div className="space-y-2">
        <h1 className="font-serif text-[34px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[38px]">
          Check your email.
        </h1>
        <p className="text-[14px] leading-[1.6] text-[#5c5b55]">
          We sent a 6-digit verification code to{" "}
          <span className="font-mono text-[13px] font-medium text-[#111110]">
            {email || "your inbox"}
          </span>
          . It expires in 5 minutes.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-2xl border border-[#e7c4c2] bg-[#fbeceb] px-3.5 py-3 text-[13px] leading-[1.45] text-[#8f2d27]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8f2d27]" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && !error && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-2xl border border-[#cde0b4] bg-[#edf7e3] px-3.5 py-3 text-[13px] leading-[1.45] text-[#2f5e10]"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2f5e10]" />
          <span>{statusMessage}</span>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void verifyCode(code);
        }}
        className="space-y-5"
      >
        <fieldset disabled={isVerifying || verified} className="space-y-2">
          <legend className="text-[12.5px] font-medium text-[#5c5b55]">
            6-digit code
          </legend>
          <div className="grid grid-cols-6 gap-2 sm:gap-2.5">
            {digits.map((digit, index) => (
              <motion.input
                key={index}
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                pattern="\d*"
                maxLength={OTP_LENGTH}
                value={digit}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={handlePaste}
                aria-label={`Digit ${index + 1} of ${OTP_LENGTH}`}
                whileFocus={{ scale: 1.03 }}
                transition={{ duration: 0.12 }}
                className="h-12 w-full rounded-2xl border border-[#e4e2da] bg-[#faf9f6] text-center font-mono text-[20px] font-semibold text-[#111110] outline-none transition-colors hover:border-[#d8d5cb] focus:border-[#111110] focus:bg-white focus:ring-2 focus:ring-[#111110]/10 disabled:cursor-not-allowed disabled:opacity-50 sm:h-13"
              />
            ))}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={code.length !== OTP_LENGTH || isVerifying || verified}
          className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 text-[13.5px] font-medium text-[#faf9f6] shadow-[0_10px_24px_-10px_rgba(17,17,16,0.45)] transition-all duration-200 hover:bg-[#242422] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/30 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isVerifying ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Verifying code...</span>
            </>
          ) : verified ? (
            <>
              <CheckCircle2 className="h-4 w-4" />
              <span>Verified</span>
            </>
          ) : (
            <>
              <span>Verify &amp; continue</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
            </>
          )}
        </button>
      </form>

      <div className="flex items-center justify-between border-t border-[#efede6] pt-4 text-[12.5px]">
        <button
          type="button"
          onClick={handleChangeEmail}
          disabled={isVerifying || verified}
          className="inline-flex items-center gap-1.5 text-[#5c5b55] transition-colors hover:text-[#111110] disabled:opacity-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Change email
        </button>

        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={cooldown > 0 || isResending || isVerifying || verified}
          className="font-medium text-[#111110] transition-colors hover:underline disabled:cursor-not-allowed disabled:text-[#8b8980] disabled:no-underline"
        >
          {isResending
            ? "Sending..."
            : cooldown > 0
              ? `Resend in ${cooldown}s`
              : "Resend code"}
        </button>
      </div>
    </div>
  );
}
