import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import ts from "typescript";

const require = createRequire(import.meta.url);
const ROOT = process.cwd();

const moduleCache = new Map();
function loadTsModule(relativePath) {
  const fullPath = path.join(ROOT, relativePath);
  if (moduleCache.has(fullPath)) return moduleCache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      skipLibCheck: true,
    },
  });

  const mod = { exports: {} };
  moduleCache.set(fullPath, mod);
  const customRequire = (specifier) => {
    if (specifier.startsWith("@/")) {
      const target = specifier.slice(2);
      const candidates = [
        path.join("src", `${target}.ts`),
        path.join("src", `${target}.tsx`),
        path.join("src", target, "index.ts"),
      ];
      for (const rel of candidates) {
        if (fs.existsSync(path.join(ROOT, rel))) {
          return loadTsModule(rel);
        }
      }
    }
    return require(specifier);
  };

  const fn = new Function("require", "module", "exports", "__filename", "__dirname", outputText);
  fn(customRequire, mod, mod.exports, fullPath, path.dirname(fullPath));
  return mod.exports;
}

const aggregator = loadTsModule("src/lib/agent/review/review-aggregator.ts");
const evaluator = loadTsModule("src/lib/agent/review/readiness-evaluator.ts");
const exporter = loadTsModule("src/lib/agent/review/report-export.ts");
const reviewTypes = loadTsModule("src/lib/agent/review/review-types.ts");
const planner = loadTsModule("src/lib/agent/verification/verification-planner.ts");
const scheduler = loadTsModule("src/lib/agent/verification/verification-scheduler.ts");
const lifecycle = loadTsModule("src/lib/agent/verification/verification-lifecycle.ts");
const analyzer = loadTsModule("src/lib/agent/verification/verification-failure-analyzer.ts");
const commandPolicy = loadTsModule("src/lib/agent/execution/command-policy.ts");

const { aggregateEngineeringEvidence, computeSourceFingerprint } = aggregator;
const { evaluateEngineeringReadiness } = evaluator;
const { exportReportAsJSON, exportReportAsMarkdown } = exporter;
const { EngineeringReviewError } = reviewTypes;

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PROJECT_ID = "99999999-9999-4999-8999-999999999999";
const USER_ID = "22222222-2222-4222-8222-222222222222";

