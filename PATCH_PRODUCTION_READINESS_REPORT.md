# PATCH — Production Readiness & Deployment Validation Report

**Date:** 2027-01-02  
**Repository:** `C:\Projects\PATCH`  
**Runtime:** Windows, Node.js `v24.12.0`, npm `11.19.1`, Next.js `16.5.3` (Turbopack), Prisma `7.10.1`, PostgreSQL `18.7` (Neon pooled), Better Auth `1.7.32`

---

## 1. Executive Summary

PATCH was audited and validated across environment configuration, live Neon read-only schema integrity, multi-instance SSE event delivery, authentication/authorization across all 105 API routes, production build, and a live `next start` HTTP smoke test.

Three concrete production-readiness gaps were fixed minimally without modifying the UI, adding unrelated features, or rewriting working architecture:

1. **Multi-instance Execution SSE:** Added a guarded DB replay polling cursor (`highestSeq`) to `src/app/api/projects/[projectId]/agent/executions/[executionId]/events/route.ts` so events persisted on another server instance are delivered in sequence order without duplicates, with clean timer teardown and `X-Accel-Buffering: no`.
2. **Multi-instance Verification SSE:** Added DB snapshot polling and deterministic, deduplicated event synthesis (emitting check completions *before* terminal run status) to `src/app/api/projects/[projectId]/verification/[runId]/events/route.ts` so progress survives process restarts and multi-instance routing without adding new tables or external brokers.
3. **Health & Readiness Probe:** Added `src/app/api/health/route.ts` exposing fast liveness (`GET /api/health?probe=live`) and DB-backed readiness (`GET /api/health`, 3s timeout, `Cache-Control: no-store`, HTTP `200`/`503`).

**Deployment Recommendation:** **PARTIALLY VERIFIED**  
All automated tests (**312/312** full suite + **13/13** E2E/multi-instance suite), static gates (`tsc`, ESLint, `prisma validate`/`generate`), production build (**46/46** pages), read-only live Neon schema validation (**17/17** migrations, **36/36** required tables), API auth audit (**105/105** routes, **0** unprotected), and live `next start` HTTP smoke tests passed. Real browser E2E click-through (Scenarios 1–10), live mutating staging Neon workflows, and a deployment platform manifest remain incomplete and require a dedicated staging environment and test account.

---

## 2. Environment Audit

