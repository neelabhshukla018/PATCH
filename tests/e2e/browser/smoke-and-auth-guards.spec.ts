import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { evaluateStagingSafety } from "../staging-guard.mjs";

const SCREENSHOT_DIR = path.join(
  process.cwd(),
  "artifacts/production-acceptance/screenshots"
);

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

function attachDiagnostics(page: import("@playwright/test").Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("requestfailed", (req) => {
    // Ignore aborted navigations triggered by redirects
    const reason = req.failure()?.errorText ?? "failed";
    if (!reason.includes("ERR_ABORTED")) {
      failedRequests.push(`${req.method()} ${req.url()} -> ${reason}`);
    }
  });

  return { consoleErrors, pageErrors, failedRequests };
}

test("Health probes respond accurately without exposing secrets", async ({ request }) => {
  const live = await request.get("/api/health?probe=live");
  expect(live.status()).toBe(200);
  expect(live.headers()["cache-control"]).toContain("no-store");
  const liveJson = await live.json();
  expect(liveJson.status).toBe("ok");
  expect(liveJson.alive).toBe(true);

  const ready = await request.get("/api/health");
  expect([200, 503]).toContain(ready.status());
  expect(ready.headers()["cache-control"]).toContain("no-store");
  const readyJson = await ready.json();
  expect(readyJson).toHaveProperty("database");
  expect(readyJson).toHaveProperty("databaseLatencyMs");
  const raw = JSON.stringify(readyJson);
  expect(raw).not.toContain("DATABASE_URL");
  expect(raw).not.toContain("neon.tech");
  expect(raw).not.toContain("postgresql://");
});

test("Landing page loads cleanly in real Chromium", async ({ page }) => {
  const diag = attachDiagnostics(page);

  const res = await page.goto("/", { waitUntil: "networkidle" });
  expect(res?.status()).toBe(200);
  await expect(page).toHaveTitle(/PATCH/i);
  await expect(page.locator("body")).toBeVisible();

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, "00-landing-page.png"),
    fullPage: true,
  });

  expect(diag.pageErrors, `Page errors: ${diag.pageErrors.join("; ")}`).toEqual([]);
  expect(diag.failedRequests, `Failed requests: ${diag.failedRequests.join("; ")}`).toEqual([]);
});

test("Scenario 1 (Unauthenticated half) — Login UI, validation, auth intent, and route guards", async ({
  page,
  request,
}) => {
  const diag = attachDiagnostics(page);

  // Navigate to login
  const loginRes = await page.goto("/login", { waitUntil: "networkidle" });
  expect(loginRes?.status()).toBe(200);

  const emailInput = page.locator('input[type="email"]');
  await expect(emailInput).toBeVisible();

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, "01-login-page.png"),
    fullPage: true,
  });

  // Trigger invalid email validation client-side using the email submit button
  // (not the OAuth buttons which also match "Continue").
  await emailInput.fill("not-an-email");
  const emailSubmitBtn = page.getByRole("button", { name: /continue with email/i });
  await expect(emailSubmitBtn).toBeEnabled();
  await emailSubmitBtn.click();
  await expect(page.getByText(/please enter a valid email/i)).toBeVisible();

  // Protected route redirects unauthenticated browser to /login
  await page.goto("/workspace", { waitUntil: "networkidle" });
  expect(page.url()).toContain("/login");

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, "01-protected-redirect.png"),
    fullPage: true,
  });

  // Protected API routes return 401
  const fakeProjectId = "00000000-0000-0000-0000-000000000001";
  const fakeId = "00000000-0000-0000-0000-000000000002";

  const apiChecks = [
    ["GET", "/api/projects"],
    ["GET", `/api/projects/${fakeProjectId}`],
    ["GET", `/api/projects/${fakeProjectId}/agent/conversations`],
    ["GET", `/api/projects/${fakeProjectId}/agent/executions`],
    ["GET", `/api/projects/${fakeProjectId}/agent/executions/${fakeId}/events`],
    ["GET", `/api/projects/${fakeProjectId}/verification/${fakeId}/events`],
    ["POST", `/api/projects/${fakeProjectId}/agent/chat`],
    ["GET", `/api/projects/${fakeProjectId}/recovery`],
    ["GET", `/api/projects/${fakeProjectId}/engineering-review`],
  ] as const;

  for (const [method, url] of apiChecks) {
    const resp =
      method === "POST"
        ? await request.post(url, { data: { message: "unauth probe" } })
        : await request.get(url);
    expect(resp.status(), `${method} ${url} should reject unauthenticated access`).toBe(401);
  }

  expect(diag.pageErrors, `Page errors: ${diag.pageErrors.join("; ")}`).toEqual([]);
});

test("Distributed rate limiting enforces HTTP 429 on /api/auth/email/start across requests", async ({
  request,
}) => {
  const stagingSafety = evaluateStagingSafety(process.env);
  test.skip(
    !stagingSafety.allowed,
    `BLOCKED (fail-closed staging guard): ${stagingSafety.reasons.join(" ")}`
  );

  // Send syntactically valid non-existent email in login mode (404, no email sent).
  // After 10 requests in 60s from same IP, distributed limiter must return 429.
  const statuses: number[] = [];
  for (let i = 0; i < 12; i += 1) {
    const res = await request.post("/api/auth/email/start", {
      headers: {
        "x-forwarded-for": "203.0.113.99",
      },
      data: {
        email: "nonexistent-rate-limit-probe@example.invalid",
        mode: "login",
      },
    });
    statuses.push(res.status());
    if (res.status() === 429) {
      expect(res.headers()["retry-after"]).toBeTruthy();
      expect(res.headers()["x-ratelimit-limit"]).toBe("10");
      break;
    }
  }
  expect(
    statuses.includes(429),
    `Expected HTTP 429 after 10 attempts, saw: ${statuses.join(",")}`
  ).toBe(true);
});
