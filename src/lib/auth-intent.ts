import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

export const AUTH_INTENT_COOKIE_NAME = "patch_auth_intent";
const INTENT_TTL_MS = 10 * 60 * 1000; // 10 minutes

export type AuthIntent = "login" | "signup";

interface IntentPayload {
  intent: AuthIntent;
  exp: number;
}

function computeSignature(encodedPayload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(encodedPayload).digest();
}

export function signAuthIntent(intent: AuthIntent, secret: string): string {
  const payload: IntentPayload = {
    intent,
    exp: Date.now() + INTENT_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url"
  );
  const signature = computeSignature(encodedPayload, secret).toString(
    "base64url"
  );
  return `${encodedPayload}.${signature}`;
}

export function verifyAuthIntent(
  cookieValue: string | undefined,
  secret: string
): AuthIntent | null {
  if (!cookieValue) return null;

  const parts = cookieValue.split(".");
  if (parts.length !== 2) return null;

  const [encodedPayload, encodedSignature] = parts;
  if (!encodedPayload || !encodedSignature) return null;

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(encodedSignature, "base64url");
  } catch {
    return null;
  }

  const expectedSig = computeSignature(encodedPayload, secret);
  if (providedSig.length !== expectedSig.length) return null;
  if (!timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const raw = Buffer.from(encodedPayload, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as Partial<IntentPayload>;
    if (
      (parsed.intent !== "login" && parsed.intent !== "signup") ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed.intent;
  } catch {
    return null;
  }
}

export function parseCookieValue(
  cookieHeader: string | null | undefined,
  name: string
): string | undefined {
  if (!cookieHeader) return undefined;
  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export function getAuthIntentFromHeaders(
  headers: Headers | null | undefined,
  secret: string
): AuthIntent | null {
  if (!headers) return null;
  const raw = parseCookieValue(headers.get("cookie"), AUTH_INTENT_COOKIE_NAME);
  return verifyAuthIntent(raw, secret);
}

export function getAuthIntentCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction,
    path: "/",
    maxAge: Math.floor(INTENT_TTL_MS / 1000),
  };
}

export function getClearAuthIntentCookieOptions(isProduction: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction,
    path: "/",
    maxAge: 0,
  };
}
