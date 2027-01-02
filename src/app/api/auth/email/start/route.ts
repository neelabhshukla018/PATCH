import { NextResponse } from "next/server";
import { APIError } from "better-auth/api";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getAuthEnv } from "@/lib/env";
import {
  AUTH_INTENT_COOKIE_NAME,
  getAuthIntentCookieOptions,
  signAuthIntent,
} from "@/lib/auth-intent";
import { prisma } from "@/lib/prisma";
import {
  buildRateLimitResponse,
  checkDistributedRateLimit,
  getClientIp,
} from "@/lib/rate-limit";

const startEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Please enter your email address.")
    .email("Please enter a valid email address."),
  mode: z.enum(["login", "signup"]),
});

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = startEmailSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          code: "INVALID_EMAIL",
          error:
            parsed.error.issues[0]?.message ??
            "Please enter a valid email address.",
        },
        { status: 400 }
      );
    }

    const clientIp = getClientIp(request);
    const ipLimit = await checkDistributedRateLimit({
      scope: "auth:email-start:ip",
      identifier: clientIp,
      windowSeconds: 60,
      max: 10,
    });
    if (!ipLimit.allowed) {
      return buildRateLimitResponse(
        ipLimit,
        "Too many sign-in attempts. Please wait a moment and try again."
      );
    }

    const email = parsed.data.email.toLowerCase();
    const { mode } = parsed.data;
    const env = getAuthEnv();

    if (!env.resendApiKey) {
      return NextResponse.json(
        {
          code: "NOT_CONFIGURED",
          error:
            "Email delivery is not configured yet. Add RESEND_API_KEY in your environment.",
        },
        { status: 502 }
      );
    }

    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (mode === "login" && !existingUser) {
      return NextResponse.json(
        {
          code: "ACCOUNT_NOT_FOUND",
          error: "No account found. Please sign up first.",
        },
        { status: 404 }
      );
    }

    if (mode === "signup" && existingUser) {
      return NextResponse.json(
        {
          code: "ACCOUNT_EXISTS",
          error: "An account with this email already exists.",
        },
        { status: 409 }
      );
    }

    const signedIntent = signAuthIntent(mode, env.betterAuthSecret);

    // Send OTP via Better Auth's emailOTP plugin so hashing, expiry,
    // attempt limits, and rate limiting stay unified in one auth system.
    const forwardedHeaders = new Headers(request.headers);
    const existingCookie = forwardedHeaders.get("cookie");
    const intentCookiePair = `${AUTH_INTENT_COOKIE_NAME}=${encodeURIComponent(signedIntent)}`;
    forwardedHeaders.set(
      "cookie",
      existingCookie ? `${existingCookie}; ${intentCookiePair}` : intentCookiePair
    );

    await auth.api.sendVerificationOTP({
      body: {
        email,
        type: "sign-in",
      },
      headers: forwardedHeaders,
    });

    const response = NextResponse.json({ ok: true, mode, email });
    response.cookies.set(
      AUTH_INTENT_COOKIE_NAME,
      signedIntent,
      getAuthIntentCookieOptions(env.isProduction)
    );
    return response;
  } catch (error) {
    if (error instanceof APIError) {
      const status =
        typeof error.statusCode === "number" ? error.statusCode : 500;
      const body = error.body as { code?: string; message?: string } | undefined;
      return NextResponse.json(
        {
          code: body?.code ?? "AUTH_ERROR",
          error:
            body?.message ??
            error.message ??
            "Unable to send verification code right now.",
        },
        { status }
      );
    }

    console.error(
      "[auth/email/start] Failed to initiate email OTP:",
      error instanceof Error ? error.message : "unknown error"
    );
    return NextResponse.json(
      {
        code: "INTERNAL_ERROR",
        error: "Unable to send verification code right now. Please try again.",
      },
      { status: 500 }
    );
  }
}
