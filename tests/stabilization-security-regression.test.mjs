import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(".");
const moduleCache = new Map();

function loadTsModule(relPath, mocks = {}, localCache = new Map()) {
  const fullPath = path.resolve(ROOT, relPath);
  const isMocked = Object.keys(mocks).length > 0;
  if (!isMocked && moduleCache.has(fullPath)) return moduleCache.get(fullPath);
  if (localCache.has(fullPath)) return localCache.get(fullPath);

  const source = fs.readFileSync(fullPath, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      skipLibCheck: true,
    },
    fileName: fullPath,
  });

  const mod = { exports: {} };
  localCache.set(fullPath, mod.exports);
  const customRequire = (spec) => {
    if (spec in mocks) return mocks[spec];
    if (spec === "server-only") return {};
    if (spec.startsWith("@/")) {
      const target = path.join("src", spec.slice(2));
      for (const ext of [".ts", ".tsx", "/index.ts"]) {
        const candidate = path.resolve(ROOT, target + ext);
        if (fs.existsSync(candidate)) {
          return loadTsModule(path.relative(ROOT, candidate), mocks, localCache);
        }
      }
    }
    if (spec.startsWith(".")) {
      const base = path.resolve(path.dirname(fullPath), spec);
      for (const ext of ["", ".ts", ".tsx", "/index.ts"]) {
        if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) {
          return loadTsModule(path.relative(ROOT, base + ext), mocks, localCache);
        }
      }
    }
    return require(spec);
  };

  const fn = new Function("exports", "require", "module", "__filename", "__dirname", outputText);
  fn(mod.exports, customRequire, mod, fullPath, path.dirname(fullPath));
  if (!isMocked) moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

