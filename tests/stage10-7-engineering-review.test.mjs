import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const ROOT = path.resolve(process.cwd());
const SRC_DIR = path.join(ROOT, "src");

function createTsLoader(mocks = {}) {
  const cache = new Map();
  function resolveTarget(specifier, fromDir) {
    if (specifier in mocks) return { kind: "mock", value: mocks[specifier] };
    let basePath;
    if (specifier.startsWith("@/")) {
      basePath = path.join(SRC_DIR, specifier.slice(2));
    } else if (specifier.startsWith(".")) {
      basePath = path.resolve(fromDir, specifier);
    } else {
      return { kind: "external", specifier };
    }
    const candidates = [
      basePath,
      `${basePath}.ts`,
      `${basePath}.tsx`,
      path.join(basePath, "index.ts"),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return { kind: "file", filePath: candidate };
      }
    }
    throw new Error(`Cannot resolve "${specifier}" from "${fromDir}"`);
  }
  function loadFile(filePath) {
    if (cache.has(filePath)) return cache.get(filePath).exports;
    const source = fs.readFileSync(filePath, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
      },
    });
    const mod = { exports: {} };
    cache.set(filePath, mod);
    const req = (specifier) => {
      const resolved = resolveTarget(specifier, path.dirname(filePath));
      if (resolved.kind === "mock") return resolved.value;
      if (resolved.kind === "file") return loadFile(resolved.filePath);
      const nativeReq = Module.createRequire(filePath);
      return nativeReq(resolved.specifier);
    };
    const fn = new Function("require", "module", "exports", transpiled.outputText);
    fn(req, mod, mod.exports);
    return mod.exports;
  }
  return {
    load: (rel) => loadFile(path.join(SRC_DIR, rel)),
  };
}

const loader = createTsLoader();
const {
  aggregateEngineeringEvidence,
  computeSourceFingerprint,
} = loader.load("lib/agent/review/review-aggregator.ts");
const { evaluateEngineeringReadiness } = loader.load(
  "lib/agent/review/readiness-evaluator.ts"
);
const { exportReportAsJSON, exportReportAsMarkdown } = loader.load(
  "lib/agent/review/report-export.ts"
);
const { redactReviewText, redactReviewValue, isSensitiveReviewPath } = loader.load(
  "lib/agent/review/review-redaction.ts"
);
const { generateReportSchema, listReportsQuerySchema } = loader.load(
  "lib/agent/review/review-schema.ts"
);
const { EngineeringReviewError } = loader.load("lib/agent/review/review-types.ts");

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PROJECT_ID = "99999999-9999-4999-8999-999999999999";
const USER_ID = "22222222-2222-4222-8222-222222222222";

