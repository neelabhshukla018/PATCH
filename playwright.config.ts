import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3199";
const OUTPUT_DIR = "artifacts/production-acceptance/playwright-results";
const REPORT_DIR = "artifacts/production-acceptance/playwright-report";
const AUTH_STORAGE_STATE_PATH = path.resolve(process.cwd(), "playwright/.auth/staging.json");
const HAS_AUTH_STORAGE_STATE = fs.existsSync(AUTH_STORAGE_STATE_PATH);

export default defineConfig({
  testDir: "./tests/e2e/browser",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: [
    ["list"],
    ["html", { outputFolder: REPORT_DIR, open: "never" }],
    ["json", { outputFile: "artifacts/production-acceptance/playwright-summary.json" }],
  ],
  outputDir: OUTPUT_DIR,
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    headless: true,
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },
  projects: [
    {
      name: "chromium",
      testMatch: /smoke-and-auth-guards\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "chromium-staging-auth",
      testMatch: /authenticated-scenarios\.spec\.ts/,
      timeout: 90_000,
      use: {
        ...devices["Desktop Chrome"],
        actionTimeout: 30_000,
        navigationTimeout: 30_000,
        ...(HAS_AUTH_STORAGE_STATE ? { storageState: AUTH_STORAGE_STATE_PATH } : {}),
      },
    },
  ],
});
