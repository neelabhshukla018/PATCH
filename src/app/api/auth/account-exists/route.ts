import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getAuthEnv } from "@/lib/env";
import {
  AUTH_INTENT_COOKIE_NAME,
  getClearAuthIntentCookieOptions,
} from "@/lib/auth-intent";

/**
 * Called when an already-registered user attempts to register again
 * via OAuth from /signup. Clears the transient session & intent cookie
 * and sends them back to /signup with an explicit account_exists error.
 */
export async function GET(request: Request) {
  const env = getAuthEnv();

  try {
    await auth.api.signOut({
      headers: request.headers,
    });
  } catch {
    // Proceed with redirect even if no active session existed
  }

  const redirectUrl = new URL("/signup?error=account_exists", request.url);
  const response = NextResponse.redirect(redirectUrl);
  response.cookies.set(
    AUTH_INTENT_COOKIE_NAME,
    "",
    getClearAuthIntentCookieOptions(env.isProduction)
  );
  return response;
}