function baseInput(overrides = {}) {
  return {
    project: { id: PROJECT_ID, userId: USER_ID, name: "patch-demo", source: "CREATED" },
    operationType: "change_set",
    plans: [
      {
        id: "plan-1",
        projectId: PROJECT_ID,
        title: "Add billing webhook",
        objective: "Verify webhook signatures and persist events",
        expectedOutcome: "Webhooks verified and stored",
        status: "APPROVED",
        version: 1,
        overallComplexity: "MEDIUM",
        approvedAt: "2027-01-01T10:00:00.000Z",
        approvedByUserId: USER_ID,
        createdAt: "2027-01-01T09:50:00.000Z",
        updatedAt: "2027-01-01T10:00:00.000Z",
        tasks: [{ taskKey: "t1", title: "Add handler", status: "COMPLETED", riskLevel: "MEDIUM", fileReferences: ["src/lib/billing.ts"] }],
      },
    ],
    executions: [
      {
        id: "exec-1",
        projectId: PROJECT_ID,
        planId: "plan-1",
        title: "Implement billing webhook",
        request: "Add a safe billing webhook handler",
        objective: "Verify signatures",
        status: "COMPLETED",
        startedAt: "2027-01-01T10:01:00.000Z",
        completedAt: "2027-01-01T10:05:00.000Z",
        createdAt: "2027-01-01T10:01:00.000Z",
        updatedAt: "2027-01-01T10:05:00.000Z",
        approvals: [],
        verifications: [],
      },
    ],
    decisions: [],
    changeSets: [
      {
        id: "cs-1",
        projectId: PROJECT_ID,
        planId: "plan-1",
        executionId: "exec-1",
        title: "Billing webhook change set",
        description: "Creates webhook module",
        status: "APPLIED",
        version: 1,
        baseSnapshotHash: "sha256:abc",
        approvedAt: "2027-01-01T10:02:00.000Z",
        approvedByUserId: USER_ID,
        rejectedAt: null,
        rejectionReason: null,
        appliedAt: "2027-01-01T10:03:00.000Z",
        rolledBackAt: null,
        createdAt: "2027-01-01T10:01:30.000Z",
        updatedAt: "2027-01-01T10:03:00.000Z",
        items: [
          {
            id: "csi-1",
            itemKey: "i1",
            operation: "CREATE",
            status: "APPLIED",
            path: "src/lib/billing.ts",
            newPath: null,
            summary: "Create billing handler",
            diffStats: { additions: 42, deletions: 0 },
            fileOperationId: "fop-1",
          },
        ],
        revisions: [
          { id: "rev-1", version: 1, action: "applied", summary: "Applied change set", actorUserId: USER_ID, createdAt: "2027-01-01T10:03:00.000Z" },
        ],
        reviews: [
          { id: "csr-1", projectId: PROJECT_ID, reviewerUserId: USER_ID, decision: "APPROVED", summary: "Looks clean", changeSetVersion: 1, isStale: false, staleReason: null, createdAt: "2027-01-01T10:02:00.000Z" },
        ],
        reviewComments: [],
      },
    ],
    fileOperations: [
      {
        id: "fop-1",
        projectId: PROJECT_ID,
        planId: "plan-1",
        operation: "CREATE_FILE",
        status: "APPLIED",
        path: "src/lib/billing.ts",
        newPath: null,
        summary: "Created billing.ts",
        diffStats: { additions: 42, deletions: 0 },
        revertsOperationId: null,
        errorCode: null,
        errorMessage: null,
        createdAt: "2027-01-01T10:03:00.000Z",
      },
    ],
    verificationRuns: [
      {
        id: "ver-1",
        projectId: PROJECT_ID,
        changeSetId: "cs-1",
        title: "Verify billing webhook",
        status: "PASSED",
        baselineStatus: "available",
        baselineRunId: "ver-0",
        affectedFiles: ["src/lib/billing.ts"],
        affectedModules: ["src/lib"],
        durationMs: 1200,
        errorMessage: null,
        startedAt: "2027-01-01T10:04:00.000Z",
        completedAt: "2027-01-01T10:04:02.000Z",
        createdAt: "2027-01-01T10:04:00.000Z",
        updatedAt: "2027-01-01T10:04:02.000Z",
        checks: [
          {
            id: "chk-1",
            checkKey: "typecheck",
            category: "TYPECHECK",
            name: "TypeScript",
            displayCommand: "npx tsc --noEmit",
            required: true,
            status: "PASSED",
            exitCode: 0,
            durationMs: 1200,
            timedOut: false,
            cancelled: false,
            summary: "OK",
            errorMessage: null,
            createdAt: "2027-01-01T10:04:01.000Z",
          },
        ],
      },
    ],
    recoveryRuns: [],
    scans: [
      {
        id: "scan-1",
        projectId: PROJECT_ID,
        status: "COMPLETED",
        completeness: "COMPLETE",
        fileCount: 10,
        analyzedFileCount: 10,
        warningCount: 0,
        errorMessage: null,
        completedAt: "2027-01-01T09:49:00.000Z",
        createdAt: "2027-01-01T09:48:00.000Z",
      },
    ],
    ...overrides,
  };
}

function buildReportDTO(input, opts = {}) {
  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg, opts);
  return {
    id: "33333333-3333-4333-8333-333333333333",
    projectId: PROJECT_ID,
    userId: USER_ID,
    changeSetId: "cs-1",
    executionId: "exec-1",
    planId: "plan-1",
    verificationRunId: "ver-1",
    recoveryRunId: null,
    operationType: input.operationType,
    scopeKey: "change_set|cs:cs-1",
    title: "Test Report",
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
    generatedAt: "2027-01-01T10:10:00.000Z",
    createdAt: "2027-01-01T10:10:00.000Z",
    updatedAt: "2027-01-01T10:10:00.000Z",
  };
}

test("complete engineering operation evaluates READY and deduplicates linked file operations", () => {
  const agg = aggregateEngineeringEvidence(baseInput());
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(readiness.status, "READY");
  assert.equal(agg.changeSummary.totalFilesChanged, 1);
  assert.equal(agg.changeSummary.duplicateHistoryEntriesDeduped, 1);
  assert.equal(agg.changeSummary.totalAdditions, 42);
  assert.equal(agg.reviewAudit.status, "approved");
  assert.equal(agg.verificationAudit.outcome, "all_required_passed");
  assert.equal(agg.recoveryAudit.recoveryRequired, false);
  assert.ok(agg.evidence.length >= 6);
});

