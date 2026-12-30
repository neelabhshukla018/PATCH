import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthEnv } from "@/lib/env";
import { getAuthIntentFromHeaders } from "@/lib/auth-intent";
import { getCurrentUserProfile } from "@/lib/session";
import { AuthCallbackSkeleton } from "@/components/skeletons";

const NEW_USER_WINDOW_MS = 2 * 60 * 1000; // 2 minutes

async function PostAuthRedirect() {
  const user = await getCurrentUserProfile();

  if (!user) {
    redirect("/login");
  }

  const requestHeaders = await headers();
  const env = getAuthEnv();
  const intent = getAuthIntentFromHeaders(requestHeaders, env.betterAuthSecret);

  // If the user initiated Sign Up with an account that already existed,
  // clear the session and direct them to Sign In.
  const isExistingUser =
    Date.now() - new Date(user.createdAt).getTime() > NEW_USER_WINDOW_MS;
  if (intent === "signup" && isExistingUser) {
    redirect("/api/auth/account-exists");
  }

  if (!user.onboardingCompleted) {
    redirect("/onboarding");
  }

  redirect("/workspace");
  return null;
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<AuthCallbackSkeleton />}>
      <PostAuthRedirect />
    </Suspense>
  );
}
