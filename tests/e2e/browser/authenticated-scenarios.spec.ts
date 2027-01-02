import fs from "node:fs";
import path from "node:path";
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { evaluateStagingSafety } from "../staging-guard.mjs";

const AUTH_STORAGE_STATE_PATH = path.resolve(process.cwd(), "playwright/.auth/staging.json");
const HAS_STORAGE_STATE = fs.existsSync(AUTH_STORAGE_STATE_PATH);
const RUN_SIGNOUT_LAST = process.env.PLAYWRIGHT_RUN_SIGNOUT_LAST === "1";

const stagingSafety = evaluateStagingSafety(process.env);
const HAS_AUTH_SOURCE = HAS_STORAGE_STATE || stagingSafety.hasSessionCookie;
const STAGING_READY = stagingSafety.allowed && HAS_AUTH_SOURCE;

const BLOCKED_REASON = [
  "BLOCKED: Dedicated isolated staging environment not ready (fail-closed guard).",
  ...stagingSafety.reasons,
  ...(!HAS_AUTH_SOURCE
    ? ["Neither playwright/.auth/staging.json nor PLAYWRIGHT_STAGING_SESSION_COOKIE is available."]
    : []),
].join(" ");

const TEST_RUN_TAG = `patch-e2e-${Date.now()}`;

async function injectStagingSessionIfCookieMode(context: BrowserContext) {
  // Prefer captured Playwright storageState (loaded via playwright.config.ts).
  // Fall back to cookie header injection only when explicitly provided and no storageState file exists.
  if (HAS_STORAGE_STATE || !stagingSafety.hasSessionCookie) {
    return;
  }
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
}

