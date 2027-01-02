# PATCH — Product Reliability & End-to-End Acceptance Report

**Date:** 2027-01-02  
**Repository:** `C:\Projects\PATCH`  
**Environment:** Windows, Node.js, Next.js `16.5.3` (Turbopack), Prisma `7.10.1`, PostgreSQL (`@prisma/adapter-pg`)

---

## 1. Executive Summary

PATCH was audited end-to-end across all implemented milestones (Stages 5–10.7, Engineering Correction, UI Refinement, and Final Stabilization). The full project test suite passed **312/312** on both the clean baseline and final runs, and the new integrated acceptance suite (`tests/e2e/product-acceptance.test.mjs`) passed **8/8** (**320/320 total verified tests**).

Two real SSE reliability defects were discovered during the architecture audit and fixed minimally without altering UI design or architecture:
1. A replay-vs-subscribe race condition in `src/app/api/projects/[projectId]/agent/executions/[executionId]/events/route.ts`.
2. Unnecessary `EventSource` reconnect churn in `src/components/workspace/verification-panel.tsx`.

All 93 project API routes plus GitHub and onboarding routes were verified to enforce explicit authentication guards. TypeScript (`tsc --noEmit`), ESLint (modified files), Prisma validation/generation, and the production Next.js build (`npm run build`, outside the Windows sandbox NTFS junction restriction) all exited `0`.

**Acceptance Verdict:** **PRODUCT ACCEPTANCE PASSED WITH LIMITATIONS**  
Core integrated workflows, security policies, adapter boundaries, verification, recovery, and reporting are verified by automated suites and static/build checks. Live browser E2E automation (Playwright is not installed), live Neon production database mutations, and server-side local filesystem execution remain explicitly documented limitations.

---

## 2. Architecture Integration Map

| Pipeline Stage | Source Module | Destination Module | Contract / Persistence | Auth & Event Boundary |
| --- | --- | --- | --- | --- |
| Request & Conversation | `src/app/api/projects/[projectId]/agent/chat/route.ts` | `src/lib/agent/agent-service.ts`, `conversation-service.ts` | SSE stream (`AgentStreamEvent`), Zod validation, `AgentConversation` & `AgentMessage` | `getServerSession()`, per-user rate limit (20/min) |
| Project Scanning & Intelligence | `src/lib/codebase/scan-service.ts` | `scanner.ts`, `relationship-graph.ts`, `context-engine.ts` | `ProjectScan`, `ProjectFile`, content hash staleness | Owned project check, secret filtering |
| Impact & Planning | `src/lib/agent/intelligence/impact-analyzer.ts` | `src/lib/agent/planning/engineering-planner.ts`, `task-planner-service.ts` | `AgentTaskPlan`, `AgentTask`, `AgentTaskPlanRevision` (versioned) | Ownership & lineage (`parentPlanId`) |
| Permissions & Decisions | `src/lib/agent/decisions/decision-service.ts`, `planning/approval-service.ts` | `execution-manager.ts`, `verification-service.ts` | `AgentDecision`, `AgentExecutionApproval` (server-side verified) | No client `planApproved` boolean trusted |
| Execution Scheduling | `src/lib/agent/engine/execution-engine.ts` | `task-scheduler.ts`, `task-executor.ts`, `execution-events.ts` | `AgentExecution`, `AgentExecutionTask`, `AgentExecutionEvent` (seq-indexed) | DAG order, bounded concurrency, SSE replay |
| Terminal Execution | `src/lib/agent/execution/execution-service.ts` | `command-policy.ts`, `process-manager.ts`, `workspace-materializer.ts` | `CommandExecution` in isolated temp workspace | Strict executable allowlist & blocklist |
| File Operations & History | `src/lib/agent/tools/services/file-operation-service.ts` | `created-file-operations.ts`, `local-file-operations.ts`, `github-file-operations.ts` | `FileOperationRecord`, `path-validator.ts`, `file-security.ts` | Traversal & sensitive-file blocking, hash checks |
| Change Sets | `src/lib/agent/changes/change-set-service.ts` | `change-set-conflicts.ts`, `change-set-lifecycle.ts` | `ChangeSet`, `ChangeSetItem`, `ChangeSetRevision` | `@@unique([changeSetId, itemKey])`, snapshot validation |
| Diff & Code Review | `src/lib/agent/changes/review-service.ts` | `src/lib/agent/tools/diff/diff-generator.ts` | `ChangeSetReview`, `ChangeSetReviewComment`, `ChangeSetReviewItemState` | Version/snapshot staleness checks, reply threading |
| Verification | `src/lib/agent/verification/verification-service.ts` | `verification-planner.ts`, `verification-scheduler.ts`, `verification-events.ts` | `VerificationRun`, `VerificationCheckResult` | Server-side approval resolution, live SSE + 2.5s poll |
| Safe Recovery | `src/lib/agent/recovery/recovery-service.ts` | `recovery-route-helpers.ts`, `verifyRecoveryRun` | `RecoveryRun`, `RecoveryItem`, `RecoveryEvent` (seq-indexed) | Lock tokens, hash recheck, distinct post-recovery verify |
| Engineering Reporting | `src/lib/agent/review/engineering-review-service.ts` | `review-aggregator.ts`, `readiness-evaluator.ts`, `report-export.ts` | `EngineeringReport` (`@@unique([projectId, scopeKey, version])`) | Freshness check, redacted JSON/Markdown export |

