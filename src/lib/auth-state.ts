"use client";

const PENDING_EMAIL_KEY = "patch:pending-verification-email";
const PENDING_MODE_KEY = "patch:pending-verification-mode";
const RESEND_UNTIL_KEY = "patch:otp-resend-until";
const RESEND_COOLDOWN_SECONDS = 45;

export type VerificationMode = "login" | "signup";

export function setPendingVerificationEmail(
  email: string,
  mode: VerificationMode = "login"
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(PENDING_EMAIL_KEY, email.trim().toLowerCase());
    window.sessionStorage.setItem(PENDING_MODE_KEY, mode);
  } catch {
    // Ignore storage quota or privacy mode errors
  }
}

export function getPendingVerificationEmail(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(PENDING_EMAIL_KEY) ?? "";
  } catch {
    return "";
  }
}

export function getPendingVerificationMode(): VerificationMode {
  if (typeof window === "undefined") return "login";
  try {
    const raw = window.sessionStorage.getItem(PENDING_MODE_KEY);
    return raw === "signup" ? "signup" : "login";
  } catch {
    return "login";
  }
}

export function clearPendingVerificationEmail(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PENDING_EMAIL_KEY);
    window.sessionStorage.removeItem(PENDING_MODE_KEY);
    window.sessionStorage.removeItem(RESEND_UNTIL_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function startResendCooldown(seconds = RESEND_COOLDOWN_SECONDS): number {
  const until = Date.now() + seconds * 1000;
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(RESEND_UNTIL_KEY, String(until));
    } catch {
      // Ignore storage errors
    }
  }
  return seconds;
}

export function getRemainingResendCooldown(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = window.sessionStorage.getItem(RESEND_UNTIL_KEY);
    if (!raw) return 0;
    const remaining = Math.ceil((Number(raw) - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  } catch {
    return 0;
  }
}
