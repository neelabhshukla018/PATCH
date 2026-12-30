import type { Metadata } from "next";
import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";

export const metadata: Metadata = {
  title: "Verify email — PATCH",
  description: "Enter the 6-digit code sent to your email to sign in to PATCH.",
};

export default function VerifyEmailPage() {
  return (
    <AuthShell>
      <VerifyEmailForm />
    </AuthShell>
  );
}
