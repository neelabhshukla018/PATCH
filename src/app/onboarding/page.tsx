import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { OnboardingForm } from "@/components/auth/onboarding-form";
import { requireAuthenticatedUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Set up your profile — PATCH",
  description: "Finish setting up your PATCH developer workspace.",
};

async function OnboardingContent() {
  const user = await requireAuthenticatedUser();
  if (user.onboardingCompleted) {
    redirect("/workspace");
  }

  return (
    <OnboardingForm
      initialName={user.name || ""}
      initialUsername={user.username || ""}
      email={user.email}
    />
  );
}

export default function OnboardingPage() {
  return (
    <AuthShell>
      <Suspense
        fallback={
          <div className="h-[380px] animate-pulse rounded-[24px] border border-[#e8e6df] bg-white" />
        }
      >
        <OnboardingContent />
      </Suspense>
    </AuthShell>
  );
}
