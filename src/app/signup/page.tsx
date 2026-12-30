import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthFormSkeleton } from "@/components/skeletons";
import { getConfiguredProviders } from "@/lib/env";
import { getCurrentUserProfile } from "@/lib/session";

export const metadata: Metadata = {
  title: "Create account — PATCH",
  description: "Create your PATCH account and start building smarter.",
};

async function SignupContent() {
  const user = await getCurrentUserProfile();
  if (user) {
    redirect(user.onboardingCompleted ? "/workspace" : "/onboarding");
  }

  const providers = getConfiguredProviders();

  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <AuthForm mode="signup" providers={providers} />
    </Suspense>
  );
}

export default function SignupPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthFormSkeleton />}>
        <SignupContent />
      </Suspense>
    </AuthShell>
  );
}