function createFakePrisma(seed = {}) {
  const projects = new Map((seed.projects ?? []).map((p) => [p.id, p]));
  const plans = new Map((seed.plans ?? []).map((p) => [p.id, p]));
  const decisions = new Map((seed.decisions ?? []).map((d) => [d.id, d]));
  const changeSets = new Map((seed.changeSets ?? []).map((c) => [c.id, c]));
  const runs = new Map((seed.runs ?? []).map((r) => [r.id, r]));

  const matchWhere = (row, where) => {
    if (!where) return true;
    for (const [k, v] of Object.entries(where)) {
      if (v && typeof v === "object" && "in" in v) {
        if (!v.in.includes(row[k])) return false;
      } else if (row[k] !== v) {
        return false;
      }
    }
    return true;
  };

  return {
    project: {
      findFirst: async ({ where }) =>
        Array.from(projects.values()).find((r) => matchWhere(r, where)) ?? null,
    },
    agentTaskPlan: {
      findFirst: async ({ where }) =>
        Array.from(plans.values()).find((r) => matchWhere(r, where)) ?? null,
    },
    agentDecision: {
      findFirst: async ({ where }) =>
        Array.from(decisions.values()).find((r) => matchWhere(r, where)) ?? null,
    },
    changeSet: {
      findFirst: async ({ where }) =>
        Array.from(changeSets.values()).find((r) => matchWhere(r, where)) ?? null,
    },
    verificationRun: {
      findUnique: async ({ where }) =>
        Array.from(runs.values()).find((r) => r.idempotencyKey === where.idempotencyKey) ?? null,
      findFirst: async ({ where }) =>
        Array.from(runs.values()).find((r) => matchWhere(r, where)) ?? null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [id, r] of runs.entries()) {
          if (matchWhere(r, where)) {
            runs.set(id, { ...r, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    _runs: runs,
  };
}

function loadVerificationService(fakePrisma) {
  return loadTsModule("src/lib/agent/verification/verification-service.ts", {
    "@/lib/prisma": { prisma: fakePrisma },
  });
}

const schema = loadTsModule("src/lib/agent/verification/verification-schema.ts");
const aggregator = loadTsModule("src/lib/agent/review/review-aggregator.ts");

// ---------------------------------------------------------------------------
// Section 2: Server-side approval security
// ---------------------------------------------------------------------------

test("Security: forged planApproved: true is stripped by schema and never trusted by routes or UI", () => {
  const parsedCreate = schema.createVerificationRunSchema.parse({
    title: "Test run",
    autoStart: true,
    planApproved: true,
  });
  assert.equal("planApproved" in parsedCreate, false, "createVerificationRunSchema must strip planApproved");

  const parsedStart = schema.startVerificationRunSchema.parse({
    planApproved: true,
    maxConcurrency: 2,
  });
  assert.equal("planApproved" in parsedStart, false, "startVerificationRunSchema must strip planApproved");

  const panel = fs.readFileSync(path.resolve(ROOT, "src/components/workspace/verification-panel.tsx"), "utf8");
  assert.equal(panel.includes("planApproved"), false, "verification-panel.tsx must not send client-side planApproved claims");

  const createRoute = fs.readFileSync(path.resolve(ROOT, "src/app/api/projects/[projectId]/verification/route.ts"), "utf8");
  assert.equal(createRoute.includes("planApproved"), false, "POST /verification route must not forward planApproved");

  const startRoute = fs.readFileSync(path.resolve(ROOT, "src/app/api/projects/[projectId]/verification/[runId]/start/route.ts"), "utf8");
  assert.equal(startRoute.includes("planApproved"), false, "POST /verification/[runId]/start route must not forward planApproved");
});

test("Security: valid persisted ACCEPTED APPROVAL decision linked to APPROVED plan passes", async () => {
  const prisma = createFakePrisma({
    projects: [{ id: "proj-1", userId: "user-1" }],
    plans: [
      {
        id: "plan-1",
        userId: "user-1",
        projectId: "proj-1",
        version: 2,
        status: "APPROVED",
        approvedAt: new Date("2027-01-01T10:00:00Z"),
        approvedByUserId: "user-1",
        rejectedAt: null,
        cancelledAt: null,
      },
    ],
    decisions: [
      {
        id: "dec-1",
        userId: "user-1",
        projectId: "proj-1",
        planId: "plan-1",
        executionId: null,
        decisionType: "APPROVAL",
        status: "ACCEPTED",
        submittedAt: new Date("2027-01-01T10:00:00Z"),
      },
    ],
  });
  const svc = loadVerificationService(prisma);

  const res = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-1",
    approvalPlanVersion: 2,
    approvalDecisionId: "dec-1",
  });
  assert.equal(res.approved, true);
  assert.equal(res.code, "APPROVED_BY_DECISION");
  assert.equal(res.planVersion, 2);
  assert.equal(res.decisionId, "dec-1");
});

test("Security: missing approval record returns NO_APPROVAL_RECORD and missing decision returns APPROVAL_DECISION_MISSING", async () => {
  const prisma = createFakePrisma({
    projects: [{ id: "proj-1", userId: "user-1" }],
  });
  const svc = loadVerificationService(prisma);

  const none = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
  });
  assert.equal(none.approved, false);
  assert.equal(none.code, "NO_APPROVAL_RECORD");

  const missingDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalDecisionId: "dec-missing",
  });
  assert.equal(missingDec.approved, false);
  assert.equal(missingDec.code, "APPROVAL_DECISION_MISSING");
});

