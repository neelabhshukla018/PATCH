# PATCH — Staging Setup Required

Automatic staging provisioning and authenticated live acceptance testing are **safely paused** because no isolated staging Neon credentials or disposable staging session are present in this environment.

In accordance with the fail-closed safety rules, the active database (`ep-dawn-lab-bkyk6ela*.ap-southeast-2.aws.neon.tech/neondb`) was **not mutated**, reset, truncated, or used for synthetic test records.

---

## 1. Exact Missing Requirements

| Requirement | Current State | Purpose |
| --- | --- | --- |
| `NEON_API_KEY` (or `neonctl` CLI) | **MISSING** | Needed to automatically create/verify a dedicated Neon staging branch |
| `STAGING_DATABASE_URL` | **MISSING** | Pooled PostgreSQL URL for the isolated staging branch |
| `STAGING_DIRECT_URL` | **MISSING** | Direct (non-pooler) PostgreSQL URL for staging Prisma migrations |
| `PLAYWRIGHT_STAGING_SESSION_COOKIE` | **MISSING** | Authenticated session cookie for a disposable staging account |
| `ALLOW_LIVE_STAGING_MUTATIONS=1` | **MISSING** | Explicit opt-in flag checked by `tests/e2e/staging-guard.mjs` |
| `PATCH_ENV=staging` (or `PATCH_STAGING_CONFIRMED=1`) | **MISSING** | Required if the staging DB/host name does not contain `staging`/`stage` |

---

## 2. Step-by-Step User Setup Instructions

### Step 1 — Create an Isolated Neon Staging Branch

In the Neon Console (or via `neonctl`):

1. Select the PATCH Neon project containing `ep-dawn-lab-bkyk6ela`.
2. Create a new branch named `patch-staging` from your baseline branch.
3. Copy both connection strings for `patch-staging`:
   - Pooled connection string → `STAGING_DATABASE_URL`
   - Direct connection string → `STAGING_DIRECT_URL`
4. Prefer `sslmode=verify-full` on both URLs to eliminate the `pg-connection-string` deprecation warning.

### Step 2 — Apply Pending Migrations to Staging Only

Verify the target host is **not** `ep-dawn-lab-bkyk6ela`, then run:

```powershell
$env:DATABASE_URL = $env:STAGING_DATABASE_URL
$env:DIRECT_URL = $env:STAGING_DIRECT_URL
npx prisma migrate status
npx prisma migrate deploy
```

Never run `prisma migrate reset` or `prisma db push --force-reset`.

### Step 3 — Create a Disposable Staging Account & Capture Session Cookie

PATCH uses Better Auth with email OTP (Resend) and Google/GitHub OAuth (password auth is disabled, and login requires prior signup).

1. Start PATCH against the staging DB with a matching origin:
   ```powershell
   $env:DATABASE_URL = $env:STAGING_DATABASE_URL
   $env:DIRECT_URL = $env:STAGING_DIRECT_URL
   $env:BETTER_AUTH_URL = "http://127.0.0.1:3199"
   $env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1:3199"
   npx next start -H 127.0.0.1 -p 3199
   ```
2. Open `http://127.0.0.1:3199/login` in a browser and sign up with a disposable staging email (e.g. `staging-qa+patch@yourdomain.com`).
3. Complete the OTP verification and onboarding.
4. Copy the Better Auth session cookie value from browser DevTools (`better-auth.session_token=...`) into `PLAYWRIGHT_STAGING_SESSION_COOKIE`. Do **not** commit it to git.
5. (Optional, for cross-user isolation tests) Repeat with a second disposable email for User B.

### Step 4 — Run the Remaining Acceptance Suites

Once the staging variables are set in your local shell (or GitHub Actions secrets):

```powershell
$env:ALLOW_LIVE_STAGING_MUTATIONS = "1"
$env:PATCH_ENV = "staging"
$env:DATABASE_URL = $env:STAGING_DATABASE_URL
$env:DIRECT_URL = $env:STAGING_DIRECT_URL
$env:BETTER_AUTH_URL = "http://127.0.0.1:3199"
$env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1:3199"

# 1. Authenticated Browser E2E Scenarios 1-10
npm run test:e2e:browser

# 2. Two-instance SSE & cross-instance HTTP 429 verification
node tests/e2e/two-process-sse-and-ratelimit.mjs
```

---

## 3. GitHub Actions CI Integration

`.github/workflows/ci.yml` already gates the `browser-e2e` job on the `STAGING_DATABASE_URL` repository secret. Add the following repository secrets to enable automatic staging E2E in CI:

- `STAGING_DATABASE_URL`
- `STAGING_DIRECT_URL`
- `PLAYWRIGHT_STAGING_SESSION_COOKIE`
- `BETTER_AUTH_SECRET` (staging-only secret)