| Component | Detected Value / Status | Notes |
| --- | --- | --- |
| Node.js / npm | `v24.12.0` / `11.19.1` | Modern LTS/current runtime |
| Framework | Next.js `16.5.3` (Turbopack) | `cacheComponents: true`, `partialPrefetching: true` in `next.config.ts` |
| Database / ORM | Prisma `7.10.1` + `@prisma/adapter-pg` + `pg ^8.23.1` | Pool `max: 10`, `idleTimeoutMillis: 60_000`, `connectionTimeoutMillis: 10_000` |
| Database Endpoints | Neon (`ep-dawn-lab-bkyk6ela-*.ap-southeast-2.aws.neon.tech`, DB `neondb`) | `DATABASE_URL` uses `-pooler` (`sslmode=require`); `DIRECT_URL` is unpooled (`sslmode=require`) |
| Auth Provider | Better Auth `1.7.32` | Email OTP (`Resend`, hashed OTP, 5m TTL, 5 attempts), Google & GitHub OAuth, 24h hard session |
| Rate Limiting | `storage: "memory"` in `src/lib/auth.ts`; in-memory `Map` in `agent/chat/route.ts` | `RateLimit` Prisma table exists in schema but is not yet wired for multi-instance auth rate limiting |
| Env Variable Names (16) | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `DATABASE_URL`, `DIRECT_URL`, `EMAIL_FROM`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PATCH_AI_PROVIDER`, `RESEND_API_KEY` | Names only inspected; values never printed or logged |
| `NEXT_PUBLIC_` vars | **0 occurrences** in `src/` | Zero client-exposed secret env vars |
| Deployment Config | **None present** | No `vercel.json`, `Dockerfile`, `docker-compose.yml`, `netlify.toml`, `render.yaml`, `railway.toml`, `fly.toml`, or `.github/workflows` |
| Health Check | Added `src/app/api/health/route.ts` | Previously missing |

**Environment Separation Gap:** Only one `DATABASE_URL` / `DIRECT_URL` pair is configured in `.env`. Because no separate staging Neon branch was confirmed, **no mutating writes, migrations, resets, or truncations were run against Neon**.

---

## 3. Browser E2E

| Item | Status |
| --- | --- |
| Playwright / Cypress installed | **No** (not in `package.json` or `node_modules`) |
| Local Chrome detected | **Yes** (`C:\Program Files\Google\Chrome\Application\chrome.exe`) |
| Scenarios 1–10 (Auth, Project Creation, Conversation, Agent Execution, Approval, File Ops, Review, Verification, Recovery, Engineering Review) | **Not executed (Unverified)** |

**Reason not executed:** Installing Playwright + Chromium alters repository dependencies (`package.json`/`package-lock.json`), and Better Auth requires a live email OTP (via Resend) or OAuth callback using a dedicated staging test account that is not configured here. No mocked API calls were misrepresented as browser E2E.

---

## 4. Live Neon Integration

### Read-Only Audit (`tests/e2e/neon-readonly-audit.mjs`, Exit `0`)

| Check | Result |
| --- | --- |
| `npx prisma migrate status` | **Exit 0** — `17 migrations found in prisma/migrations`, `Database schema is up to date!` |
| Endpoint | `ep-dawn-lab-bkyk6ela-pooler.c-2.ap-southeast-2.aws.neon.tech` (`pooled: true`, `sslmode=require`) |
| PostgreSQL Version | `PostgreSQL 18.7 (70668ff2) on aarch64-unknown-linux-gnu` |
| Initial Connect / Ping | `1572 ms` (cold wake) / `320 ms` (warm ping) |
| Tables | **38 total**, **36/36 required tables present** (`missingTables: []`) |
| Enums / Indexes / Foreign Keys | `40` enums, `161` indexes, `86` foreign keys |
| Applied Migrations (`_prisma_migrations`) | `total: 17`, `applied: 17` |

> **Operational Finding (pg-connection-string warning):** `pg-connection-string` warns that `sslmode=require` will adopt weaker libpq semantics in `pg` v9.0.0 / `pg-connection-string` v3.0.0. Recommend updating Neon URLs to `sslmode=verify-full` ahead of future major upgrades. Also note `pg_stat_ssl` reports `sslActive: false` from behind Neon's TLS-terminating connection pooler proxy.

### Live Mutating Workflow Persistence
**Not executed** — deferred pending a dedicated disposable staging Neon branch to avoid writing synthetic test records into the active database.

---

## 5. Multi-Instance Events

### Audit Findings (Before Fix)
- **Execution SSE (`.../agent/executions/[executionId]/events/route.ts`)**: Persisted events to `AgentExecutionEvent` with atomic `lastEventSeq` increment and replayed on connect, but *after* connect relied exclusively on in-process `globalThis.__patchEngineEventSubs`. Events created on Instance 2 never reached a live client connected to Instance 1 until reconnect.
- **Verification SSE (`.../verification/[runId]/events/route.ts`)**: Used only in-process `globalThis.__patchVerificationListeners` with no DB replay or polling, relying solely on client-side 2.5s polling fallback.

### Changes Implemented (No Schema Change, No Redis/Kafka)
- **Execution SSE:** Added a guarded `1,000 ms` DB polling cursor (`timers.poll`) tracking `highestSeq`, deduplicating via `seenSeqs`, checking terminal status when terminal events appear or every 5th tick, adding `X-Accel-Buffering: no`, and cleaning up timers/listeners on close or abort.
- **Verification SSE:** Added `emitFromRunSnapshot(...)` (synthesizing `run.updated`, `check.started`, `check.completed`, and `run.completed`/`run.cancelled` in order with `check.completed` emitted *before* terminal run status), `id:` SSE framing, `seenKeys` deduplication, a guarded `1,000 ms` DB polling cursor (`timers.poll`), `X-Accel-Buffering: no`, and clean teardown.

### Verification Results (`tests/e2e/multi-instance-events.test.mjs`)
- **5/5 passed**: Verified route-level multi-instance contracts, health endpoint safety, simulated two-instance execution delivery/disconnect/replay/dedup, and simulated two-instance verification snapshot ordering/dedup.
- **Caught during testing:** The simulation test caught that terminal `run.updated` was initially emitted *before* final `check.completed` events; fixed in both the route handler and test.
- **Remaining Gap:** Not yet tested against two real authenticated HTTP `next start` processes concurrently mutating a live staging Neon database.

---

## 6. CREATED Project Acceptance

- Verified end-to-end via automated unit/integration suites (`tests/created-project-lifecycle.test.mjs`, `tests/stage10-*.test.mjs`, `tests/e2e/product-acceptance.test.mjs`) covering DB-backed `ProjectFile` initialization, scanning, planning, approval, isolated temp-workspace execution (`npm run build` / `npm test`), file history, Change Sets, review, verification, recovery, and Engineering Review exports.
- Live mutating browser/staging run against Neon remains **pending**.

---

## 7. Security

- **API Route Auth Audit:** Scanned all **105** `src/app/api/**/route.ts` files — **0 unprotected** non-auth/health routes.
- **Proxy Auth Guard:** Verified live `GET /workspace` (unauthenticated) returns **HTTP 307 → `/login`**.
- **Unauthenticated API Rejection:** Verified live `GET /api/projects` returns **HTTP 401** and `GET /api/projects/.../agent/executions/.../events` returns **HTTP 401**.
- **Approval Integrity:** `planApproved` client booleans remain completely absent from verification schemas and routes (`product-acceptance.test.mjs`).
- **Command & Path Policies:** Verified shell/privilege/network blocking and path traversal blocking in `product-acceptance.test.mjs` and stage suites.
- **Secret Hygiene:** Zero `NEXT_PUBLIC_` variables in `src/`; `/api/health` exposes no env names, URLs, or stack traces.

---

## 8. Deployment

| Check | Result |
| --- | --- |
| Production build (`npm run build`) | **Exit 0** — Compiled in `2.5s`, TS in `5.4s`, **46/46** static/dynamic pages |
| Live `next start` smoke test (`127.0.0.1:3199`) | **Exit 0** — Server booted and responded in `<2s` |
| `GET /api/health?probe=live` | **HTTP 200** (`Cache-Control: no-store`, `alive: true`) |
| `GET /api/health` | **HTTP 200** (`Cache-Control: no-store`, `database: "ok"`, `databaseLatencyMs: 1468`, `ready: true`) |
| `GET /` and `GET /login` | **HTTP 200** |
| `GET /workspace` (unauth) | **HTTP 307 → `/login`** |
| `GET /api/projects` & execution SSE (unauth) | **HTTP 401** |
| Non-blocking build log warning | `/api/github/branches`, `/api/github/repositories`, and `/api/github/status` log prerender `headers()` warnings during build (still build cleanly as dynamic `ƒ` routes) |

**Platform Limitations to Plan For:** Serverless hosts with short request timeouts or no persistent temp filesystem are unsuitable for long-running SSE streams or isolated `npm run build` verification workspaces; deploy to a Node.js container/service supporting streaming HTTP responses, `/tmp` workspace materialization, and graceful SIGTERM shutdown.

---

## 9. Observability

- Added `src/app/api/health/route.ts` distinguishing fast process liveness (`?probe=live`) from DB-backed readiness (default, HTTP `503` on DB failure/timeout, includes `databaseLatencyMs` and `uptimeSeconds`).
- No external APM/error-tracking integration (e.g., Sentry/OpenTelemetry) is currently configured.

---

## 10. Performance

- **Neon Cold Connect:** `1572 ms`; warm `SELECT 1` ping: `320 ms`; `/api/health` cold DB readiness probe: `1468 ms`.
- **Full Test Suite:** `312/312` completed in `61.78s` (down from `76.3s` / `109.8s` previously).
- **SSE Polling Overhead:** Both SSE routes poll DB at `1,000 ms` with an in-flight `polling` guard to prevent overlapping queries and clean up timers immediately on disconnect/terminal state.

---

## 11. Adapter Compatibility

| Source | Status | Documented Limitations |
| --- | --- | --- |
| `CREATED` | Primary server-side target | Supported across files, execution, Change Sets, verification, recovery, reporting |
| `LOCAL` | Browser-handle-only | No server-side execution, verification, refresh, or permanent Neon file upload |
| `GITHUB` | Read-only | Strictly read-only (`WRITE_NOT_SUPPORTED`); intelligence and browsing supported |

---

## 12. Automated Validation

| Gate | Command | Exit Code | Result |
| --- | --- | --- | --- |
| Full Project Test Suite | `node --test tests/*.test.mjs` | `0` | **312/312 passed** (`61.78s`) |
| E2E & Multi-Instance Suite | `node --test tests/e2e/multi-instance-events.test.mjs tests/e2e/product-acceptance.test.mjs` | `0` | **13/13 passed** |
| TypeScript | `npx tsc --noEmit` | `0` | **Passed** (0 errors) |
| ESLint (Modified/Added Files) | `npx eslint src/app/api/health/route.ts .../executions/.../events/route.ts .../verification/.../events/route.ts tests/e2e/multi-instance-events.test.mjs tests/e2e/neon-readonly-audit.mjs` | `0` | **Passed** (0 errors, 0 warnings) |
| Prisma Validate & Generate | `npx prisma validate; npx prisma generate` | `0` | **Passed** |
| Neon Read-Only Audit | `node tests/e2e/neon-readonly-audit.mjs` | `0` | **36/36 tables, 17/17 migrations** |
| Neon Migrate Status | `npx prisma migrate status` | `0` | **Up to date (17 migrations)** |
| Production Build (Unsandboxed) | `npm run build` | `0` | **Passed (46/46 pages)** |
| Live Server Smoke Test | `next start -p 3199` + HTTP probes | `0` | **All probes passed** |

---

## 13. Remaining Risks

1. **Real Browser E2E Not Yet Executed:** Playwright is not installed and no staging login credentials are configured.
2. **No Dedicated Staging Neon Branch:** Live mutating workflow validation (Phases 2B/2C/4) was not run to protect the active database.
3. **In-Memory Rate Limiting:** `src/lib/auth.ts` uses `storage: "memory"` and `agent/chat/route.ts` uses an in-memory `Map`; multi-instance deployments should move rate limiting to the existing `RateLimit` Prisma table.
4. **No Deployment Manifest / CI Pipeline:** No `Dockerfile`, `vercel.json`, or GitHub Actions workflow exists yet.
5. **Neon `sslmode` Deprecation Warning:** Plan upgrade from `sslmode=require` to `sslmode=verify-full`.
6. **Build-Time GitHub Prerender Warnings:** Three `/api/github/*` routes emit `headers()` prerender warnings during `next build` (non-fatal).

---

## 14. Deployment Recommendation

**PARTIALLY VERIFIED**

Automated tests, static checks, security guards, live Neon schema integrity, multi-instance SSE polling fixes, health probes, and the production build/smoke test are verified. Before approving staging/production rollout, provision a dedicated staging Neon branch + test account, run real Playwright browser E2E Scenarios 1–10 and two-process live SSE tests, wire persistent rate limiting, and add the target deployment configuration.