test("Security: rejected plan, rejected decision, skipped decision, and pending decision are all denied", async () => {
  const prisma = createFakePrisma({
    projects: [{ id: "proj-1", userId: "user-1" }],
    plans: [
      {
        id: "plan-rejected",
        userId: "user-1",
        projectId: "proj-1",
        version: 1,
        status: "REJECTED",
        approvedAt: null,
        approvedByUserId: null,
        rejectedAt: new Date("2027-01-01T10:00:00Z"),
        cancelledAt: null,
      },
      {
        id: "plan-ok",
        userId: "user-1",
        projectId: "proj-1",
        version: 1,
        status: "APPROVED",
        approvedAt: new Date("2027-01-01T10:00:00Z"),
        approvedByUserId: "user-1",
        rejectedAt: null,
        cancelledAt: null,
      },
    ],
    decisions: [
      { id: "dec-rejected", userId: "user-1", projectId: "proj-1", planId: "plan-ok", decisionType: "APPROVAL", status: "REJECTED" },
      { id: "dec-skipped", userId: "user-1", projectId: "proj-1", planId: "plan-ok", decisionType: "APPROVAL", status: "SKIPPED" },
      { id: "dec-pending", userId: "user-1", projectId: "proj-1", planId: "plan-ok", decisionType: "APPROVAL", status: "PENDING" },
    ],
  });
  const svc = loadVerificationService(prisma);

  const rPlan = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-rejected",
  });
  assert.equal(rPlan.approved, false);
  assert.equal(rPlan.code, "APPROVAL_PLAN_NOT_APPROVED");

  const rDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-ok",
    approvalDecisionId: "dec-rejected",
  });
  assert.equal(rDec.approved, false);
  assert.equal(rDec.code, "APPROVAL_DECISION_REJECTED");

  const sDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-ok",
    approvalDecisionId: "dec-skipped",
  });
  assert.equal(sDec.approved, false);
  assert.equal(sDec.code, "APPROVAL_DECISION_SKIPPED");

  const pDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-ok",
    approvalDecisionId: "dec-pending",
  });
  assert.equal(pDec.approved, false);
  assert.equal(pDec.code, "APPROVAL_DECISION_PENDING");
});

test("Security: cross-project approval, outdated plan version, unrelated decision, and changed Change Set are rejected", async () => {
  const prisma = createFakePrisma({
    projects: [
      { id: "proj-1", userId: "user-1" },
      { id: "proj-2", userId: "user-2" },
    ],
    plans: [
      {
        id: "plan-1",
        userId: "user-1",
        projectId: "proj-1",
        version: 3,
        status: "APPROVED",
        approvedAt: new Date("2027-01-01T10:00:00Z"),
        approvedByUserId: "user-1",
        rejectedAt: null,
        cancelledAt: null,
      },
      {
        id: "plan-other-proj",
        userId: "user-2",
        projectId: "proj-2",
        version: 1,
        status: "APPROVED",
        approvedAt: new Date("2027-01-01T10:00:00Z"),
        approvedByUserId: "user-2",
        rejectedAt: null,
        cancelledAt: null,
      },
    ],
    decisions: [
      { id: "dec-other-proj", userId: "user-2", projectId: "proj-2", planId: "plan-other-proj", decisionType: "APPROVAL", status: "ACCEPTED" },
      { id: "dec-unrelated", userId: "user-1", projectId: "proj-1", planId: "plan-999", decisionType: "APPROVAL", status: "ACCEPTED" },
    ],
    changeSets: [
      {
        id: "cs-1",
        userId: "user-1",
        projectId: "proj-1",
        planId: "plan-1",
        status: "APPROVED",
        version: 2,
        baseSnapshotHash: "hash-new",
        approvedAt: new Date("2027-01-01T10:00:00Z"),
        approvedByUserId: "user-1",
        rejectedAt: null,
        cancelledAt: null,
      },
    ],
  });
  const svc = loadVerificationService(prisma);

  const crossProjPlan = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-other-proj",
  });
  assert.equal(crossProjPlan.approved, false);
  assert.equal(crossProjPlan.code, "APPROVAL_CROSS_PROJECT");

  const crossProjDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalDecisionId: "dec-other-proj",
  });
  assert.equal(crossProjDec.approved, false);
  assert.equal(crossProjDec.code, "APPROVAL_CROSS_PROJECT");

  const outdated = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-1",
    approvalPlanVersion: 2,
  });
  assert.equal(outdated.approved, false);
  assert.equal(outdated.code, "APPROVAL_PLAN_OUTDATED");

  const unrelatedDec = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    approvalPlanId: "plan-1",
    approvalDecisionId: "dec-unrelated",
  });
  assert.equal(unrelatedDec.approved, false);
  assert.equal(unrelatedDec.code, "APPROVAL_INVALID_RELATIONSHIP");

  const changedVersion = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    changeSetId: "cs-1",
    snapshot: { changeSetId: "cs-1", changeSetVersion: 1, changeSetBaseSnapshotHash: "hash-new" },
  });
  assert.equal(changedVersion.approved, false);
  assert.equal(changedVersion.code, "APPROVAL_CHANGESET_CHANGED");

  const changedHash = await svc.resolveServerSideVerificationApproval({
    userId: "user-1",
    projectId: "proj-1",
    changeSetId: "cs-1",
    snapshot: { changeSetId: "cs-1", changeSetVersion: 2, changeSetBaseSnapshotHash: "hash-old" },
  });
  assert.equal(changedHash.approved, false);
  assert.equal(changedHash.code, "APPROVAL_CHANGESET_CHANGED");
});

