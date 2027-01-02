# PATCH Engineering Correction Report

## A. Root Causes

1. **False `REVIEW_REJECTED` Blocker (`src/lib/agent/review/review-aggregator.ts`)**
   - `hasRejection` previously aggregated every `REJECTED` plan, `REJECTED` Change Set, and `REJECTED` decision in the project without distinguishing active records from superseded or historical ones.
   - `engineering-review-service.ts` did not load `parentPlanId` or `sourceContext` from `AgentTaskPlan`, so plan lineage and Stage 10.1 impact metadata were unavailable to the aggregator.
2. **Project-Wide Verification Skipping `npm test` and `npm run build` (`command-policy.ts`, `verification-planner.ts`, `verification-scheduler.ts`, `verification-panel.tsx`)**
   - `npx tsc --noEmit` had `requiresApproval: false` in `command-policy.ts`, while `npm test` and `npm run build` had `requiresApproval: true`.
   - `verification-panel.tsx` sent `{ autoStart }` on create and `{}` on start — never passing `planApproved: true`.
   - As a result, `verification-scheduler.ts` silently skipped `npm test` and `npm run build` while running only `npx tsc --noEmit`, producing `1/3` executed (`REQUIRED_NOT_EXECUTED`).
   - Additionally, `verification-planner.ts` and `command-policy.ts` did not support `bun` (`bun.lock` / `bun.lockb`), and `verification-scheduler.ts` labeled dependency-blocked checks as `"skipped"` instead of `"blocked"`.
3. **Incorrect Change Attribution, Deduplication, and Diff Stats (`src/lib/agent/review/review-aggregator.ts`)**
   - Entries were deduplicated by `${op}:${path}:${newPath}`, which could collapse distinct operations on the same file.
   - A file created and subsequently modified was counted in both `filesCreated` and `filesModified`, double-counting `totalFilesChanged`.
   - `readDiffStats` checked only `additions`/`added`/`deletions`/`removed`, missing `addedLines`/`removedLines` emitted by `diff-generator.ts`, causing false `INCOMPLETE_DIFF_STATS` limitations.
   - `FileOperationRecord` queries omitted `previousFingerprint`, `newFingerprint`, and `metadata`, preventing hash continuity checks.
4. **Incomplete Baseline Validation (`src/lib/agent/verification/verification-service.ts`)**
   - `loadBaselineContext` checked only `c.required && c.status === "SKIPPED"`, missing `CANCELLED`, `NOT_AVAILABLE`, `TIMED_OUT`, `BLOCKED`, `PENDING`, `READY`, and `RUNNING`.
   - Auto-selection did not prefer complete terminal runs over incomplete runs.
   - Cross-project baseline run references returned `"missing"` instead of throwing `CROSS_PROJECT_BASELINE`.
5. **Stage 10.1 Impact Evidence Not Consumed (`src/lib/agent/review/review-aggregator.ts`)**
   - Impact analysis metadata stored in `plan.sourceContext.engineeringPlan.impactAnalysisReference` was not read into `changeSummary.architecturalImpact`, `dependencyRelationships`, or `unresolvedImpactWarnings`.

## B. Review Integrity

