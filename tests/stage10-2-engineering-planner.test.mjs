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
    const fn = new Function(
      "require",
      "module",
      "exports",
      "__filename",
      "__dirname",
      transpiled.outputText
    );
    fn(req, mod, mod.exports, filePath, path.dirname(filePath));
    return mod.exports;
  }
  return (relativePath) => loadFile(path.join(SRC_DIR, relativePath));
}

const load = createTsLoader();
const { runCodebaseScan } = load("lib/codebase/scanner.ts");
const {
  resolveTaskDependencies,
  computeCriticalPath,
  buildDependencyExplanations,
} = load("lib/agent/planning/dependency-resolver.ts");
const {
  generateAdvancedEngineeringPlan,
  validateEngineeringPlan,
} = load("lib/agent/planning/engineering-planner.ts");
const { analyzeProjectWideChange } = load(
  "lib/agent/intelligence/change-understanding-engine.ts"
);

async function scanFixture(filesMap, options = {}) {
  const entries = Object.keys(filesMap).map((filePath) => ({
    path: filePath,
    type: "file",
    size: Buffer.byteLength(filesMap[filePath], "utf8"),
  }));

  return runCodebaseScan({
    projectId: options.projectId ?? "proj-stage10-2",
    scanId: options.scanId ?? "scan-10-2",
    source: options.source ?? "created",
    metadata: {
      projectId: options.projectId ?? "proj-stage10-2",
      name: options.name ?? "PATCH-Express-Verification",
      description: null,
      source: options.source ?? "created",
      storageEnvironment: "virtual",
    },
    entries,
    readFileContent: async (p) => {
      if (p in filesMap) {
        return {
          path: p,
          content: filesMap[p],
          size: Buffer.byteLength(filesMap[p], "utf8"),
          truncated: false,
        };
      }
      return null;
    },
  });
}

const EXPRESS_FIXTURE = {
  "package.json": JSON.stringify({
    name: "patch-express-verification",
    version: "1.0.0",
    scripts: { test: "node --test", start: "node server.js" },
    dependencies: { express: "^4.19.2" },
  }),
  "server.js": `
const express = require('express');
const { getStatus } = require('./services/status');
const { getUsers } = require('./services/users');

const app = express();
app.get('/api/status', (req, res) => {
  res.json(getStatus());
});
app.get('/api/users', (req, res) => {
  res.json(getUsers());
});
app.listen(3000);
module.exports = app;
`,
  "services/status.js": `
function getStatus() {
  return { ok: true, uptime: process.uptime() };
}
module.exports = { getStatus };
`,
  "services/users.js": `
function getUsers() {
  return [{ id: 1, name: 'Ada' }];
}
module.exports = { getUsers };
`,
  "tests/status.test.js": `
const test = require('node:test');
const assert = require('node:assert/strict');
const { getStatus } = require('../services/status');
test('status returns ok', () => {
  assert.equal(getStatus().ok, true);
});
`,
};

