import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthEnv } from "@/lib/env";
import { getAuthIntentFromHeaders } from "@/lib/auth-intent";
import { getCurrentUserProfile } from "@/lib/session";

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
    <div className="flex min-h-screen items-center justify-center bg-[#faf9f6] text-[#111110]">
      <Suspense
        fallback={
          <div className="flex flex-col items-center gap-3">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#e8e6df] border-t-[#111110]" />
            <p className="font-mono text-xs tracking-wide text-[#5c5b55]">
              Preparing your workspace...
            </p>
          </div>
        }
      >
        <PostAuthRedirect />
      </Suspense>
    </div>
  );
}
