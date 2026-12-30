"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Loader2 } from "lucide-react";
import { z } from "zod";
import { authClient } from "@/lib/auth-client";
import { getFriendlyAuthError } from "@/lib/auth-errors";
import {
  setPendingVerificationEmail,
  startResendCooldown,
} from "@/lib/auth-state";
import { GitHubIcon, GoogleIcon } from "@/components/auth/auth-icons";

const emailSchema = z
  .string()
  .trim()
  .min(1, "Please enter your email address.")
  .email("Please enter a valid email address.");

interface AuthFormProps {
  mode: "login" | "signup";
  providers: {
    google: boolean;
    github: boolean;
    email: boolean;
  };
}

type SpecialNotice =
  | { type: "no_account" }
  | { type: "account_exists" }
  | null;

export function AuthForm({ mode, providers }: AuthFormProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [specialNotice, setSpecialNotice] = useState<SpecialNotice>(null);
  const [loadingMethod, setLoadingMethod] = useState<
    "google" | "github" | "email" | null
  >(null);

  const isLogin = mode === "login";
  const urlError = searchParams.get("error");
  const normalizedUrlError = urlError?.toLowerCase() ?? "";

  const derivedUrlNotice: SpecialNotice =
    normalizedUrlError === "signup_disabled" ||
      normalizedUrlError === "account_not_found"
      ? { type: "no_account" }
      : normalizedUrlError === "account_exists"
        ? { type: "account_exists" }
        : null;

  const activeNotice = specialNotice ?? derivedUrlNotice;
  const urlErrorMessage =
    urlError && !derivedUrlNotice
      ? getFriendlyAuthError({ code: urlError, message: urlError })
      : null;
  const activeError = activeNotice ? null : (error ?? urlErrorMessage);

  const isBusy = loadingMethod !== null;
  const intentPromiseRef = useRef<Promise<boolean> | null>(null);
  const intentReadyRef = useRef(false);

  // Pre-set the signed auth intent cookie on mount and prefetch /verify-email
  // so OAuth and email transitions skip an extra sequential round-trip.
  useEffect(() => {
    let active = true;
    intentReadyRef.current = false;

    const request = fetch("/api/auth/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: mode }),
    })
      .then((res) => {
        if (active && res.ok) {
          intentReadyRef.current = true;
        }
        return res.ok;
      })
      .catch(() => false);

    intentPromiseRef.current = request;
    router.prefetch("/verify-email");

    return () => {
      active = false;
    };
  }, [mode, router]);

  const handleOAuth = async (provider: "google" | "github") => {
    if (isBusy) return;
    setError(null);
    setSpecialNotice(null);
    setLoadingMethod(provider);

    try {
      // Ensure server-signed registration intent cookie is set; usually already done on mount
      let intentOk = intentReadyRef.current;
      if (!intentOk && intentPromiseRef.current) {
        intentOk = await intentPromiseRef.current;
      }
      if (!intentOk) {
        const intentRes = await fetch("/api/auth/intent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ intent: mode }),
        });
        intentOk = intentRes.ok;
      }

      if (!intentOk) {
        setError("Unable to initialize sign-in. Please try again.");
        setLoadingMethod(null);
        return;
      }

      const result = await authClient.signIn.social({
        provider,
        callbackURL: "/auth/callback",
        newUserCallbackURL: "/onboarding",
        errorCallbackURL: isLogin ? "/login" : "/signup",
        requestSignUp: !isLogin,
      });

      if (result?.error) {
        const code = (result.error.code ?? "").toLowerCase();
        if (code === "signup_disabled" || code === "account_not_found") {
          setSpecialNotice({ type: "no_account" });
        } else if (code === "account_exists") {
          setSpecialNotice({ type: "account_exists" });
        } else {
          setError(getFriendlyAuthError(result.error));
        }
        setLoadingMethod(null);
      }
    } catch (err) {
      setError(
        getFriendlyAuthError(
          err instanceof Error ? err.message : "OAuth sign-in failed."
        )
      );
      setLoadingMethod(null);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;

    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ?? "Please enter a valid email address."
      );
      return;
    }

    const normalizedEmail = parsed.data.toLowerCase();
    setError(null);
    setSpecialNotice(null);
    setLoadingMethod("email");

    try {
      const response = await fetch("/api/auth/email/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: normalizedEmail,
          mode,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        code?: string;
        error?: string;
      };

      if (!response.ok) {
        if (data.code === "ACCOUNT_NOT_FOUND") {
          setSpecialNotice({ type: "no_account" });
        } else if (data.code === "ACCOUNT_EXISTS") {
          setSpecialNotice({ type: "account_exists" });
        } else {
          setError(
            getFriendlyAuthError({
              code: data.code,
              message: data.error,
              status: response.status,
            })
          );
        }
        setLoadingMethod(null);
        return;
      }

      setPendingVerificationEmail(normalizedEmail, mode);
      startResendCooldown(45);
      router.push("/verify-email");
    } catch (err) {
      setError(
        getFriendlyAuthError(
          err instanceof Error ? err.message : "Unable to send code."
        )
      );
      setLoadingMethod(null);
    }
  };

  return (
    <div className="card-float rounded-[24px] p-6 sm:p-8">
      <div className="space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-balance font-serif text-[34px] font-normal leading-[1.06] tracking-[-0.02em] text-[#111110] sm:text-[38px]">
            {isLogin ? "Welcome back." : "Build something extraordinary."}
          </h1>
          <p className="mx-auto max-w-xs text-balance text-[14px] leading-[1.6] text-[#5c5b55]">
            {isLogin
              ? "Sign in to continue building with PATCH."
              : "Create your PATCH account and start building smarter."}
          </p>
        </div>

        {/* Strict Sign In / Sign Up separation notices */}
        {activeNotice?.type === "no_account" && (
          <div
            role="alert"
            aria-live="polite"
            className="space-y-3 rounded-2xl border border-[#fac59f] bg-[#fff7f0] p-4"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#9c4c14]" />
              <div className="space-y-1">
                <p className="text-[13.5px] font-semibold text-[#472108]">
                  No account found. Please sign up first.
                </p>
                <p className="text-[12.5px] leading-[1.5] text-[#6d3e1e]">
                  It looks like you don&apos;t have a PATCH account yet. Create
                  one to get started.
                </p>
              </div>
            </div>
            <Link
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#242422]"
            >
              Create Account
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {activeNotice?.type === "account_exists" && (
          <div
            role="alert"
            aria-live="polite"
            className="space-y-3 rounded-2xl border border-[#c9bef7] bg-[#f7f5ff] p-4"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#45318c]" />
              <div className="space-y-1">
                <p className="text-[13.5px] font-semibold text-[#25194d]">
                  An account with this email already exists.
                </p>
                <p className="text-[12.5px] leading-[1.5] text-[#4b3b7d]">
                  Please sign in to continue.
                </p>
              </div>
            </div>
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-[#111110] px-4 py-2 text-[12.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#242422]"
            >
              Sign In
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            aria-live="polite"
            className="flex items-start gap-2.5 rounded-2xl border border-[#e7c4c2] bg-[#fbeceb] px-3.5 py-3 text-[13px] leading-[1.45] text-[#8f2d27]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#8f2d27]" />
            <span>{activeError}</span>
          </div>
        )}

        {/* OAuth Providers */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => handleOAuth("google")}
            disabled={isBusy || !providers.google}
            className="flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-[#d5e2fb] bg-[#eef3fd] px-4 text-[13.5px] font-medium text-[#1f4d99] shadow-[0_2px_6px_-2px_rgba(66,133,244,0.16)] transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[#c3d5f8] hover:bg-[#e4ecfb] hover:shadow-[0_4px_10px_-3px_rgba(66,133,244,0.22)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4285F4]/30 focus-visible:ring-offset-2 active:translate-y-0 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMethod === "google" ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#1f4d99]" />
            ) : (
              <GoogleIcon className="h-4 w-4 shrink-0" />
            )}
            <span>Continue with Google</span>
          </button>

          <button
            type="button"
            onClick={() => handleOAuth("github")}
            disabled={isBusy || !providers.github}
            className="flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-[#dcdfe4] bg-[#f1f2f4] px-4 text-[13.5px] font-medium text-[#24292F] shadow-[0_2px_6px_-2px_rgba(36,41,47,0.12)] transition-all duration-300 ease-out hover:-translate-y-0.5 hover:border-[#cfd3da] hover:bg-[#e7e9ed] hover:shadow-[0_4px_10px_-3px_rgba(36,41,47,0.18)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24292F]/25 focus-visible:ring-offset-2 active:translate-y-0 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMethod === "github" ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#24292F]" />
            ) : (
              <GitHubIcon className="h-4 w-4 shrink-0 text-[#24292F]" />
            )}
            <span>Continue with GitHub</span>
          </button>
        </div>

        {/* Divider */}
        <div className="relative flex items-center py-0.5" aria-hidden="true">
          <div className="h-px w-full bg-[#e8e6df]" />
          <span className="shrink-0 bg-white px-3 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#8b8980]">
            or
          </span>
          <div className="h-px w-full bg-[#e8e6df]" />
        </div>

        {/* Passwordless Email OTP Form */}
        <form onSubmit={handleEmailSubmit} noValidate className="space-y-3.5">
          <div className="space-y-1.5">
            <label
              htmlFor="auth-email"
              className="block text-[12.5px] font-medium text-[#5c5b55]"
            >
              Email address
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
                if (specialNotice) setSpecialNotice(null);
              }}
              disabled={isBusy}
              aria-invalid={Boolean(error)}
              className="h-11 w-full rounded-full border border-[#e4e2da] bg-[#faf9f6] px-4 text-[14px] text-[#111110] placeholder-[#8b8980] outline-none transition-colors hover:border-[#d8d5cb] focus:border-[#111110] focus:bg-white focus:ring-2 focus:ring-[#111110]/10 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <button
            type="submit"
            disabled={isBusy || !email.trim()}
            className="group flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#111110] px-5 text-[13.5px] font-medium text-[#faf9f6] shadow-[0_10px_24px_-10px_rgba(17,17,16,0.45)] transition-all duration-200 hover:bg-[#242422] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#111110]/30 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMethod === "email" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Sending code...</span>
              </>
            ) : (
              <>
                <span>Continue with Email</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </button>

          {!providers.email && (
            <p className="text-[11.5px] text-[#8b8980]">
              Email delivery is not configured on this environment yet.
            </p>
          )}
        </form>

        {/* Switch between Login and Signup */}
        <p className="pt-1 text-center text-[13px] text-[#5c5b55]">
          {isLogin ? "New to PATCH?" : "Already have an account?"}{" "}
          <Link
            href={isLogin ? "/signup" : "/login"}
            className="font-medium text-[#111110] underline decoration-[#d8d5cb] underline-offset-4 transition-colors hover:decoration-[#111110]"
          >
            {isLogin ? "Create Account" : "Sign In"}
          </Link>
        </p>
      </div>
    </div>
  );
}
