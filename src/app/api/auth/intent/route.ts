import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthEnv } from "@/lib/env";
import {
  AUTH_INTENT_COOKIE_NAME,
  getAuthIntentCookieOptions,
  getClearAuthIntentCookieOptions,
  signAuthIntent,
} from "@/lib/auth-intent";

const intentSchema = z.object({
  intent: z.enum(["login", "signup"]),
});

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const parsed = intentSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid authentication intent." },
      { status: 400 }
    );
  }

  const env = getAuthEnv();
  const signed = signAuthIntent(parsed.data.intent, env.betterAuthSecret);
  const response = NextResponse.json({ ok: true, intent: parsed.data.intent });
  response.cookies.set(
    AUTH_INTENT_COOKIE_NAME,
    signed,
    getAuthIntentCookieOptions(env.isProduction)
  );
  return response;
}

export async function DELETE() {
  const env = getAuthEnv();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    AUTH_INTENT_COOKIE_NAME,
    "",
    getClearAuthIntentCookieOptions(env.isProduction)
  );
  return response;
}