test("rejects cross-project evidence references immediately", () => {
  const input = baseInput({
    plans: [{ ...baseInput().plans[0], projectId: OTHER_PROJECT_ID }],
  });
  assert.throws(
    () => aggregateEngineeringEvidence(input),
    (err) => err instanceof EngineeringReviewError && err.code === "CROSS_PROJECT_REFERENCE"
  );
});

test("handles inconsistent timestamps and records limitation", () => {
  const base = baseInput();
  const input = baseInput({
    executions: [
      {
        ...base.executions[0],
        startedAt: "2027-01-01T12:00:00.000Z",
        completedAt: "2027-01-01T11:00:00.000Z",
      },
    ],
  });
  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);
  assert.equal(agg.inconsistentTimestamps, 1);
  assert.equal(readiness.status, "READY_WITH_LIMITATIONS");
});

test("change summary tracks create/modify/delete/rename/dir, unknown origin, and incomplete diff stats", () => {
  const base = baseInput();
  const input = baseInput({
    changeSets: [
      {
        ...base.changeSets[0],
        items: [
          { id: "i1", itemKey: "k1", operation: "CREATE", status: "APPLIED", path: "src/a.ts", newPath: null, summary: "", diffStats: { additions: 10, deletions: 0 }, fileOperationId: null },
          { id: "i2", itemKey: "k2", operation: "MODIFY", status: "APPLIED", path: "src/b.ts", newPath: null, summary: "", diffStats: null, fileOperationId: null },
          { id: "i3", itemKey: "k3", operation: "DELETE", status: "APPLIED", path: "src/c.ts", newPath: null, summary: "", diffStats: { additions: 0, deletions: 5 }, fileOperationId: null },
          { id: "i4", itemKey: "k4", operation: "RENAME", status: "APPLIED", path: "src/old.ts", newPath: "src/new.ts", summary: "", diffStats: null, fileOperationId: null },
        ],
      },
    ],
    fileOperations: [
      { id: "f1", projectId: PROJECT_ID, planId: null, operation: "CREATE_DIRECTORY", status: "APPLIED", path: "src/utils", newPath: null, summary: null, diffStats: null, revertsOperationId: null, errorCode: null, errorMessage: null, createdAt: "2027-01-01T10:03:00.000Z" },
      { id: "f2", projectId: PROJECT_ID, planId: null, operation: "EDIT_FILE", status: "APPLIED", path: "src/orphan.ts", newPath: null, summary: null, diffStats: null, revertsOperationId: null, errorCode: null, errorMessage: null, createdAt: "2027-01-01T10:03:00.000Z" },
    ],
  });
  const agg = aggregateEngineeringEvidence(input);
  assert.equal(agg.changeSummary.filesCreated.length, 1);
  assert.equal(agg.changeSummary.filesModified.length, 2);
  assert.equal(agg.changeSummary.filesDeleted.length, 1);
  assert.equal(agg.changeSummary.filesRenamed.length, 1);
  assert.equal(agg.changeSummary.directoriesChanged.length, 1);
  assert.equal(agg.changeSummary.diffStatsComplete, false);
  assert.ok(agg.changeSummary.unknownOriginPaths.includes("src/orphan.ts"));
});

test("review audit never treats completed execution, pending request, or skipped approval as approved", () => {
  const base = baseInput();
  const input = baseInput({
    plans: [{ ...base.plans[0], status: "AWAITING_REVIEW", approvedAt: null }],
    changeSets: [{ ...base.changeSets[0], status: "AWAITING_APPROVAL", approvedAt: null, reviews: [] }],
    decisions: [
      {
        id: "dec-1",
        projectId: PROJECT_ID,
        planId: "plan-1",
        executionId: "exec-1",
        decisionType: "APPROVAL",
        title: "Approve production edit",
        status: "SKIPPED",
        selectedOptionId: null,
        userResponse: null,
        submittedAt: null,
        createdAt: "2027-01-01T10:02:00.000Z",
        updatedAt: "2027-01-01T10:02:00.000Z",
      },
    ],
  });
  const agg = aggregateEngineeringEvidence(input);
  const readiness = evaluateEngineeringReadiness(agg);

  assert.equal(agg.reviewAudit.requiredApprovalPresent, false);
  assert.equal(agg.reviewAudit.skippedDecisions.length, 1);
  assert.equal(agg.reviewAudit.pendingApprovals.length, 2);
  assert.equal(readiness.status, "BLOCKED");
  assert.ok(readiness.blockers.some((b) => b.code === "REQUIRED_DECISION_SKIPPED"));
});

