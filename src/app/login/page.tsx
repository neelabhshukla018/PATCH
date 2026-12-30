import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthFormSkeleton } from "@/components/skeletons";
import { getConfiguredProviders } from "@/lib/env";
import { getCurrentUserProfile } from "@/lib/session";

export const metadata: Metadata = {
  title: "Sign in — PATCH",
  description: "Sign in to continue building with PATCH.",
};

async function LoginContent() {
  const user = await getCurrentUserProfile();
  if (user) {
    redirect(user.onboardingCompleted ? "/workspace" : "/onboarding");
  }

  const providers = getConfiguredProviders();

  return (
    <Suspense fallback={<AuthFormSkeleton />}>
      <AuthForm mode="login" providers={providers} />
    </Suspense>
  );
}

export default function LoginPage() {
  return (
    <AuthShell>
      <Suspense fallback={<AuthFormSkeleton />}>
        <LoginContent />
      </Suspense>
    </AuthShell>
  );
}