function makeBaseInput(overrides = {}) {
  return {
    project: { id: PROJECT_ID, userId: USER_ID, name: "Patch Test Project", source: "CREATED" },
    operationType: "project",
    plans: [
      {
        id: "plan-v2",
        projectId: PROJECT_ID,
        parentPlanId: "plan-v1",
        title: "Add JWT Auth",
        objective: "Implement JWT authentication helper",
        expectedOutcome: "Tests and build pass",
        status: "APPROVED",
        version: 2,
        overallComplexity: "MEDIUM",
        approvedAt: "2027-01-02T10:05:00.000Z",
        approvedByUserId: USER_ID,
        createdAt: "2027-01-02T10:02:00.000Z",
        updatedAt: "2027-01-02T10:05:00.000Z",
        sourceContext: {
          engineeringPlan: {
            impactAnalysisReference: {
              affectedModules: ["src/auth"],
              affectedFiles: ["src/jwt.ts", "src/index.ts"],
              warnings: [],
            },
          },
        },
        tasks: [],
      },
    ],
    executions: [
      {
        id: "exec-2",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        title: "Execute JWT plan v2",
        request: "Implement JWT auth",
        objective: "Implement JWT authentication",
        status: "COMPLETED",
        startedAt: "2027-01-02T10:06:00.000Z",
        completedAt: "2027-01-02T10:07:00.000Z",
        createdAt: "2027-01-02T10:06:00.000Z",
        updatedAt: "2027-01-02T10:07:00.000Z",
        tasks: [],
        approvals: [
          {
            id: "appr-2",
            kind: "command",
            riskCategory: "mutating",
            title: "Run tests",
            reason: "Verify JWT changes",
            decision: "APPROVED",
            decidedByUserId: USER_ID,
            decisionNote: null,
            decidedAt: "2027-01-02T10:06:10.000Z",
            createdAt: "2027-01-02T10:06:00.000Z",
          },
        ],
        verifications: [],
      },
    ],
    decisions: [],
    changeSets: [
      {
        id: "cs-1",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        executionId: "exec-2",
        title: "JWT auth changes",
        description: "Adds JWT utility",
        status: "APPLIED",
        version: 1,
        baseSnapshotHash: null,
        approvedAt: "2027-01-02T10:08:00.000Z",
        approvedByUserId: USER_ID,
        rejectedAt: null,
        rejectionReason: null,
        appliedAt: "2027-01-02T10:08:30.000Z",
        rolledBackAt: null,
        createdAt: "2027-01-02T10:07:30.000Z",
        updatedAt: "2027-01-02T10:08:30.000Z",
        items: [
          {
            id: "csi-1",
            itemKey: "k1",
            operation: "CREATE",
            status: "APPLIED",
            path: "src/jwt.ts",
            newPath: null,
            summary: "Create jwt helper",
            diffStats: { addedLines: 45, removedLines: 0 },
            fileOperationId: "fop-1",
          },
        ],
        revisions: [],
        reviews: [
          {
            id: "rev-1",
            projectId: PROJECT_ID,
            reviewerUserId: USER_ID,
            decision: "APPROVED",
            summary: "Clean implementation",
            changeSetVersion: 1,
            isStale: false,
            staleReason: null,
            createdAt: "2027-01-02T10:08:00.000Z",
          },
        ],
        reviewComments: [],
      },
    ],
    fileOperations: [
      {
        id: "fop-1",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "CREATE_FILE",
        status: "APPLIED",
        path: "src/jwt.ts",
        newPath: null,
        summary: "Create jwt.ts",
        previousFingerprint: null,
        newFingerprint: "aaaa1111bbbb2222",
        diffStats: { addedLines: 45, removedLines: 0 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:08:30.000Z",
      },
    ],
    verificationRuns: [
      {
        id: "ver-1",
        projectId: PROJECT_ID,
        changeSetId: "cs-1",
        title: "Full Verification",
        status: "PASSED",
        baselineStatus: "available",
        baselineRunId: "ver-0",
        affectedFiles: ["src/jwt.ts"],
        affectedModules: ["src"],
        durationMs: 1500,
        errorMessage: null,
        startedAt: "2027-01-02T10:09:00.000Z",
        completedAt: "2027-01-02T10:09:02.000Z",
        createdAt: "2027-01-02T10:09:00.000Z",
        updatedAt: "2027-01-02T10:09:02.000Z",
        checks: [
          { id: "c1", checkKey: "typecheck", category: "TYPECHECK", name: "TypeScript", displayCommand: "npx tsc --noEmit", required: true, status: "PASSED", exitCode: 0, durationMs: 500, timedOut: false, cancelled: false, summary: "OK", errorMessage: null, createdAt: "2027-01-02T10:09:01.000Z" },
          { id: "c2", checkKey: "unit_test", category: "UNIT_TEST", name: "Project Test Suite", displayCommand: "npm test", required: true, status: "PASSED", exitCode: 0, durationMs: 600, timedOut: false, cancelled: false, summary: "OK", errorMessage: null, createdAt: "2027-01-02T10:09:01.500Z" },
          { id: "c3", checkKey: "build", category: "BUILD", name: "Production Build", displayCommand: "npm run build", required: true, status: "PASSED", exitCode: 0, durationMs: 400, timedOut: false, cancelled: false, summary: "OK", errorMessage: null, createdAt: "2027-01-02T10:09:02.000Z" },
        ],
      },
    ],
    recoveryRuns: [],
    scans: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1. Review Decision Reconciliation
// ---------------------------------------------------------------------------

test("superseded rejected Stage 10.2 plan does NOT block newer approved workflow", () => {
  const base = makeBaseInput();
  const input = makeBaseInput({
    plans: [
      {
        id: "plan-v1",
        projectId: PROJECT_ID,
        parentPlanId: null,
        title: "Add JWT Auth",
        objective: "Old draft",
        expectedOutcome: "Old outcome",
        status: "REJECTED",
        version: 1,
        overallComplexity: "MEDIUM",
        rejectedAt: "2027-01-02T10:00:00.000Z",
        rejectionReason: "Need stricter validation",
        createdAt: "2027-01-02T09:58:00.000Z",
        updatedAt: "2027-01-02T10:00:00.000Z",
        tasks: [],
      },
      ...base.plans,
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.reviewAudit.status, "approved");
  assert.equal(readiness.status, "READY");
  assert.equal(agg.reviewAudit.supersededDecisions.length, 1);
  assert.equal(agg.reviewAudit.supersededDecisions[0].id, "plan-v1");
  assert.equal(agg.reviewAudit.supersededDecisions[0].supersededById, "plan-v2");
  // Historical rejection is preserved in evidence
  assert.ok(agg.evidence.some((ev) => ev.sourceRecordId === "plan-v1" && ev.status === "rejected"));
});

test("current active rejected plan DOES block readiness with REVIEW_REJECTED", () => {
  const input = makeBaseInput({
    plans: [
      {
        id: "plan-active-rejected",
        projectId: PROJECT_ID,
        parentPlanId: null,
        title: "Current Plan",
        objective: "Bad approach",
        expectedOutcome: "Blocked",
        status: "REJECTED",
        version: 1,
        overallComplexity: "HIGH",
        rejectedAt: "2027-01-02T11:00:00.000Z",
        rejectionReason: "Security flaw",
        createdAt: "2027-01-02T10:55:00.000Z",
        updatedAt: "2027-01-02T11:00:00.000Z",
        tasks: [],
      },
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.reviewAudit.status, "rejected");
  assert.equal(readiness.status, "BLOCKED");
  assert.ok(readiness.blockers.some((b) => b.code === "REVIEW_REJECTED"));
});

test("previous execution rejection superseded by new approved execution does not block", () => {
  const base = makeBaseInput();
  const input = makeBaseInput({
    executions: [
      {
        id: "exec-1",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        title: "First execution attempt",
        request: "Implement JWT auth",
        objective: "Attempt 1",
        status: "FAILED",
        createdAt: "2027-01-02T10:03:00.000Z",
        updatedAt: "2027-01-02T10:03:30.000Z",
        tasks: [],
        approvals: [
          {
            id: "appr-1",
            kind: "command",
            riskCategory: "mutating",
            title: "Run unsafe cmd",
            reason: "Old attempt",
            decision: "REJECTED",
            decidedByUserId: USER_ID,
            decisionNote: "Denied",
            decidedAt: "2027-01-02T10:03:20.000Z",
            createdAt: "2027-01-02T10:03:00.000Z",
          },
        ],
        verifications: [],
      },
      ...base.executions,
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.reviewAudit.status, "approved");
  assert.equal(readiness.status, "READY");
  assert.ok(agg.reviewAudit.historicalDecisions.some((d) => d.id === "appr-1"));
});

test("unassociated older rejected decision is surfaced explicitly without falsely blocking approved workflow", () => {
  const input = makeBaseInput({
    decisions: [
      {
        id: "dec-old-unlinked",
        projectId: PROJECT_ID,
        planId: null,
        executionId: null,
        decisionType: "APPROVAL",
        title: "Old unlinked choice",
        status: "REJECTED",
        selectedOptionId: null,
        userResponse: "Skip old task",
        submittedAt: "2027-01-02T08:00:00.000Z",
        createdAt: "2027-01-02T07:55:00.000Z",
        updatedAt: "2027-01-02T08:00:00.000Z",
      },
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.reviewAudit.status, "approved");
  assert.equal(agg.reviewAudit.unassociatedDecisions.length, 1);
  assert.ok(readiness.limitations.some((l) => /lacks explicit workflow linkage/i.test(l)));
  assert.equal(readiness.status, "READY");
});

test("cross-project decision throws CROSS_PROJECT_REFERENCE", () => {
  const input = makeBaseInput({
    decisions: [
      {
        id: "dec-cross",
        projectId: OTHER_PROJECT_ID,
        planId: null,
        executionId: null,
        decisionType: "APPROVAL",
        title: "Foreign project decision",
        status: "REJECTED",
        selectedOptionId: null,
        userResponse: null,
        submittedAt: null,
        createdAt: "2027-01-02T10:00:00.000Z",
        updatedAt: "2027-01-02T10:00:00.000Z",
      },
    ],
  });

  assert.throws(
    () => aggregateEngineeringEvidence(input),
    (err) => err instanceof EngineeringReviewError && err.code === "CROSS_PROJECT_REFERENCE"
  );
});

// ---------------------------------------------------------------------------
// 2. Project-Wide Verification (3-check scenario, bun support, approval, deps)
// ---------------------------------------------------------------------------

test("3-check scenario (tsc, npm test, npm run build) executes ALL checks when approved and never passes when unapproved", async () => {
  const plan = planner.buildVerificationPlan({
    runId: "run-3chk",
    projectId: PROJECT_ID,
    source: "CREATED",
    primaryLanguage: "TypeScript",
    hasTsConfig: true,
    files: ["package.json", "package-lock.json", "tsconfig.json", "src/index.ts", "tests/jwt.test.mjs"],
    scripts: {
      test: "node --test tests/jwt.test.mjs",
      build: "tsc -p tsconfig.json",
    },
    changedFiles: [],
  });

  assert.equal(plan.packageManager, "npm");
  assert.deepEqual(
    plan.checks.map((c) => c.checkKey).sort(),
    ["build", "typecheck", "unit_test"]
  );

  const mockExec = async (check) => ({
    status: "completed",
    exitCode: 0,
    stdout: `${check.displayCommand} OK`,
    stderr: "",
    durationMs: 10,
  });

  // Unapproved: tsc runs, npm test & npm run build skipped -> NEVER passed
  const unapprovedOutcomes = await scheduler.executeVerificationSchedule({
    checks: plan.checks,
    planApproved: false,
    executeCheck: mockExec,
  });
  const unapprovedStatus = lifecycle.computeOverallVerificationStatus({
    checks: unapprovedOutcomes.map((o) => ({
      ...o,
      required: plan.checks.find((c) => c.checkKey === o.checkKey).required,
    })),
  });
  assert.equal(unapprovedOutcomes.filter((o) => o.status === "passed").length, 1);
  assert.equal(unapprovedOutcomes.filter((o) => o.status === "skipped").length, 2);
  assert.notEqual(unapprovedStatus, "passed");

  // Approved: ALL 3 checks execute and pass
  const approvedOutcomes = await scheduler.executeVerificationSchedule({
    checks: plan.checks,
    planApproved: true,
    executeCheck: mockExec,
  });
  const approvedStatus = lifecycle.computeOverallVerificationStatus({
    checks: approvedOutcomes.map((o) => ({
      ...o,
      required: plan.checks.find((c) => c.checkKey === o.checkKey).required,
    })),
  });
  assert.equal(approvedOutcomes.filter((o) => o.status === "passed").length, 3);
  assert.equal(approvedStatus, "passed");
});

test("verification planner detects bun lockfile and command policy allows scoped bun commands", () => {
  const plan = planner.buildVerificationPlan({
    runId: "run-bun",
    projectId: PROJECT_ID,
    source: "CREATED",
    primaryLanguage: "TypeScript",
    files: ["bun.lockb", "package.json", "src/index.ts"],
    scripts: { test: "bun test", build: "bun build src/index.ts" },
    changedFiles: [],
  });

  assert.equal(plan.packageManager, "bun");
  assert.ok(plan.checks.some((c) => c.displayCommand === "bun test"));
  assert.ok(plan.checks.some((c) => c.displayCommand === "bun run build"));

  // Unsafe bun script remains blocked
  assert.equal(
    commandPolicy.evaluateCommandPolicy({ command: "bun", args: ["run", "dev"] }).allowed,
    false
  );
});

// ---------------------------------------------------------------------------
// 3. Change Attribution, Deduplication, Hash Reconciliation & diffStats
// ---------------------------------------------------------------------------

test("CREATE followed by MODIFY reports unique final file count and lifecycle accurately", () => {
  const input = makeBaseInput({
    changeSets: [],
    fileOperations: [
      {
        id: "op-create",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "CREATE_FILE",
        status: "APPLIED",
        path: "src/feature.ts",
        newPath: null,
        summary: "Create feature",
        previousFingerprint: null,
        newFingerprint: "fp-1",
        diffStats: { addedLines: 20, removedLines: 0 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:00:00.000Z",
      },
      {
        id: "op-mod-1",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "EDIT_FILE",
        status: "APPLIED",
        path: "src/feature.ts",
        newPath: null,
        summary: "Refine feature",
        previousFingerprint: "fp-1",
        newFingerprint: "fp-2",
        diffStats: { addedLines: 5, removedLines: 2 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:01:00.000Z",
      },
      {
        id: "op-mod-2",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "EDIT_FILE",
        status: "APPLIED",
        path: "src/feature.ts",
        newPath: null,
        summary: "Second refinement",
        previousFingerprint: "fp-2",
        newFingerprint: "fp-3",
        diffStats: { addedLines: 3, removedLines: 1 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:02:00.000Z",
      },
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  assert.equal(agg.changeSummary.totalFilesChanged, 1);
  assert.equal(agg.changeSummary.totalOperations, 3);
  assert.deepEqual(agg.changeSummary.createdThenModifiedPaths, ["src/feature.ts"]);
  assert.equal(agg.changeSummary.diffStatsComplete, true);
  assert.equal(agg.changeSummary.totalAdditions, 28);
  assert.equal(agg.changeSummary.totalDeletions, 3);
  assert.equal(agg.changeSummary.hashMismatches.length, 0);
  // Stage 10.1 impact analysis from plan.sourceContext was consumed
  assert.ok(agg.changeSummary.architecturalImpact.includes("src/auth"));
});

test("detects hash mismatch across sequential operations on the same file", () => {
  const input = makeBaseInput({
    changeSets: [],
    fileOperations: [
      {
        id: "op-a",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "CREATE_FILE",
        status: "APPLIED",
        path: "src/conflict.ts",
        newPath: null,
        summary: "Create",
        previousFingerprint: null,
        newFingerprint: "fp-expected",
        diffStats: { addedLines: 10, removedLines: 0 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:00:00.000Z",
      },
      {
        id: "op-b",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "EDIT_FILE",
        status: "APPLIED",
        path: "src/conflict.ts",
        newPath: null,
        summary: "Edit over external change",
        previousFingerprint: "fp-external-different",
        newFingerprint: "fp-after",
        diffStats: { addedLines: 2, removedLines: 1 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:05:00.000Z",
      },
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.changeSummary.hashMismatches.length, 1);
  assert.ok(readiness.reasons.some((r) => r.code === "FILE_HASH_MISMATCH"));
});

test("binary or truncated diffStats stay honest (statsReliable = false)", () => {
  const input = makeBaseInput({
    changeSets: [],
    fileOperations: [
      {
        id: "op-bin",
        projectId: PROJECT_ID,
        planId: "plan-v2",
        operation: "CREATE_FILE",
        status: "APPLIED",
        path: "public/logo.png",
        newPath: null,
        summary: "Binary asset",
        diffStats: { isBinary: true, addedLines: 0, removedLines: 0 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-02T10:00:00.000Z",
      },
    ],
  });

  const agg = aggregateEngineeringEvidence(input);
  assert.equal(agg.changeSummary.diffStatsComplete, false);
  assert.equal(agg.changeSummary.totalAdditions, null);
  assert.equal(agg.changeSummary.totalDeletions, null);
});

// ---------------------------------------------------------------------------
// 4. Baseline Attribution, Fingerprint Stale Detection & Exports
// ---------------------------------------------------------------------------

test("incomplete baseline yields unknown_origin and never claims pre-existing", () => {
  const analysis = analyzer.analyzeVerificationFailure({
    checkKey: "unit_test",
    command: "npm test",
    exitCode: 1,
    stdout: "✖ jwt verifies token",
    stderr: "",
    changedFiles: ["src/jwt.ts"],
    baseline: {
      status: "incomplete",
      baselineRunId: "ver-incomplete",
      source: "verification_run",
      recordedAt: "2027-01-02T09:00:00.000Z",
      checks: [{ checkKey: "unit_test", status: "skipped" }],
    },
  });

  assert.equal(analysis.classification, "unknown_origin");
  assert.equal(analysis.baselineEvidence.verified, false);
});

test("source fingerprint changes when file fingerprint or plan lineage changes", () => {
  const base = makeBaseInput();
  const fp1 = computeSourceFingerprint(base);
  const changed = makeBaseInput({
    fileOperations: [{ ...base.fileOperations[0], newFingerprint: "cccc3333dddd4444" }],
  });
  const fp2 = computeSourceFingerprint(changed);
  assert.notEqual(fp1, fp2);

  const agg = aggregateEngineeringEvidence(base);
  const readiness = evaluateEngineeringReadiness(agg);
  const report = {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: PROJECT_ID,
    userId: USER_ID,
    changeSetId: "cs-1",
    executionId: "exec-2",
    planId: "plan-v2",
    verificationRunId: "ver-1",
    recoveryRunId: null,
    operationType: "project",
    scopeKey: "project",
    title: "Acceptance Report",
    summaryText: readiness.status,
    readinessStatus: readiness.status,
    version: 1,
    isStale: false,
    staleReason: null,
    sourceFingerprint: agg.sourceFingerprint,
    summary: agg.summary,
    readiness,
    changeSummary: agg.changeSummary,
    reviewAudit: agg.reviewAudit,
    verificationAudit: agg.verificationAudit,
    recoveryAudit: agg.recoveryAudit,
    securityFindings: agg.securityFindings,
    evidence: agg.evidence,
    limitations: readiness.limitations,
    generatedAt: "2027-01-02T10:15:00.000Z",
    createdAt: "2027-01-02T10:15:00.000Z",
    updatedAt: "2027-01-02T10:15:00.000Z",
  };

  const json = exportReportAsJSON(report);
  const md = exportReportAsMarkdown(report);
  assert.equal(json.readinessStatus, "READY");
  assert.equal(json.verificationAudit.executedChecks, 3);
  assert.ok(md.includes("**Readiness:** **READY**"));
  assert.ok(md.includes("Executed: 3 / 3"));
});