---

## 3. End-to-End Workflow Validation

Validated across existing stage suites (`stage1` through `stage10-7`, `engineering-correction-regression`, `stabilization-security-regression`, `created-project-lifecycle`) and the new `tests/e2e/product-acceptance.test.mjs`:

- **Request → Intelligence → Planning:** Authenticated requests scope to the owned project and conversation, scan DB-backed `ProjectFile` entries with staleness detection, and persist versioned `AgentTaskPlan` and `AgentTask` records with valid DAG dependencies and `parentPlanId` lineage.
- **Permission → Execution:** Restricted actions require server-persisted approval (`AgentExecutionApproval` / `AgentDecision`). Execution tasks run in dependency order, block transitive dependents on failure, support cancellation/timeout/pause/resume, and preserve mutations across bounded recovery attempts.
- **File Operations → Change Sets → Review:** Created/modified/deleted files are recorded with fingerprints, path traversal is blocked, Change Sets detect conflicts and validate before applying, and review comments/replies/approvals stay bound to the Change Set version and snapshot hash.
- **Verification → Recovery → Reporting:** Verification detects project scripts (including `npm`, `pnpm`, `yarn`, and `bun`), distinguishes `passed`/`failed`/`skipped`/`blocked`/`not_available`, compares baselines honestly (`unknown_origin` on incomplete baselines), separates recovery execution from post-recovery verification, and exports matching Markdown/JSON reports directly from the authoritative `EngineeringReport`.

---

## 4. Permission and Security

- **Route Authentication Audit:** Automated verification confirmed **0 unprotected routes** across all 93 `src/app/api/projects/**/route.ts` routes, plus all `src/app/api/github/**/route.ts` and `src/app/api/onboarding/**/route.ts` routes.
- **Approval Integrity:** Untrusted client-side `planApproved` flags remain completely absent from `verification-schema.ts`, `verification/route.ts`, `verification/[runId]/start/route.ts`, and `verification-panel.tsx`. Server-side `resolveServerSideVerificationApproval(...)` validates project ownership, plan status/version, decision type/status, and Change Set snapshot hashes.
- **Command & Path Security:** `command-policy.ts` blocks shells (`sh`, `bash`, `powershell`, `cmd`), privilege escalation (`sudo`), destructive tools (`rm`, `rmdir`), network utilities (`curl`, `wget`, `ssh`), and process control (`kill`). `path-validator.ts` blocks absolute paths, Windows drive letters, URI schemes, control characters, and `..` traversal.
- **Cross-Project Isolation:** Cross-project baseline/decision/approval references are rejected with HTTP 403 (`CROSS_PROJECT_REFERENCE`, `CROSS_PROJECT_BASELINE`) and cross-project idempotency reuse is rejected with HTTP 409.

---

## 5. Execution Reliability & Real-Time Events