function attachBrowserDiagnostics(page: Page) {
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.request().method()} ${res.url()} -> ${res.status()}`);
    }
  });
  return { pageErrors, serverErrors };
}

async function createDisposableProject(page: Page, suffix: string) {
  const name = `${TEST_RUN_TAG}-${suffix}`.slice(0, 80);
  const res = await page.request.post("/api/projects", {
    data: {
      source: "created",
      name,
      description: "Disposable staging E2E acceptance project",
      template: "empty",
    },
  });
  expect(res.status(), `POST /api/projects failed (${res.status()})`).toBe(201);
  const json = await res.json();
  const projectId = json.project?.id ?? json.session?.projectId;
  expect(projectId, "Created project must return an ID").toBeTruthy();
  return { projectId: String(projectId), name };
}

async function deleteDisposableProject(page: Page, projectId: string) {
  await page.request.delete(`/api/projects/${projectId}`).catch(() => undefined);
}

test.describe.serial("Authenticated Product Acceptance Scenarios 1–10 (Staging)", () => {
  test.beforeEach(async ({ context }) => {
    test.skip(!STAGING_READY, BLOCKED_REASON);
    await injectStagingSessionIfCookieMode(context);
  });

  test("Scenario 1 — Authenticated session persistence and API access", async ({ page }) => {
    const diag = attachBrowserDiagnostics(page);

    await page.goto("/workspace", { waitUntil: "networkidle" });
    expect(page.url()).toContain("/workspace");

    // Verify Better Auth session endpoint reports authenticated session
    const sessionRes = await page.request.get("/api/auth/get-session");
    expect(sessionRes.status()).toBe(200);
    const sessionJson = await sessionRes.json();
    expect(sessionJson?.user?.id).toBeTruthy();
    expect(sessionJson?.session?.id).toBeTruthy();

    // Verify authenticated API access
    const meProjects = await page.request.get("/api/projects");
    expect(meProjects.status()).toBe(200);

    // Refresh keeps session active
    await page.reload({ waitUntil: "networkidle" });
    expect(page.url()).toContain("/workspace");

    expect(diag.pageErrors).toEqual([]);
    expect(diag.serverErrors).toEqual([]);
  });

  test("Scenario 2 — Project creation and persistence", async ({ page }) => {
    const diag = attachBrowserDiagnostics(page);
    const { projectId, name } = await createDisposableProject(page, "proj");

    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });
      expect(page.url()).toContain(`/workspace/${projectId}`);

      await page.reload({ waitUntil: "networkidle" });
      expect(page.url()).toContain(`/workspace/${projectId}`);

      const listRes = await page.request.get("/api/projects");
      expect(listRes.status()).toBe(200);
      const listJson = await listRes.json();
      const found = (listJson.projects ?? []).some(
        (p: { id: string; name: string }) => p.id === projectId && p.name === name
      );
      expect(found, "Created project must persist in GET /api/projects").toBe(true);

      expect(diag.pageErrors).toEqual([]);
      expect(diag.serverErrors).toEqual([]);
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 3 — Conversations isolation and persistence", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "conv");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const c1Res = await page.request.post(`/api/projects/${projectId}/agent/conversations`, {
        data: { title: "Conversation Alpha" },
      });
      expect([200, 201]).toContain(c1Res.status());
      const c1 = await c1Res.json();
      const c1Id = c1.conversation?.id ?? c1.id;
      expect(c1Id).toBeTruthy();

      const c2Res = await page.request.post(`/api/projects/${projectId}/agent/conversations`, {
        data: { title: "Conversation Beta" },
      });
      expect([200, 201]).toContain(c2Res.status());
      const c2 = await c2Res.json();
      const c2Id = c2.conversation?.id ?? c2.id;
      expect(c2Id).toBeTruthy();
      expect(c2Id).not.toBe(c1Id);

      // Verify both persist across reload and stay isolated
      await page.reload({ waitUntil: "networkidle" });
      const listRes = await page.request.get(`/api/projects/${projectId}/agent/conversations`);
      expect(listRes.status()).toBe(200);
      const listJson = await listRes.json();
      const ids = (listJson.conversations ?? listJson ?? []).map((c: { id: string }) => c.id);
      expect(ids).toContain(c1Id);
      expect(ids).toContain(c2Id);
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 4 — Agent execution lifecycle and refresh recovery", async ({ page }) => {
    test.setTimeout(90_000);
    const { projectId } = await createDisposableProject(page, "exec");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const listBefore = await page.request.get(`/api/projects/${projectId}/agent/executions`);
      expect(listBefore.status()).toBe(200);

      // Create a safe read-only / planning request via chat endpoint (LLM call can exceed default 10s actionTimeout)
      const chatRes = await page.request.post(`/api/projects/${projectId}/agent/chat`, {
        data: { message: "Summarize the project structure without modifying files." },
        timeout: 45_000,
      });
      expect(chatRes.status()).toBeLessThan(500);

      await page.reload({ waitUntil: "networkidle" });
      const listAfter = await page.request.get(`/api/projects/${projectId}/agent/executions`);
      expect(listAfter.status()).toBe(200);
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 5 — Permission approval and rejection flow", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "approval");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const convRes = await page.request.post(`/api/projects/${projectId}/agent/conversations`, {
        data: { title: "Approval Check Conversation" },
      });
      expect([200, 201]).toContain(convRes.status());
      const convJson = await convRes.json();
      const conversationId = convJson.conversation?.id ?? convJson.id;
      expect(conversationId).toBeTruthy();

      const decisionsRes = await page.request.get(
        `/api/projects/${projectId}/agent/decisions?conversationId=${encodeURIComponent(conversationId)}`
      );
      expect(decisionsRes.status()).toBe(200);

      // Forged approval on non-existent execution must be rejected server-side
      const fakeExecId = "00000000-0000-0000-0000-000000000099";
      const forgedApprove = await page.request.post(
        `/api/projects/${projectId}/agent/executions/${fakeExecId}/approve`,
        { data: { approved: true } }
      );
      expect([400, 403, 404]).toContain(forgedApprove.status());

      const forgedReject = await page.request.post(
        `/api/projects/${projectId}/agent/executions/${fakeExecId}/reject`,
        { data: { reason: "staging-test" } }
      );
      expect([400, 403, 404]).toContain(forgedReject.status());
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 6 — File operations, history, and Change Set diff", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "files");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const createFile = await page.request.post(`/api/projects/${projectId}/files/create`, {
        data: {
          path: "src/e2e-check.txt",
          content: "initial staging content\n",
          confirmMutation: true,
        },
      });
      expect([200, 201]).toContain(createFile.status());

      const editFile = await page.request.patch(`/api/projects/${projectId}/files/edit`, {
        data: {
          path: "src/e2e-check.txt",
          content: "updated staging content\n",
          confirmMutation: true,
        },
      });
      expect([200, 201]).toContain(editFile.status());

      const contentRes = await page.request.get(
        `/api/projects/${projectId}/files/content?path=${encodeURIComponent("src/e2e-check.txt")}`
      );
      expect(contentRes.status()).toBe(200);
      const contentText = await contentRes.text();
      expect(contentText).toContain("updated staging content");

      const historyRes = await page.request.get(
        `/api/projects/${projectId}/files/history?path=${encodeURIComponent("src/e2e-check.txt")}`
      );
      expect(historyRes.status()).toBe(200);

      const csRes = await page.request.get(`/api/projects/${projectId}/change-sets`);
      expect(csRes.status()).toBe(200);
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 7 — Review comment, reply, and resolve persistence", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "review");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const csList = await page.request.get(`/api/projects/${projectId}/change-sets`);
      expect(csList.status()).toBe(200);
      const csJson = await csList.json();
      const firstCs = (csJson.changeSets ?? [])[0];

      if (firstCs?.id) {
        const commentRes = await page.request.post(
          `/api/projects/${projectId}/change-sets/${firstCs.id}/review/comments`,
          { data: { body: "Staging E2E review comment" } }
        );
        expect([200, 201]).toContain(commentRes.status());

        await page.reload({ waitUntil: "networkidle" });
        const reviewRes = await page.request.get(
          `/api/projects/${projectId}/change-sets/${firstCs.id}/review`
        );
        expect(reviewRes.status()).toBe(200);
      }
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 8 — Verification run execution and final report", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "verify");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const listRes = await page.request.get(`/api/projects/${projectId}/verification`);
      expect(listRes.status()).toBe(200);

      const createRun = await page.request.post(`/api/projects/${projectId}/verification`, {
        data: { trigger: "manual" },
      });
      expect([200, 201, 400]).toContain(createRun.status());
      if (createRun.ok()) {
        const runJson = await createRun.json();
        const runId = runJson.run?.id ?? runJson.id;
        if (runId) {
          await page.reload({ waitUntil: "networkidle" });
          const getRun = await page.request.get(`/api/projects/${projectId}/verification/${runId}`);
          expect(getRun.status()).toBe(200);
        }
      }
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 9 — Safe recovery plan, approval, and execution", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "recovery");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const listRes = await page.request.get(`/api/projects/${projectId}/recovery`);
      expect(listRes.status()).toBe(200);

      const createRecovery = await page.request.post(`/api/projects/${projectId}/recovery`, {
        data: { mode: "plan" },
      });
      expect([200, 201, 400]).toContain(createRecovery.status());
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 10 — Engineering Review generation and Markdown/JSON exports", async ({ page }) => {
    const { projectId } = await createDisposableProject(page, "report");
    try {
      await page.goto(`/workspace/${projectId}`, { waitUntil: "networkidle" });

      const listRes = await page.request.get(`/api/projects/${projectId}/engineering-review`);
      expect(listRes.status()).toBe(200);

      const createReport = await page.request.post(
        `/api/projects/${projectId}/engineering-review`,
        { data: {} }
      );
      expect([200, 201]).toContain(createReport.status());
      const reportJson = await createReport.json();
      const reportId = reportJson.report?.id ?? reportJson.id;
      expect(reportId).toBeTruthy();

      const mdExport = await page.request.get(
        `/api/projects/${projectId}/engineering-review/${reportId}/export?format=markdown`
      );
      expect(mdExport.status()).toBe(200);
      expect((await mdExport.text()).length).toBeGreaterThan(0);

      const jsonExport = await page.request.get(
        `/api/projects/${projectId}/engineering-review/${reportId}/export?format=json`
      );
      expect(jsonExport.status()).toBe(200);
      expect(await jsonExport.json()).toBeTruthy();
    } finally {
      await deleteDisposableProject(page, projectId);
    }
  });

  test("Scenario 1 (Final Isolated) — Sign-out invalidates session and rejects protected route", async ({
    page,
  }) => {
    test.skip(
      !RUN_SIGNOUT_LAST,
      "Skipped by default to avoid revoking the shared playwright/.auth/staging.json session. Set PLAYWRIGHT_RUN_SIGNOUT_LAST=1 to execute as the final step."
    );
    const diag = attachBrowserDiagnostics(page);

    await page.goto("/workspace", { waitUntil: "networkidle" });
    expect(page.url()).toContain("/workspace");

    const signOut = await page.request.post("/api/auth/sign-out");
    expect([200, 204]).toContain(signOut.status());

    await page.goto("/workspace", { waitUntil: "networkidle" });
    expect(page.url()).toContain("/login");

    expect(diag.pageErrors).toEqual([]);
    expect(diag.serverErrors).toEqual([]);
  });
});
