import test from "node:test";
import assert from "node:assert/strict";
import { assertStagingSafe, evaluateStagingSafety } from "./staging-guard.mjs";

test("staging-guard fails closed when env is empty", () => {
  const res = evaluateStagingSafety({});
  assert.equal(res.allowed, false);
  assert.ok(res.reasons.some((r) => r.includes("ALLOW_LIVE_STAGING_MUTATIONS")));
  assert.ok(res.reasons.some((r) => r.includes("STAGING_DATABASE_URL")));
  assert.throws(() => assertStagingSafe({}), /fail-closed/);
});

test("staging-guard refuses mutation when STAGING_DATABASE_URL matches DATABASE_URL", () => {
  const url = "postgresql://user:pass@ep-same.neon.tech/neondb?sslmode=verify-full";
  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: url,
    STAGING_DATABASE_URL: url,
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, false);
  assert.ok(res.reasons.some((r) => r.includes("exact same host and database")));
});

test("staging-guard refuses mutation on BETTER_AUTH_URL origin mismatch", () => {
  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: "postgresql://user:pass@ep-prod.neon.tech/neondb?sslmode=verify-full",
    STAGING_DATABASE_URL: "postgresql://user:pass@ep-stage.neon.tech/neondb_staging?sslmode=verify-full",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://localhost:3000",
  });
  assert.equal(res.allowed, false);
  assert.ok(res.reasons.some((r) => r.includes("does not match PLAYWRIGHT_BASE_URL")));
});

test("staging-guard refuses mutation when database is not positively identified as staging", () => {
  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: "postgresql://user:pass@ep-prod.neon.tech/neondb?sslmode=verify-full",
    STAGING_DATABASE_URL: "postgresql://user:pass@ep-other.neon.tech/neondb?sslmode=verify-full",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, false);
  assert.ok(res.reasons.some((r) => r.includes("not positively identified as staging")));
});

test("staging-guard allows explicit isolated staging configuration", () => {
  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: "postgresql://user:pass@ep-prod.neon.tech/neondb?sslmode=verify-full",
    STAGING_DATABASE_URL: "postgresql://user:pass@ep-stage.neon.tech/patch_staging?sslmode=verify-full",
    PATCH_ENV: "staging",
    STAGING_TEST_NAMESPACE: "patch-e2e-run-1",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, true);
  assert.equal(res.originsMatch, true);
  assert.equal(res.stagingDatabaseDistinctFromPrimary, true);
  assert.equal(res.stagingDatabaseDistinctFromProduction, true);
  assert.equal(res.runtimeDatabaseIsStaging, false);
  assert.equal(res.stagingDatabaseIdentified, true);
  assert.deepEqual(res.reasons, []);
});

test("staging-guard allows runtime DATABASE_URL pointing to staging when production reference is distinct", () => {
  const stagingPooled =
    "postgresql://user:pass@ep-stage-pooler.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";
  const stagingDirect =
    "postgresql://user:pass@ep-stage.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";
  const prodPooled =
    "postgresql://user:pass@ep-prod-pooler.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";

  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    PRODUCTION_DATABASE_URL: prodPooled,
    DATABASE_URL: stagingPooled,
    STAGING_DATABASE_URL: stagingPooled,
    STAGING_DIRECT_URL: stagingDirect,
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, true);
  assert.equal(res.runtimeDatabaseIsStaging, true);
  assert.equal(res.stagingDatabaseDistinctFromPrimary, false);
  assert.equal(res.stagingDatabaseDistinctFromProduction, true);
  assert.equal(res.hasStagingDirectUrl, true);
  assert.deepEqual(res.reasons, []);
});

test("staging-guard refuses staging URL matching protected production endpoint even across pooler/direct", () => {
  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL:
      "postgresql://user:pass@ep-dawn-lab-bkyk6ela-pooler.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=require",
    STAGING_DATABASE_URL:
      "postgresql://user:pass@ep-dawn-lab-bkyk6ela.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=require",
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, false);
  assert.equal(res.stagingDatabaseDistinctFromProduction, false);
  assert.ok(res.reasons.some((r) => r.includes("protected production database")));
});

test("staging-guard refuses staging URL matching PRODUCTION_DATABASE_URL even when DATABASE_URL is also staging", () => {
  const prodDirect =
    "postgresql://user:pass@ep-prod.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";
  const prodPooled =
    "postgresql://user:pass@ep-prod-pooler.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";

  const res = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    PRODUCTION_DATABASE_URL: prodDirect,
    DATABASE_URL: prodPooled,
    STAGING_DATABASE_URL: prodPooled,
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(res.allowed, false);
  assert.equal(res.stagingDatabaseDistinctFromProduction, false);
  assert.ok(res.reasons.some((r) => r.includes("protected production database")));
});

test("staging-guard refuses pooled or mismatched STAGING_DIRECT_URL", () => {
  const stagingPooled =
    "postgresql://user:pass@ep-stage-pooler.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full";
  const resPooled = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: "postgresql://user:pass@ep-prod.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full",
    STAGING_DATABASE_URL: stagingPooled,
    STAGING_DIRECT_URL: stagingPooled,
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(resPooled.allowed, false);
  assert.ok(resPooled.reasons.some((r) => r.includes("direct (non-pooler)")));

  const resMismatch = evaluateStagingSafety({
    ALLOW_LIVE_STAGING_MUTATIONS: "1",
    DATABASE_URL: "postgresql://user:pass@ep-prod.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full",
    STAGING_DATABASE_URL: stagingPooled,
    STAGING_DIRECT_URL: "postgresql://user:pass@ep-other.c-2.ap-southeast-2.aws.neon.tech/neondb?sslmode=verify-full",
    PATCH_ENV: "staging",
    PLAYWRIGHT_BASE_URL: "http://127.0.0.1:3199",
    BETTER_AUTH_URL: "http://127.0.0.1:3199",
  });
  assert.equal(resMismatch.allowed, false);
  assert.ok(resMismatch.reasons.some((r) => r.includes("same database endpoint")));
});