- **Agent Execution Events:** Persisted in `AgentExecutionEvent` with atomic `lastEventSeq` increments and `@@unique([executionId, seq])`. Reconnects replay missed events via `afterSeq` / `Last-Event-ID`.
- **Fix Applied — SSE Replay Race:** `src/app/api/projects/[projectId]/agent/executions/[executionId]/events/route.ts` previously queried DB replay events *before* registering the live subscriber. It now subscribes first, buffers live events during replay, flushes them sorted by `seq`, and deduplicates using `seenSeqs`.
- **Fix Applied — Verification SSE Churn:** `src/components/workspace/verification-panel.tsx` previously passed the full `detail` object in the SSE `useEffect` dependency array, tearing down and recreating `EventSource` on every refresh while running. It now depends on primitive `activeRunId` and `activeRunStatus`.
- **Known Event Architecture Note:** `VerificationRun` events (`verification-events.ts`) use an in-process `globalThis` listener map rather than a DB-persisted event table; the UI compensates with a 2.5s DB-backed polling fallback while running.

---

## 6. File and Change Integrity

- `FileOperationRecord` tracks `previousFingerprint`, `newFingerprint`, sizes, and recoverable content snapshots for `CREATED` projects only.
- Change attribution deduplicates by authoritative ID (`ChangeSetItem.fileOperationId`) and distinguishes `CREATE` + `MODIFY` lifecycles without double-counting `totalFilesChanged`.
- Binary and truncated diffs honestly report `statsReliable: false` rather than fabricated line counts.
- `LocalFileOperationAdapter` performs read-back verification after browser writes and never permanently uploads local file contents to Neon.

---

## 7. Verification and Reporting

- Project-wide verification executes `npx tsc --noEmit`, `npm test`, and `npm run build` (and supports `bun`/`pnpm`/`yarn` lockfile detection). Unapproved approval-requiring checks never report `passed`.
- `engineering-review/[reportId]/export/route.ts` enforces `checkFreshness: true`, exports both Markdown and JSON from the same authoritative report DTO, and sends `Cache-Control: no-store`.
- Historical/superseded rejections remain preserved for audit integrity without falsely blocking unrelated newer approved workflows.

---

## 8. Adapter Compatibility Matrix

| Capability | CREATED (`database-virtual`) | LOCAL (`browser-handle`) | GITHUB (`github-api`) |
| --- | --- | --- | --- |
| Read files / structure | Supported (DB-backed) | Supported (browser handle only) | Supported (read-only API) |
| Write / edit / create / delete | Supported (DB-backed virtual) | Supported (client `FileSystemDirectoryHandle` with read-back) | **Unsupported** (`WRITE_NOT_SUPPORTED`) |
| Server-side refresh | Supported | **Unsupported** (`LOCAL_REFRESH_BROWSER_ONLY`) | Supported (GitHub App sync) |
| Change Set apply & rollback | Supported | Client-side only (no server upload) | **Unsupported** |
| Server-side terminal / verification | Supported (isolated temp workspace) | **Unsupported** (no local runtime daemon) | **Unsupported** |
| Directory rename / search | Supported (DB-backed) | `searchFiles: false`, `renameDirectory: false` | Search via API tree; rename unsupported |
| Project intelligence & context | Supported | Client-assisted only | Supported (read-only) |

---

## 9. Browser E2E Status

- **Playwright Status:** Neither `playwright` nor `@playwright/test` is installed in `package.json` / `node_modules`.
- **Impact:** Live browser click-through E2E tests (Category D) were **not executed** in this run and are honestly reported as **unverified**. Automated acceptance in `tests/e2e/product-acceptance.test.mjs` covers API security, SSE contracts, adapter boundaries, schema integrity, and policy enforcement.

---

## 10. Performance & Resource Notes

- **Baseline vs Final Suite Duration:** `node --test tests/*.test.mjs` completed cleanly in `109.8s` (baseline) and `76.3s` (final), both with `0` failures and `0` contention timeouts.
- **SSE Overhead Reduction:** Eliminating `detail`-object dependency churn in `verification-panel.tsx` stops redundant `EventSource` reconnects every 2.5s during active verification runs.
- **Minor Observation (non-blocking):** `rateBuckets` in `src/app/api/projects/[projectId]/agent/chat/route.ts` is an in-memory `Map` reset lazily per user without periodic expiration pruning. Negligible for current scale; note for future multi-instance deployment (move to Redis/DB if horizontally scaled).