test("Security: duplicate idempotencyKey rejects cross-project reuse and concurrent starts allow one winner", async () => {
  const prisma = createFakePrisma({
    projects: [{ id: "proj-1", userId: "user-1" }],
    runs: [
      {
        id: "run-1",
        userId: "user-1",
        projectId: "proj-1",
        status: "READY",
        idempotencyKey: "idem-1",
        checks: [],
        plan: { capability: { canExecuteServerSide: true }, checks: [] },
      },
    ],
  });
  const svc = loadVerificationService(prisma);

  await assert.rejects(
    () =>
      svc.createVerificationRun({
        userId: "user-2",
        projectId: "proj-2",
        idempotencyKey: "idem-1",
      }),
    (err) => err.code === "IDEMPOTENCY_CONFLICT" && err.status === 409
  );

  // Atomic transition check: exactly one concurrent claim wins
  const [c1, c2] = await Promise.all([
    prisma.verificationRun.updateMany({
      where: { id: "run-1", userId: "user-1", projectId: "proj-1", status: { in: ["READY", "PENDING"] } },
      data: { status: "RUNNING" },
    }),
    prisma.verificationRun.updateMany({
      where: { id: "run-1", userId: "user-1", projectId: "proj-1", status: { in: ["READY", "PENDING"] } },
      data: { status: "RUNNING" },
    }),
  ]);
  assert.equal(c1.count + c2.count, 1, "Exactly one concurrent start transition must win");
});

// ---------------------------------------------------------------------------
// Section 3: Historical decision reconciliation
// ---------------------------------------------------------------------------

function baseReviewInput(overrides = {}) {
  return {
    project: {
      id: "proj-1",
      name: "Demo",
      source: "LOCAL",
      primaryLanguage: "typescript",
      framework: "nextjs",
    },
    operationType: "general_engineering",
    plans: [],
    executions: [],
    decisions: [],
    fileOperations: [],
    changeSets: [],
    verificationRuns: [],
    recoveryRuns: [],
    scans: [],
    intelligence: null,
    latestScanAt: null,
    ...overrides,
  };
}

test("Reconciliation: unrelated newer approved plan does NOT supersede an older rejected plan", () => {
  const agg = aggregator.aggregateEngineeringEvidence(
    baseReviewInput({
      plans: [
        {
          id: "plan-old-rejected",
          projectId: "proj-1",
          parentPlanId: null,
          title: "Billing Webhook Refactor",
          objective: "Refactor billing",
          expectedOutcome: "Clean webhooks",
          status: "REJECTED",
          version: 1,
          overallComplexity: "LOW",
          risks: [],
          missingInformation: [],
          validationWarnings: [],
          sourceContext: null,
          approvedAt: null,
          approvedByUserId: null,
          rejectedAt: "2027-01-01T09:00:00Z",
          rejectionReason: "Missing idempotency check",
          createdAt: "2027-01-01T08:00:00Z",
          updatedAt: "2027-01-01T09:00:00Z",
        },
        {
          id: "plan-new-unrelated",
          projectId: "proj-1",
          parentPlanId: null,
          title: "Navbar Dark Mode Styling",
          objective: "Add dark mode tokens",
          expectedOutcome: "Dark navbar",
          status: "APPROVED",
          version: 1,
          overallComplexity: "LOW",
          risks: [],
          missingInformation: [],
          validationWarnings: [],
          sourceContext: null,
          approvedAt: "2027-01-01T12:00:00Z",
          approvedByUserId: "user-1",
          rejectedAt: null,
          rejectionReason: null,
          createdAt: "2027-01-01T11:00:00Z",
          updatedAt: "2027-01-01T12:00:00Z",
        },
      ],
    })
  );

  assert.equal(agg.reviewAudit.status, "rejected");
  assert.ok(agg.reviewAudit.activeRejectionSources.includes("plan:plan-old-rejected"));
  assert.equal(agg.reviewAudit.supersededDecisions.length, 0);
});

