export function getFriendlyAuthError(
  error: { message?: string | null; code?: string | null; status?: number } | string | null | undefined
): string {
  if (!error) return "Something went wrong. Please try again.";

  const code = typeof error === "string" ? error : error.code ?? "";
  const message = typeof error === "string" ? error : error.message ?? "";
  const normalizedCode = code.toLowerCase();
  const normalizedMessage = message.toLowerCase();

  // Strict sign-in / sign-up separation errors
  if (
    normalizedCode === "signup_disabled" ||
    normalizedCode === "account_not_found" ||
    normalizedMessage.includes("signup disabled") ||
    normalizedMessage.includes("no account found")
  ) {
    return "No account found. Please sign up first.";
  }

  if (
    normalizedCode === "account_exists" ||
    normalizedMessage.includes("already exists")
  ) {
    return "An account with this email already exists.";
  }

  // OAuth errors from callback redirects
  if (
    normalizedCode.includes("access_denied") ||
    normalizedCode.includes("cancelled") ||
    normalizedMessage.includes("access_denied")
  ) {
    return "Sign-in was cancelled. You can try again whenever you're ready.";
  }

  if (
    normalizedCode.includes("email_not_found") ||
    normalizedMessage.includes("email not found") ||
    normalizedMessage.includes("missing email")
  ) {
    return "We couldn't verify an email address from this provider. Make sure your account has a verified email or continue with Email OTP.";
  }

  if (
    normalizedCode.includes("account_not_linked") ||
    normalizedMessage.includes("different email") ||
    normalizedMessage.includes("already linked")
  ) {
    return "This email is already associated with another sign-in method. Please use your original provider.";
  }

  if (normalizedCode.includes("state_mismatch") || normalizedCode.includes("state_not_found")) {
    return "Your sign-in session expired. Please try again.";
  }

  if (normalizedCode.includes("provider_not_found") || normalizedCode.includes("invalid_provider")) {
    return "This sign-in provider isn't configured right now. Please try another method.";
  }

  // OTP errors
  if (normalizedCode.includes("invalid_otp") || normalizedMessage.includes("invalid otp")) {
    return "That verification code isn't valid. Double-check the 6 digits and try again.";
  }

  if (normalizedCode.includes("otp_expired") || normalizedMessage.includes("expired")) {
    return "That code has expired. Request a fresh 6-digit code to continue.";
  }

  if (
    normalizedCode.includes("too_many_attempts") ||
    normalizedMessage.includes("too many attempts") ||
    normalizedMessage.includes("maximum attempts")
  ) {
    return "Too many incorrect attempts. Please request a new verification code.";
  }

  // Rate limits
  if (
    (typeof error !== "string" && error.status === 429) ||
    normalizedCode.includes("too_many_requests") ||
    normalizedMessage.includes("rate limit") ||
    normalizedMessage.includes("too many requests")
  ) {
    return "Too many requests right now. Please wait a minute before trying again.";
  }

  // Email delivery restrictions
  if (
    normalizedCode === "restricted_recipient" ||
    normalizedMessage.includes("test mode") ||
    normalizedMessage.includes("verify a custom sender domain")
  ) {
    return "Email delivery is restricted in Resend test mode. Verify a custom domain or use the authorized Resend account email.";
  }

  if (
    normalizedCode === "not_configured" ||
    normalizedMessage.includes("not configured")
  ) {
    return "Email delivery isn't configured on this environment yet. Use Google or GitHub sign-in instead.";
  }

  if (
    normalizedCode === "delivery_failed" ||
    normalizedMessage.includes("unable to deliver")
  ) {
    return "We couldn't send the verification email right now. Please try again shortly.";
  }

  if (normalizedMessage.includes("invalid email")) {
    return "Please enter a valid email address.";
  }

  if (normalizedMessage.includes("network") || normalizedMessage.includes("fetch")) {
    return "Network error. Check your connection and try again.";
  }

  return "We couldn't complete authentication. Please try again.";
}