---

## 11. Database Integrity

- `npx prisma validate`: **Exit 0** (`The schema at prisma\schema.prisma is valid`).
- `npx prisma generate`: **Exit 0** (`Generated Prisma Client (7.10.1)` in `1.12s`).
- Verified key uniqueness and scoping constraints: `ProjectFile(projectId, path)`, `AgentExecutionEvent(executionId, seq)`, `RecoveryEvent(recoveryRunId, seq)`, `EngineeringReport(projectId, scopeKey, version)`, `VerificationCheckResult(runId, checkKey)`, `ChangeSetItem(changeSetId, itemKey)`.
- **No schema changes, migrations, truncations, or resets were performed.**

---

## 12. Automated Tests & Quality Gates

| Category / Gate | Command | Exit Code | Result | Duration |
| --- | --- | --- | --- | --- |
| Phase 0 Baseline (Full Suite) | `node --test tests/*.test.mjs` | `0` | **312/312 passed** (0 fail, 0 skip) | `109.8s` |
| Category B/C/E Acceptance | `node --test tests/e2e/product-acceptance.test.mjs` | `0` | **8/8 passed** (0 fail, 0 skip) | `0.39s` |
| TypeScript Check | `npx tsc --noEmit` | `0` | **Passed** (0 errors) | `33s` |
| ESLint (Modified/Added Files) | `npx eslint events/route.ts verification-panel.tsx product-acceptance.test.mjs` | `0` | **Passed** (0 errors, 0 warnings) | `50s` |
| Prisma Validate & Generate | `npx prisma validate; npx prisma generate` | `0` | **Passed** | `41s` |
| Production Build (Sandboxed) | `npm run build` | `1` | **Blocked** (Windows sandbox NTFS junction `os error 5`) | `16s` |
| Production Build (Unsandboxed) | `npm run build` | `0` | **Passed** (compiled `12.4s`, TS `14.9s`, `45/45` pages) | `60s` |
| Final Full Suite | `node --test tests/*.test.mjs` | `0` | **312/312 passed** (0 fail, 0 skip) | `76.3s` |

---

## 13. Issues Found & Fixed

| Issue | Root Cause | Fix | Verification |
| --- | --- | --- | --- |
| Execution SSE replay-vs-subscribe race | `listExecutionEventsAfter` awaited before `subscribeExecutionEvents` registered in `events/route.ts` | Subscribe first, buffer events during replay, flush sorted by `seq`, deduplicate via `seenSeqs` | `tests/e2e/product-acceptance.test.mjs`, `tsc`, `eslint`, `npm run build` |
| Verification panel SSE reconnect churn | `useEffect` depended on full `detail` object, reconnecting `EventSource` on every poll/refresh | Depend on primitive `activeRunId` and `activeRunStatus` only | `tests/e2e/product-acceptance.test.mjs`, `tsc`, `eslint`, `npm run build` |

---

## 14. Remaining Limitations

1. **No Browser E2E Runner:** Playwright / Cypress is not installed; live browser UI automation (Category D) remains unverified.
2. **No Live Neon Production DB Mutation Run:** All database/workflow validations used isolated fixtures/test stores to avoid altering real user records.
3. **Windows Sandbox NTFS Junction Restriction:** `npm run build` (Turbopack) requires running outside the Windows sandbox due to `os error 5` on `.next\node_modules` junction creation.
4. **Verification Events In-Memory:** `verification-events.ts` is process-local (not DB-persisted); horizontal multi-instance deployments rely on the 2.5s DB polling fallback.
5. **Adapter Scope:** `LOCAL` projects remain browser-handle-only without a local runtime daemon; `GITHUB` projects remain strictly read-only.

---

## 15. Release Readiness

**PRODUCT ACCEPTANCE PASSED WITH LIMITATIONS**

All core integrated modules, security boundaries, state machines, file/change integrity guarantees, verification approval enforcement, recovery separation, engineering reporting, static checks, production build, and **320/320 automated tests** passed cleanly. Release is ready for `CREATED` project server-side workflows within the documented limitations above.