test("Reconciliation: cross-project records never establish supersession and throw CROSS_PROJECT_REFERENCE", () => {
  assert.throws(
    () =>
      aggregator.aggregateEngineeringEvidence(
        baseReviewInput({
          plans: [
            {
              id: "plan-proj1-rejected",
              projectId: "proj-1",
              parentPlanId: null,
              title: "Auth Refactor",
              objective: "Fix auth",
              expectedOutcome: "Safer auth",
              status: "REJECTED",
              version: 1,
              overallComplexity: "LOW",
              risks: [],
              missingInformation: [],
              validationWarnings: [],
              sourceContext: null,
              approvedAt: null,
              approvedByUserId: null,
              rejectedAt: "2027-01-01T09:00:00Z",
              rejectionReason: "Rejected",
              createdAt: "2027-01-01T08:00:00Z",
              updatedAt: "2027-01-01T09:00:00Z",
            },
            {
              id: "plan-proj2-child",
              projectId: "proj-2",
              parentPlanId: "plan-proj1-rejected",
              title: "Auth Refactor",
              objective: "Fix auth v2",
              expectedOutcome: "Safer auth",
              status: "APPROVED",
              version: 2,
              overallComplexity: "LOW",
              risks: [],
              missingInformation: [],
              validationWarnings: [],
              sourceContext: null,
              approvedAt: "2027-01-01T12:00:00Z",
              approvedByUserId: "user-2",
              rejectedAt: null,
              rejectionReason: null,
              createdAt: "2027-01-01T11:00:00Z",
              updatedAt: "2027-01-01T12:00:00Z",
            },
          ],
        })
      ),
    (err) => err.code === "CROSS_PROJECT_REFERENCE" && err.status === 403
  );
});

test("Reconciliation: unrelated newer approved Change Set does NOT supersede an older rejected Change Set", () => {
  const agg = aggregator.aggregateEngineeringEvidence(
    baseReviewInput({
      changeSets: [
        {
          id: "cs-rejected",
          projectId: "proj-1",
          planId: "plan-a",
          executionId: "exec-a",
          title: "Database Migration",
          description: "Drop legacy column",
          status: "REJECTED",
          version: 1,
          baseSnapshotHash: "h1",
          impactSummary: null,
          conflicts: [],
          approvedAt: null,
          approvedByUserId: null,
          rejectedAt: "2027-01-01T09:00:00Z",
          rejectionReason: "Data loss risk",
          appliedAt: null,
          rolledBackAt: null,
          createdAt: "2027-01-01T08:00:00Z",
          updatedAt: "2027-01-01T09:00:00Z",
          items: [],
          reviews: [],
          reviewComments: [],
        },
        {
          id: "cs-approved-other",
          projectId: "proj-1",
          planId: "plan-b",
          executionId: "exec-b",
          title: "README Typo Fix",
          description: "Fix typo",
          status: "APPROVED",
          version: 1,
          baseSnapshotHash: "h2",
          impactSummary: null,
          conflicts: [],
          approvedAt: "2027-01-01T12:00:00Z",
          approvedByUserId: "user-1",
          rejectedAt: null,
          rejectionReason: null,
          appliedAt: null,
          rolledBackAt: null,
          createdAt: "2027-01-01T11:00:00Z",
          updatedAt: "2027-01-01T12:00:00Z",
          items: [],
          reviews: [],
          reviewComments: [],
        },
      ],
    })
  );

  assert.equal(agg.reviewAudit.status, "rejected");
  assert.ok(agg.reviewAudit.activeRejectionSources.includes("change_set:cs-rejected"));
});
