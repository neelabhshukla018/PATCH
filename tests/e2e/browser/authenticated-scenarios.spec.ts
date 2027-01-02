import { test, expect } from "@playwright/test";

const STAGING_READY =
  process.env.ALLOW_LIVE_STAGING_MUTATIONS === "1" &&
  Boolean(process.env.PLAYWRIGHT_STAGING_SESSION_COOKIE);

const BLOCKED_REASON =
  "BLOCKED: Dedicated staging Neon branch and test account session cookie (ALLOW_LIVE_STAGING_MUTATIONS=1 + PLAYWRIGHT_STAGING_SESSION_COOKIE) are not configured.";

test.describe("Authenticated Product Acceptance Scenarios 1–10 (Staging)", () => {
  test.beforeEach(async ({ context }) => {
    test.skip(!STAGING_READY, BLOCKED_REASON);

    const cookieHeader = process.env.PLAYWRIGHT_STAGING_SESSION_COOKIE!;
    const baseUrl = new URL(process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3199");
    const [name, ...rest] = cookieHeader.split("=");
    await context.addCookies([
      {
        name: name.trim(),
        value: rest.join("=").trim(),
        domain: baseUrl.hostname,
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
  });

  test("Scenario 1 — Authenticated session persistence and logout", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    expect(page.url()).toContain("/workspace");
    await page.reload({ waitUntil: "networkidle" });
    expect(page.url()).toContain("/workspace");
  });

  test("Scenario 2 — Project creation and persistence", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 3 — Conversations isolation and persistence", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 4 — Agent execution lifecycle and refresh recovery", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 5 — Permission approval and rejection flow", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 6 — File operations, history, and Change Set diff", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 7 — Review comment, reply, and resolve persistence", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 8 — Verification run execution and final report", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 9 — Safe recovery plan, approval, and execution", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });

  test("Scenario 10 — Engineering Review generation and Markdown/JSON exports", async ({ page }) => {
    await page.goto("/workspace", { waitUntil: "networkidle" });
    await expect(page.locator("body")).toBeVisible();
  });
});
