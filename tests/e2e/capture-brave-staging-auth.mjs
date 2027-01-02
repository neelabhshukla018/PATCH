import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const EXPECTED_ORIGIN = "http://127.0.0.1:3199";
const TARGET_BASE_URL = process.env.PLAYWRIGHT_BASE_URL || EXPECTED_ORIGIN;
const LOGIN_URL = `${TARGET_BASE_URL.replace(/\/+$/, "")}/login`;
const AUTH_DIR = path.resolve(process.cwd(), "playwright/.auth");
const STORAGE_STATE_PATH = path.join(AUTH_DIR, "staging.json");
const SIGN_IN_TIMEOUT_MS = Number(process.env.BRAVE_AUTH_TIMEOUT_MS || 600_000);
const CHECK_ONLY = process.argv.includes("--check");

function findBraveExecutable() {
  const candidates = [
    process.env.BRAVE_EXECUTABLE_PATH,
    "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
    process.env.LOCALAPPDATA
      ? path.join(
          process.env.LOCALAPPDATA,
          "BraveSoftware",
          "Brave-Browser",
          "Application",
          "brave.exe"
        )
      : null,
    "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function assertLocalStagingTarget(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid PLAYWRIGHT_BASE_URL: ${rawUrl}`);
  }
  if (parsed.origin !== EXPECTED_ORIGIN) {
    throw new Error(
      `Refusing to capture session for non-staging origin (${parsed.origin}). Expected ${EXPECTED_ORIGIN}.`
    );
  }
  return parsed.origin;
}

function assertAuthDirIgnored() {
  const gitignorePath = path.resolve(process.cwd(), ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    throw new Error(".gitignore is missing. Add 'playwright/.auth/' before capturing auth state.");
  }
  const lines = fs
    .readFileSync(gitignorePath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim());
  if (!lines.includes("playwright/.auth/") && !lines.includes("/playwright/.auth/")) {
    throw new Error(
      ".gitignore does not ignore 'playwright/.auth/'. Add it before creating any authentication file."
    );
  }
}

async function verifyServerReachable(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });
    if (res.status >= 500) {
      throw new Error(`Staging server responded with HTTP ${res.status} at ${url}.`);
    }
    return res.status;
  } finally {
    clearTimeout(timeout);
  }
}

function isWorkspaceUrl(rawUrl, expectedOrigin) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.origin === expectedOrigin &&
      (parsed.pathname === "/workspace" || parsed.pathname.startsWith("/workspace/"))
    );
  } catch {
    return false;
  }
}

async function main() {
  const verifiedOrigin = assertLocalStagingTarget(TARGET_BASE_URL);
  assertAuthDirIgnored();

  const bravePath = findBraveExecutable();
  if (!bravePath) {
    throw new Error(
      "Could not locate Brave Browser executable. Checked standard Windows paths and BRAVE_EXECUTABLE_PATH."
    );
  }

  const loginStatus = await verifyServerReachable(LOGIN_URL);
  console.log(`Target origin verified: ${verifiedOrigin}`);
  console.log(`Login endpoint reachable: HTTP ${loginStatus}`);
  console.log(`Brave executable found: ${bravePath}`);
  console.log(`Gitignore check passed: playwright/.auth/ is ignored`);

  if (CHECK_ONLY) {
    console.log("Pre-flight check passed. Re-run without --check to launch Brave and capture session.");
    return;
  }

  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const tempProfileDir = fs.mkdtempSync(path.join(os.tmpdir(), "patch-brave-auth-"));
  let context = null;

  try {
    console.log("Launching isolated Brave session (fresh temporary profile)...");
    context = await chromium.launchPersistentContext(tempProfileDir, {
      executablePath: bravePath,
      headless: false,
      viewport: null,
      args: [
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-sync",
        "--disable-extensions",
      ],
    });

    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(LOGIN_URL, { waitUntil: "domcontentloaded" });

    console.log(`Please sign in manually in the Brave window at ${LOGIN_URL}.`);
    console.log("Waiting until you reach the PATCH workspace (/workspace)...");

    await page.waitForURL((url) => isWorkspaceUrl(url.toString(), verifiedOrigin), {
      timeout: SIGN_IN_TIMEOUT_MS,
    });

    // Wait briefly for post-login cookies/redirects to settle cleanly.
    await page.waitForLoadState("networkidle").catch(() => undefined);

    if (!isWorkspaceUrl(page.url(), verifiedOrigin)) {
      throw new Error(`Expected to remain in ${verifiedOrigin}/workspace, got ${page.url()}`);
    }

    await context.storageState({ path: STORAGE_STATE_PATH });
    const stats = fs.statSync(STORAGE_STATE_PATH);
    if (stats.size === 0) {
      throw new Error("Saved storage state file is empty.");
    }

    console.log("Session capture succeeded.");
    console.log(`Storage state saved to: ${path.relative(process.cwd(), STORAGE_STATE_PATH)}`);
  } finally {
    if (context) {
      await context.close().catch(() => undefined);
    }
    fs.rmSync(tempProfileDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`Session capture failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