test("Stage 10.2: Express /api/status auth middleware plan satisfies all planning requirements", async () => {
  const intel = await scanFixture(EXPRESS_FIXTURE);
  const request =
    "Add authentication middleware to /api/status, protect the route, and add tests for missing, malformed, expired and valid tokens.";

  const plan = generateAdvancedEngineeringPlan({
    projectId: "proj-express",
    projectSource: "created",
    request,
    intelligence: intel,
  });

  // Original request preserved
  assert.equal(plan.originalRequest, request);
  assert.equal(plan.projectId, "proj-express");
  assert.ok(plan.planId.startsWith("engplan_"));

  // Requirements extracted & traceable
  assert.ok(plan.requirements.length >= 2);
  assert.ok(plan.requirements.every((r) => r.originalIntent === request));
  assert.ok(plan.requirements.some((r) => r.category === "security"));
  assert.ok(plan.requirements.some((r) => r.category === "testing"));

  // Impact analysis reference linked
  assert.ok(plan.impactAnalysisReference.analysisId.startsWith("impact_"));
  assert.ok(plan.impactAnalysisReference.directFileCount > 0);

  // Tasks generated with evidence, acceptance criteria, and verification
  assert.ok(plan.tasks.length >= 3);
  for (const task of plan.tasks) {
    assert.ok(task.title.length > 10, `Task title too vague: "${task.title}"`);
    assert.ok(task.acceptanceCriteria.length > 0);
    assert.ok(task.verificationCommands.length > 0);
    assert.ok(task.requirementIds.length > 0);
  }

  // DAG is valid, acyclic, has executionOrder, parallelGroups, criticalPath
  assert.equal(plan.dependencyGraph.valid, true);
  assert.equal(plan.dependencyGraph.cycles.length, 0);
  assert.equal(plan.executionOrder.length, plan.tasks.length);
  assert.ok(plan.parallelGroups.length >= 2);
  assert.ok(plan.criticalPath.length >= 2);

  // Genuine auth strategy decision generated (no existing auth module in fixture)
  const authDecision = plan.userDecisions.find((d) => d.id === "DEC-AUTH-STRATEGY");
  assert.ok(authDecision, "Expected DEC-AUTH-STRATEGY when no auth layer exists");
  assert.ok(authDecision.options.length >= 2 && authDecision.options.length <= 4);
  assert.equal(authDecision.essential, true);
  assert.equal(authDecision.selectedOptionId, null, "Must never auto-select an option");
  assert.equal(authDecision.status, "pending");

  // Essential unresolved decision blocks affected security tasks
  const blockedByAuth = plan.tasks.filter((t) =>
    t.blockedByDecisionIds.includes("DEC-AUTH-STRATEGY")
  );
  assert.ok(blockedByAuth.length > 0);
  assert.ok(blockedByAuth.every((t) => t.status === "blocked"));

  // Plan validation passes (with warnings for pending essential decision)
  assert.equal(plan.validation.valid, true);
  assert.equal(plan.validationStatus, "valid_with_warnings");
  assert.match(plan.readOnlyNotice, /no project source files were modified/i);
});

test("Stage 10.2: non-authentication request is domain-agnostic and skips auth decisions", async () => {
  const intel = await scanFixture(EXPRESS_FIXTURE);
  const request =
    "Update /api/users response format to include user count metadata and update documentation.";

  const plan = generateAdvancedEngineeringPlan({
    projectId: "proj-express",
    projectSource: "created",
    request,
    intelligence: intel,
  });

  assert.equal(plan.originalRequest, request);
  assert.equal(
    plan.userDecisions.some((d) => d.id === "DEC-AUTH-STRATEGY"),
    false,
    "Non-auth request must not trigger auth strategy decision"
  );
  assert.ok(plan.tasks.length >= 2);
  assert.equal(plan.validation.valid, true);
  assert.equal(plan.dependencyGraph.valid, true);
  assert.ok(
    plan.tasks.some((t) =>
      t.affectedFiles.some((f) => f.path === "services/users.js" || f.path === "server.js")
    )
  );
});

test("Stage 10.2: existing auth layer avoids unnecessary auth strategy decision", async () => {
  const fixtureWithAuth = {
    ...EXPRESS_FIXTURE,
    "middleware/auth.js": `
function requireAuth(req, res, next) {
  if (!req.headers.authorization) return res.status(401).json({ error: 'unauthorized' });
  next();
}
module.exports = { requireAuth };
`,
  };
  const intel = await scanFixture(fixtureWithAuth);
  const plan = generateAdvancedEngineeringPlan({
    projectId: "proj-express-auth",
    projectSource: "created",
    request: "Add authentication middleware to /api/status and protect the route.",
    intelligence: intel,
  });

  assert.equal(
    plan.userDecisions.some((d) => d.id === "DEC-AUTH-STRATEGY"),
    false,
    "Should not ask auth strategy when an auth middleware module already exists"
  );
  assert.ok(
    plan.architecturalDecisions.some(
      (ad) => ad.status === "confirmed" && /existing authentication/i.test(ad.title)
    )
  );
});