- Updated [review-types.ts](file:///c:/Projects/PATCH/src/lib/agent/review/review-types.ts), [review-aggregator.ts](file:///c:/Projects/PATCH/src/lib/agent/review/review-aggregator.ts), [readiness-evaluator.ts](file:///c:/Projects/PATCH/src/lib/agent/review/readiness-evaluator.ts), and [engineering-review-service.ts](file:///c:/Projects/PATCH/src/lib/agent/review/engineering-review-service.ts).
- Added lineage and supersession reconciliation (`parentPlanId`, higher version of same normalized title, and newer approved plan/Change Set/execution workflows).
- Decisions are now classified with `scopeStatus`: `"active"`, `"historical"`, `"superseded"`, or `"unassociated"`.
- Historical/superseded rejections remain preserved inside `evidence`, `supersededDecisions`, and `historicalDecisions` — no audit records are deleted or mutated.
- Only active rejections trigger `REVIEW_REJECTED`.
- Unassociated older decisions without explicit plan/execution links are surfaced explicitly in `unassociatedDecisions` and `limitations` rather than silently ignored or falsely blocking newer approved workflows.
- Completion of an execution never implies approval.

## C. Verification Reliability

- Updated [command-policy.ts](file:///c:/Projects/PATCH/src/lib/agent/execution/command-policy.ts) to allow scoped `bun` commands (`bun --version`, `bun test`, `bun run <safe-script>`) with the same blocked-script and metacharacter protections as `npm`/`pnpm`/`yarn`.
- Updated [verification-planner.ts](file:///c:/Projects/PATCH/src/lib/agent/verification/verification-planner.ts) to detect `bun.lock`, `bun.lockb`, and `package-lock.json` and emit `bun test` / `bun run <script>` when appropriate.
- Updated [verification-scheduler.ts](file:///c:/Projects/PATCH/src/lib/agent/verification/verification-scheduler.ts) to mark checks whose upstream prerequisites failed/timed out/cancelled/blocked as `"blocked"` instead of `"skipped"`.
- Updated [verification-service.ts](file:///c:/Projects/PATCH/src/lib/agent/verification/verification-service.ts) to load lockfiles during project inspection.
- Updated [verification-panel.tsx](file:///c:/Projects/PATCH/src/components/workspace/verification-panel.tsx) (two JSON body fields only; no visual/UI changes) to send `planApproved: autoStart` on create-and-start and `planApproved: true` on explicit start.
- Verified with a 3-check scenario (`npx tsc --noEmit`, `npm test`, `npm run build`): unapproved executes 1/3 and never returns `passed`; approved executes 3/3 and returns `passed`.

## D. Change Attribution

- Replaced path-based deduplication with authoritative ID-based deduplication (`ChangeSetItem.fileOperationId === FileOperationRecord.id`, or explicit `metadata.changeSetItemId`).
- Separate operations against the same file remain distinguishable (`totalOperations` tracks all distinct operations).
- Added `createdThenModifiedPaths` and per-entry `lifecycle` (`created_then_modified`, `created`, `modified`, `deleted`, `renamed`, `directory_changed`).
- `totalFilesChanged` now counts unique final file paths instead of double-counting CREATE + MODIFY.
- Updated `readDiffStats` to accept `addedLines`/`removedLines` alongside `additions`/`deletions`/`added`/`removed`, while reporting `statsReliable: false` with `null` totals when `isBinary`, `truncated`, or `unavailable` is set.
- Added chronological `previousFingerprint` / `newFingerprint` continuity checks reporting `hashMismatches` and `FILE_HASH_MISMATCH` warnings.

## E. Baseline Integrity

- `loadBaselineContext` now rejects cross-project `baselineRunId` references with `CROSS_PROJECT_BASELINE` (HTTP 403).
- Auto-selection prefers the most recent complete terminal run before falling back to an incomplete run (marked `status: "incomplete"` honestly).
- Completeness checks now cover `SKIPPED`, `CANCELLED`, `NOT_AVAILABLE`, `TIMED_OUT`, `BLOCKED`, `PENDING`, `READY`, and `RUNNING` for required checks.
- Confirmed via regression test that incomplete baselines classify failures as `unknown_origin` with `verified: false` (never fabricated as pre-existing or regression-free).

## F. Engineering Reporting

- Consumes Stage 10.1 impact metadata from `AgentTaskPlan.sourceContext.engineeringPlan.impactAnalysisReference` and `ChangeSet.impactSummary`.
- `sourceFingerprint` now includes `parentPlanId`, `previousFingerprint`, and `newFingerprint`.
- Numerical `supplementalScore` never overrides blockers.
- Active rejection sources are listed explicitly in `REVIEW_REJECTED` blocker messages.
- Markdown and JSON exports match the authoritative report and retain redaction and evidence references.

## G. Recovery Integrity

- Stage 10.6 test suite (`tests/stage10-6-safe-recovery.test.mjs`) passed as part of the combined Stage 5–10.7 run. No schema or weakening changes were made to recovery locks, conflict protection, or post-recovery verification separation.

## H. Database

- **No schema changes or migrations were required.** All fixes were implemented in service logic, planner/scheduler logic, and aggregation rules.
- `npx prisma validate` passed (`The schema at prisma\schema.prisma is valid`).
- No database resets, truncations, or historical record deletions were performed.

## I. Security

- Cross-project evidence references throw `CROSS_PROJECT_REFERENCE` (403).
- Cross-project baseline references throw `CROSS_PROJECT_BASELINE` (403).
- Command policy remains strictly allowlisted; unsafe `bun run dev` remains blocked.
- Authentication, ownership checks, and approval gates were preserved.

## J. Quality Gate

| Check | Result | Notes |
|---|---|---|
| New regression suite (`tests/engineering-correction-regression.test.mjs`) | **PASSED (12/12)** | Superseded plan, active rejection, execution approval lineage, unassociated decision, cross-project reference, 3-check scenario, bun support, CREATE+MODIFY, hash mismatch, binary diffStats, incomplete baseline, fingerprint & export |
| Stage 10.5 & 10.7 suites (`stage10-5-project-verification.test.mjs`, `stage10-7-engineering-review.test.mjs`) | **PASSED (24/24)** | Updated 1 assertion in `stage10-5` line 516 from `'skipped'` to `'blocked'` for dependency-blocked check |
| Combined Stage 5–10.7 + regression run | **149/151 passed** | 1 fixed test-module-cache issue in new regression test (subsequently 12/12 pass); 1 pre-existing UI string assertion failure in `tests/stage10-2-decision-persistence.test.mjs:772` (`conversationId={activeConversationId}` in `agentPanel`, untouched to preserve completed UI refinement) |
| `npx tsc --noEmit` | **PASSED (exit 0)** | Zero errors |
| `npx eslint` (all 9 modified source files) | **PASSED (exit 0)** | Zero errors, zero warnings |
| `npx prisma validate` | **PASSED (exit 0)** | Schema valid |
| `npm run build` | **BLOCKED (sandbox)** | Turbopack panicked with `os error 5: Access is denied` creating NTFS junction point `.next\node_modules\@prisma\client-*` inside the Windows sandbox |

## K. Remaining Limitations

1. **`npm run build` could not complete inside the Windows sandbox** due to NTFS junction point permission denial (`os error 5`). Run `npm run build` outside the sandbox / in CI to verify the final production bundle.
2. **Pre-existing UI test mismatch:** `tests/stage10-2-decision-persistence.test.mjs:772` expects the literal JSX prop `conversationId={activeConversationId}` in the agent panel from prior UI refinement; left untouched per the UI preservation rule.
3. **Live Neon DB acceptance test** was not executed against real user records; all validation used isolated in-memory/fixture tests to avoid mutating live data.

## L. Final Verdict

**PARTIALLY CORRECTED**

All targeted correctness defects in review decision reconciliation, verification approval/scheduling/bun support, change attribution/deduplication/diffStats/hash reconciliation, baseline completeness validation, and Stage 10.1 impact consumption have been fixed and validated via unit/integration regression tests, TypeScript, ESLint, and Prisma validation. `npm run build` could not execute in the sandbox environment due to Windows NTFS junction permissions, and the pre-existing `stage10-2-decision-persistence.test.mjs:772` UI string assertion remains unchanged to preserve the completed UI refinement.