test("unresolved blocking comment blocks readiness while outdated comment does not", () => {
  const base = baseInput();
  const blocking = baseInput({
    changeSets: [
      {
        ...base.changeSets[0],
        reviewComments: [
          { id: "c1", projectId: PROJECT_ID, itemId: "csi-1", filePath: "src/lib/billing.ts", body: "Blocker: missing signature check", isResolved: false, isOutdated: false, authorUserId: USER_ID, lineNumber: 12, createdAt: "2027-01-01T10:02:30.000Z" },
          { id: "c2", projectId: PROJECT_ID, itemId: "csi-1", filePath: "src/lib/billing.ts", body: "Blocker: old line", isResolved: false, isOutdated: true, authorUserId: USER_ID, lineNumber: 4, createdAt: "2027-01-01T10:02:10.000Z" },
        ],
      },
    ],
  });
  const agg = aggregateEngineeringEvidence(blocking);
  const readiness = evaluateEngineeringReadiness(agg);
  assert.equal(agg.reviewAudit.comments.blockingUnresolved, 1);
  assert.equal(agg.reviewAudit.comments.outdated, 1);
  assert.equal(readiness.status, "BLOCKED");
});

test("verification audit distinguishes required failure, optional failure, skipped/unavailable, timeout, and missing baseline", () => {
  const base = baseInput();

  // Required failure -> NEEDS_ATTENTION
  const reqFail = aggregateEngineeringEvidence(
    baseInput({
      verificationRuns: [{
        ...base.verificationRuns[0],
        status: "FAILED",
        baselineStatus: "missing",
        checks: [{
          ...base.verificationRuns[0].checks[0],
          status: "FAILED",
          exitCode: 1,
          failureAnalysis: { classification: "unknown_origin" },
        }],
      }],
    })
  );
  assert.equal(reqFail.verificationAudit.outcome, "required_failed");
  assert.equal(reqFail.verificationAudit.unknownOriginFailures.length, 1);
  assert.equal(reqFail.verificationAudit.baselineAttributionLimited, true);
  assert.equal(evaluateEngineeringReadiness(reqFail).status, "NEEDS_ATTENTION");

  // Optional failure -> READY_WITH_LIMITATIONS
  const optFail = aggregateEngineeringEvidence(
    baseInput({
      verificationRuns: [{
        ...base.verificationRuns[0],
        checks: [
          base.verificationRuns[0].checks[0],
          {
            ...base.verificationRuns[0].checks[0],
            id: "chk-2",
            checkKey: "lint",
            name: "ESLint",
            required: false,
            status: "FAILED",
          },
        ],
      }],
    })
  );
  assert.equal(optFail.verificationAudit.outcome, "optional_failed");
  assert.equal(evaluateEngineeringReadiness(optFail).status, "READY_WITH_LIMITATIONS");

  // Required skipped -> INCOMPLETE (never passed!)
  const reqSkip = aggregateEngineeringEvidence(
    baseInput({
      verificationRuns: [{
        ...base.verificationRuns[0],
        checks: [{ ...base.verificationRuns[0].checks[0], status: "SKIPPED" }],
      }],
    })
  );
  assert.equal(reqSkip.verificationAudit.outcome, "required_not_executed");
  assert.equal(evaluateEngineeringReadiness(reqSkip).status, "INCOMPLETE");

  // Missing verification -> INCOMPLETE
  const missing = aggregateEngineeringEvidence(baseInput({ verificationRuns: [] }));
  assert.equal(missing.verificationAudit.outcome, "missing");
  assert.equal(evaluateEngineeringReadiness(missing).status, "INCOMPLETE");
});