test("Stage 10.2: DAG detects cycles, invalid references, parallel groups, and critical path", () => {
  const cyclic = resolveTaskDependencies([
    { id: "A", dependencies: ["C"], complexity: "medium" },
    { id: "B", dependencies: ["A"], complexity: "small" },
    { id: "C", dependencies: ["B"], complexity: "large" },
  ]);
  assert.equal(cyclic.valid, false);
  assert.ok(cyclic.cycles.length > 0);
  assert.ok(cyclic.errors.some((e) => /circular dependency/i.test(e)));
  assert.deepEqual(cyclic.criticalPath, []);

  const invalidDep = resolveTaskDependencies([
    { id: "TASK-1", dependencies: ["MISSING-99"], complexity: "medium" },
  ]);
  assert.equal(invalidDep.valid, false);
  assert.ok(invalidDep.missingDependencies["TASK-1"].includes("MISSING-99"));

  const valid = resolveTaskDependencies([
    { id: "TASK-1", dependencies: [], complexity: "small" },
    { id: "TASK-2", dependencies: ["TASK-1"], complexity: "large" },
    { id: "TASK-3", dependencies: ["TASK-1"], complexity: "small" },
    { id: "TASK-4", dependencies: ["TASK-2", "TASK-3"], complexity: "medium" },
  ]);
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.levels, [["TASK-1"], ["TASK-2", "TASK-3"], ["TASK-4"]]);
  assert.deepEqual(valid.criticalPath, ["TASK-1", "TASK-2", "TASK-4"]);
  assert.equal(valid.criticalPathWeight, 7); // 1 + 4 + 2

  const cp = computeCriticalPath(
    [
      { id: "TASK-1", dependencies: [], complexity: "small" },
      { id: "TASK-2", dependencies: ["TASK-1"], complexity: "large" },
      { id: "TASK-3", dependencies: ["TASK-1"], complexity: "small" },
      { id: "TASK-4", dependencies: ["TASK-2", "TASK-3"], complexity: "medium" },
    ],
    valid
  );
  assert.deepEqual(cp.path, ["TASK-1", "TASK-2", "TASK-4"]);

  const explanations = buildDependencyExplanations(
    [
      { id: "TASK-1", dependencies: [] },
      { id: "TASK-2", dependencies: ["TASK-1"] },
    ],
    resolveTaskDependencies([
      { id: "TASK-1", dependencies: [] },
      { id: "TASK-2", dependencies: ["TASK-1"] },
    ])
  );
  assert.match(explanations["TASK-1"], /unblocks TASK-2/);
  assert.match(explanations["TASK-2"], /Waits on TASK-1/);
});

test("Stage 10.2: validateEngineeringPlan catches missing criteria, orphans, unsafe paths, >4 options, and scope drift", () => {
  const invalidGraph = resolveTaskDependencies([
    { id: "T1", dependencies: ["T2"] },
    { id: "T2", dependencies: ["T1"] },
  ]);

  const report = validateEngineeringPlan({
    originalRequest: "Original user goal",
    requirements: [
      {
        id: "REQ-1",
        originalIntent: "Different unrequested goal",
        normalizedDescription: "Do something else",
        category: "feature",
        priority: "medium",
        acceptanceCriteria: ["Done"],
        affectedFiles: [],
        relatedSymbols: [],
        relatedRoutes: [],
        relatedServices: [],
        dependencies: [],
        assumptions: [],
        uncertainties: [],
        riskLevel: "low",
        sourceEvidence: [],
      },
    ],
    tasks: [
      {
        taskId: "T1",
        title: "Orphan task",
        description: "desc",
        objective: "obj",
        taskType: "backend",
        priority: "medium",
        affectedFiles: [
          { path: "../secret.env", status: "verified_existing", reason: "unsafe" },
        ],
        relevantSourceEvidence: [],
        requiredDependencies: ["T2"],
        expectedOutputs: [],
        acceptanceCriteria: [],
        verificationCommands: [],
        verification: "",
        riskClassification: "low",
        riskReason: "test",
        estimatedComplexity: "small",
        complexity: "small",
        requiresApproval: false,
        approvalReason: null,
        requirementIds: [],
        blockedByDecisionIds: [],
        executionOrder: 1,
        status: "blocked",
      },
      {
        taskId: "T2",
        title: "Cycle partner",
        description: "desc",
        objective: "obj",
        taskType: "backend",
        priority: "medium",
        affectedFiles: [],
        relevantSourceEvidence: [],
        requiredDependencies: ["T1"],
        expectedOutputs: [],
        acceptanceCriteria: ["ok"],
        verificationCommands: ["npm test"],
        verification: "npm test",
        riskClassification: "low",
        riskReason: "test",
        estimatedComplexity: "small",
        complexity: "small",
        requiresApproval: false,
        approvalReason: null,
        requirementIds: [],
        blockedByDecisionIds: [],
        executionOrder: 2,
        status: "blocked",
      },
    ],
    dependencyGraph: invalidGraph,
    userDecisions: [
      {
        id: "DEC-TOO-MANY",
        question: "Pick one",
        whyItMatters: "test",
        essential: true,
        options: [
          { id: "1", label: "1", description: "", pros: [], cons: [], consequences: "" },
          { id: "2", label: "2", description: "", pros: [], cons: [], consequences: "" },
          { id: "3", label: "3", description: "", pros: [], cons: [], consequences: "" },
          { id: "4", label: "4", description: "", pros: [], cons: [], consequences: "" },
          { id: "5", label: "5", description: "", pros: [], cons: [], consequences: "" },
        ],
        recommendedOptionId: null,
        affectedRequirementIds: ["REQ-1"],
        affectedTaskIds: ["T1"],
        status: "pending",
        selectedOptionId: "1",
      },
    ],
  });

  assert.equal(report.valid, false);
  assert.equal(report.status, "invalid");
  assert.equal(report.checks.requirementsHaveTasks, false);
  assert.equal(report.checks.tasksHaveAcceptanceCriteria, false);
  assert.equal(report.checks.tasksHaveVerification, false);
  assert.equal(report.checks.affectedFilesSupported, false);
  assert.equal(report.checks.graphAcyclic, false);
  assert.equal(report.checks.noUnexplainedOrphans, false);
  assert.equal(report.checks.noSilentDecisionAssumptions, false);
  assert.equal(report.checks.withinRequestScope, false);
});

