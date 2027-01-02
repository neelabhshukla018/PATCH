import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export interface RateLimitRule {
  /** Logical endpoint bucket name, e.g. "agent:chat" or "auth:email-start". */
  scope: string;
  /** Caller identifier (userId, IP, or combined key). */
  identifier: string;
  /** Rolling window duration in seconds. */
  windowSeconds: number;
  /** Maximum requests allowed within the window. */
  max: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
  unavailable?: boolean;
}

interface RateLimitRow {
  count: number | bigint;
  last_request: number | bigint | string;
}

/**
 * Extracts a best-effort client IP from standard reverse-proxy headers.
 * Never throws and normalizes empty values to "unknown".
 */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "unknown";
}

/**
 * Builds the canonical rate-limit key stored in `rate_limits.key`.
 */
export function buildRateLimitKey(scope: string, identifier: string): string {
  return `rl:${scope}:${identifier}`.slice(0, 255);
}

/**
 * Atomic, PostgreSQL-backed distributed rate limiter using the existing
 * `rate_limits` Prisma table (`RateLimit` model).
 *
 * Safe across multiple Node.js server processes and concurrent requests:
 * - Single atomic `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` statement.
 * - Caps stored counter at `max + 1` to avoid integer overflow under floods.
 * - Fails CLOSED on database errors (never silently bypasses limits).
 */
export async function checkDistributedRateLimit(
  rule: RateLimitRule
): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = Math.max(1, rule.windowSeconds) * 1000;
  const max = Math.max(1, rule.max);
  const key = buildRateLimitKey(rule.scope, rule.identifier);
  const id = randomUUID();

  try {
    const rows = await prisma.$queryRaw<RateLimitRow[]>`
      INSERT INTO "rate_limits" ("id", "key", "count", "last_request")
      VALUES (${id}::uuid, ${key}, 1, ${BigInt(now)})
      ON CONFLICT ("key") DO UPDATE
      SET
        "count" = CASE
          WHEN (${BigInt(now)} - "rate_limits"."last_request") >= ${BigInt(windowMs)} THEN 1
          ELSE LEAST("rate_limits"."count" + 1, ${max + 1})
        END,
        "last_request" = CASE
          WHEN (${BigInt(now)} - "rate_limits"."last_request") >= ${BigInt(windowMs)} THEN ${BigInt(now)}
          ELSE "rate_limits"."last_request"
        END
      RETURNING "count", "last_request"
    `;

    const row = rows[0];
    if (!row) {
      return {
        allowed: false,
        limit: max,
        remaining: 0,
        retryAfterSeconds: Math.max(1, rule.windowSeconds),
        resetAt: now + windowMs,
        unavailable: true,
      };
    }

    const count = Number(row.count);
    const lastRequest = Number(row.last_request);
    const resetAt = lastRequest + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    const allowed = count <= max;
    const remaining = Math.max(0, max - count);

    return {
      allowed,
      limit: max,
      remaining,
      retryAfterSeconds: allowed ? 0 : retryAfterSeconds,
      resetAt,
    };
  } catch (error) {
    console.error(
      "[rate-limit] Database rate-limit check failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    // Fail closed so transient DB errors never disable rate limiting.
    return {
      allowed: false,
      limit: max,
      remaining: 0,
      retryAfterSeconds: 5,
      resetAt: now + 5_000,
      unavailable: true,
    };
  }
}

/**
 * Returns a standardized HTTP 429 (or 503 when the store is unavailable)
 * without exposing any internal database details.
 */
export function buildRateLimitResponse(
  result: RateLimitResult,
  message = "Too many requests. Please wait a moment and try again."
): NextResponse {
  if (result.unavailable) {
    return NextResponse.json(
      {
        error: "Rate limiting service temporarily unavailable. Please retry shortly.",
        code: "RATE_LIMIT_UNAVAILABLE",
      },
      {
        status: 503,
        headers: {
          "Retry-After": String(result.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  return NextResponse.json(
    {
      error: message,
      code: "RATE_LIMITED",
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(result.retryAfterSeconds),
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
        "Cache-Control": "no-store",
      },
    }
  );
}