test("recovery audit separates recovery completion from post-recovery verification and flags partial/conflict", () => {
  const base = baseInput();
  const partial = aggregateEngineeringEvidence(
    baseInput({
      recoveryRuns: [{
        id: "rec-1",
        projectId: PROJECT_ID,
        changeSetId: "cs-1",
        executionId: "exec-1",
        verificationRunId: "ver-1",
        postVerificationRunId: null,
        targetType: "CHANGE_SET",
        targetId: "cs-1",
        reason: "FAILED_VERIFICATION",
        title: "Rollback billing webhook",
        summaryText: "Partial rollback",
        status: "PARTIALLY_RECOVERED",
        riskLevel: "HIGH",
        approvalLevel: "EXPLICIT_APPROVAL",
        approvedAt: "2027-01-01T10:06:00.000Z",
        approvedByUserId: USER_ID,
        errorMessage: null,
        startedAt: "2027-01-01T10:06:01.000Z",
        completedAt: "2027-01-01T10:06:05.000Z",
        createdAt: "2027-01-01T10:06:00.000Z",
        updatedAt: "2027-01-01T10:06:05.000Z",
        items: [
          { id: "ri-1", itemKey: "k1", operation: "DELETE", status: "RECOVERED", path: "src/lib/billing.ts", newPath: null, resultAction: "deleted", errorMessage: null, snapshotAvailable: true, snapshotTruncated: false },
          { id: "ri-2", itemKey: "k2", operation: "UPDATE", status: "CONFLICT", path: "src/lib/auth.ts", newPath: null, conflicts: [{ code: "USER_MODIFIED", message: "Modified since apply" }], resultAction: null, errorMessage: null, snapshotAvailable: false, snapshotTruncated: false },
        ],
        events: [
          { id: "re-1", seq: 1, type: "recovery_reconciled", itemKey: null, createdAt: "2027-01-01T10:06:04.000Z" },
        ],
      }],
    })
  );
  const readiness = evaluateEngineeringReadiness(partial);
  assert.equal(partial.recoveryAudit.recoveryRequired, true);
  assert.equal(partial.recoveryAudit.partialRecovery, true);
  assert.equal(partial.recoveryAudit.hasUnresolvedConflicts, true);
  assert.equal(partial.recoveryAudit.postRecoveryVerificationStatus, "missing");
  assert.equal(readiness.status, "BLOCKED");
  assert.ok(partial.recoveryAudit.dataLossRisks.length >= 1);
  // Score must NOT override blocker
  assert.ok(readiness.blockers.length > 0);
  assert.equal(readiness.status, "BLOCKED");
});

test("source fingerprint changes when underlying evidence changes (stale detection)", () => {
  const input1 = baseInput();
  const fp1 = computeSourceFingerprint(input1);
  const input2 = baseInput({
    changeSets: [{ ...input1.changeSets[0], version: 2 }],
  });
  const fp2 = computeSourceFingerprint(input2);
  assert.notEqual(fp1, fp2);
});

test("export redacts secrets, preserves evidence references, and flags stale reports", () => {
  const secretInput = baseInput({
    executions: [
      {
        ...baseInput().executions[0],
        request: "Deploy with DATABASE_URL=postgresql://admin:supersecret@db.example.com/app and Bearer abc.def.ghi",
      },
    ],
  });
  const dto = buildReportDTO(secretInput);
  dto.isStale = true;
  dto.staleReason = "ChangeSet v2 applied.";

  const exportedJson = exportReportAsJSON(dto);
  const jsonStr = JSON.stringify(exportedJson);
  assert.equal(exportedJson.authoritative, false);
  assert.ok(exportedJson.staleWarning?.includes("STALE"));
  assert.ok(!jsonStr.includes("supersecret"));
  assert.ok(!jsonStr.includes("abc.def.ghi"));
  assert.equal(exportedJson.evidence.length, dto.evidence.length);

  const md = exportReportAsMarkdown(dto);
  assert.ok(md.includes("STALE REPORT"));
  assert.ok(md.includes(dto.id));
  assert.ok(!md.includes("supersecret"));
  assert.ok(md.includes("## 8. Evidence References"));
});

test("redaction helpers and sensitive path detection work accurately", () => {
  const redacted = redactReviewText("OPENAI_KEY=sk-1234567890abcdef token=ghp_1234567890123456789012345");
  assert.ok(!redacted.includes("sk-1234567890abcdef"));
  assert.ok(!redacted.includes("ghp_1234567890123456789012345"));
  const obj = redactReviewValue({ password: "secret", nested: { api_key: "xyz" }, ok: "value" });
  assert.equal(obj.password, "[REDACTED]");
  assert.equal(obj.nested.api_key, "[REDACTED]");
  assert.equal(obj.ok, "value");
  assert.equal(isSensitiveReviewPath(".env.local"), true);
  assert.equal(isSensitiveReviewPath("src/lib/auth/session.ts"), true);
  assert.equal(isSensitiveReviewPath("src/components/button.tsx"), false);
});

test("Zod schemas validate generate and list requests strictly", () => {
  const gen = generateReportSchema.parse({ operationType: "change_set", changeSetId: PROJECT_ID });
  assert.equal(gen.operationType, "change_set");
  assert.throws(() => generateReportSchema.parse({ changeSetId: "not-a-uuid" }));
  const list = listReportsQuerySchema.parse({ limit: "10", offset: "0", includeStale: "false" });
  assert.equal(list.limit, 10);
  assert.equal(list.includeStale, false);
});