test("Stage 10.2: ambiguous request triggers clarifying decision and GitHub remains read-only", async () => {
  const intel = await scanFixture(EXPRESS_FIXTURE, { source: "github" });
  const impact = analyzeProjectWideChange({
    projectId: "proj-gh",
    projectSource: "github",
    request: "Improve something",
    intelligence: intel,
  });

  const plan = generateAdvancedEngineeringPlan({
    projectId: "proj-gh",
    projectSource: "github",
    request: "Improve something",
    intelligence: intel,
    impactAnalysis: impact,
  });

  assert.ok(plan.userDecisions.some((d) => d.id === "DEC-TARGET-SCOPE"));
  assert.ok(
    plan.limitations.some((l) => /github project access is strictly read-only/i.test(l))
  );
  assert.equal(plan.architecturalContext.projectSource, "github");
});

test("Stage 10.2: engineering plan API route enforces authentication and Zod validation", async () => {
  let authed = false;
  let calledService = false;

  const routeLoad = createTsLoader({
    "@/lib/session": {
      getServerSession: async () => (authed ? { user: { id: "user-1" } } : null),
    },
    "@/lib/agent/planning/engineering-plan-service": {
      createAdvancedEngineeringPlanForProject: async () => {
        calledService = true;
        return {
          engineeringPlan: { planId: "engplan_mock", validationStatus: "valid" },
          plan: { id: "plan-uuid-1" },
        };
      },
    },
  });

  const { POST } = routeLoad(
    "app/api/projects/[projectId]/agent/plans/engineering/route.ts"
  );

  // Unauthenticated -> 401
  const res401 = await POST(
    new Request("http://localhost/api/projects/p1/agent/plans/engineering", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: "Add auth middleware" }),
    }),
    { params: Promise.resolve({ projectId: "p1" }) }
  );
  assert.equal(res401.status, 401);
  assert.equal(calledService, false);

  // Invalid short body -> 400
  authed = true;
  const res400 = await POST(
    new Request("http://localhost/api/projects/p1/agent/plans/engineering", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: "hi" }),
    }),
    { params: Promise.resolve({ projectId: "p1" }) }
  );
  assert.equal(res400.status, 400);
  assert.equal(calledService, false);

  // Valid request -> 201
  const res201 = await POST(
    new Request("http://localhost/api/projects/p1/agent/plans/engineering", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: "Add auth middleware to /api/status" }),
    }),
    { params: Promise.resolve({ projectId: "p1" }) }
  );
  assert.equal(res201.status, 201);
  assert.equal(calledService, true);
});
