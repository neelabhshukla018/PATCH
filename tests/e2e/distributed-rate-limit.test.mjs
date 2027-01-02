import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("Better Auth uses database-backed distributed rate limiting", () => {
  const authSrc = read("src/lib/auth.ts");
  assert.match(authSrc, /rateLimit:\s*\{[\s\S]*enabled:\s*true/);
  assert.match(authSrc, /storage:\s*"database"/);
  assert.doesNotMatch(authSrc, /storage:\s*"memory"/);
  assert.match(authSrc, /"\/email-otp\/send-verification-otp"/);
  assert.match(authSrc, /"\/sign-in\/email-otp"/);
});

test("Shared distributed rate limiter uses atomic Postgres upsert and fails closed", () => {
  const src = read("src/lib/rate-limit.ts");
  assert.match(src, /INSERT INTO "rate_limits"/);
  assert.match(src, /ON CONFLICT \("key"\) DO UPDATE/);
  assert.match(src, /LEAST\("rate_limits"\."count" \+ 1,/);
  assert.match(src, /RETURNING "count", "last_request"/);
  // Fail-closed: on catch, allowed must be false
  assert.match(src, /catch \(error\)[\s\S]*allowed:\s*false[\s\S]*unavailable:\s*true/);
  // Must not leak internal DB error details in HTTP response
  assert.match(src, /status:\s*503/);
  assert.match(src, /status:\s*429/);
  assert.match(src, /Retry-After/);
  assert.match(src, /X-RateLimit-Limit/);
  assert.match(src, /X-RateLimit-Remaining/);
});

test("agent/chat route uses distributed rate limiter instead of in-memory Map", () => {
  const src = read("src/app/api/projects/[projectId]/agent/chat/route.ts");
  assert.match(src, /checkDistributedRateLimit/);
  assert.match(src, /buildRateLimitResponse/);
  assert.doesNotMatch(src, /rateBuckets/);
  assert.doesNotMatch(src, /new Map</);
});

test("auth/email/start route enforces distributed IP rate limiting", () => {
  const src = read("src/app/api/auth/email/start/route.ts");
  assert.match(src, /checkDistributedRateLimit/);
  assert.match(src, /getClientIp/);
  assert.match(src, /auth:email-start:ip/);
});
