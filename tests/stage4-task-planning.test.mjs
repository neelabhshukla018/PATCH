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
    if (specifier in mocks) {
      return { kind: "mock", value: mocks[specifier] };
    }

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
      "exports",
      "require",
      "module",
      "__filename",
      "__dirname",
      transpiled.outputText
    );
    fn(mod.exports, req, mod, filePath, path.dirname(filePath));
    return mod.exports;
  }

  return {
    load(relativeToRoot) {
      return loadFile(path.join(ROOT, relativeToRoot));
    },
  };
}

function makeSampleImplementationPlan() {
  return {
    schemaVersion: "1.0",
    objective: "Add user settings preferences page",
    projectUnderstanding: ["Uses Next.js App Router and Prisma"],
    filesInvolved: [
      {
        path: "src/app/settings/page.tsx",
        status: "newly_proposed",
        reason: "New settings UI route",
      },
      {
        path: "prisma/schema.prisma",
        status: "verified_existing",
        reason: "Add preference columns",
      },
    ],
    steps: [
      {
        id: "step-1",
        title: "Inspect existing user authentication model",
        description: "Review current auth session and user table.",
        relevantFiles: [
          {
            path: "prisma/schema.prisma",
            status: "verified_existing",
            reason: "Check existing User fields",
          },
        ],
        dependencies: [],
        expectedResult: "Clear map of existing user schema",
        riskLevel: "low",
        verification: "Confirm fields in schema.prisma",
      },
      {
        id: "step-2",
        title: "Build settings API route handler",
        description: "Create route.ts endpoint to read and update preferences.",
        relevantFiles: [
          {
            path: "src/app/api/settings/route.ts",
            status: "newly_proposed",
            reason: "Settings REST endpoint",
          },
        ],
        dependencies: ["step-1"],
        expectedResult: "API validates and saves preferences",
        riskLevel: "medium",
        verification: "Verify auth and Zod validation",
      },
      {
        id: "step-3",
        title: "Create settings UI component page",
        description: "Render responsive settings form component.",
        relevantFiles: [
          {
            path: "src/app/settings/page.tsx",
            status: "newly_proposed",
            reason: "Settings UI",
          },
        ],
        dependencies: ["step-1"],
        expectedResult: "Users can edit preferences in the UI",
        riskLevel: "low",
        verification: "Check mobile and desktop rendering",
      },
      {
        id: "step-4",
        title: "Add unit and integration tests for settings",
        description: "Test API authorization, validation, and UI updates.",
        relevantFiles: [
          {
            path: "tests/settings.test.mjs",
            status: "newly_proposed",
            reason: "Automated verification",
          },
        ],
        dependencies: ["step-2", "step-3"],
        expectedResult: "Tests cover happy path and edge cases",
        riskLevel: "medium",
        verification: "Run node --test",
      },
    ],
    risks: ["Ensure unauthorized users cannot update other profiles"],
    missingInformation: [],
    expectedOutcome: "Users can view and persist settings preferences.",
    generatedAt: new Date().toISOString(),
    readOnlyNotice: "Planning only",
  };
}

// =========================================================================
// 1. Dependency Resolver (DAG)
// =========================================================================

test("DAG resolver calculates valid topological order, parallel levels, ready and blocked tasks", () => {
  const loader = createTsLoader();
  const { resolveTaskDependencies } = loader.load(
    "src/lib/agent/planning/dependency-resolver.ts"
  );

  const graph = resolveTaskDependencies([
    { id: "TASK-4", dependencies: ["TASK-2", "TASK-3"], executionOrder: 4 },
    { id: "TASK-2", dependencies: ["TASK-1"], executionOrder: 2 },
    { id: "TASK-3", dependencies: ["TASK-1"], executionOrder: 3 },
    { id: "TASK-1", dependencies: [], executionOrder: 1 },
  ]);

  assert.equal(graph.valid, true);
  assert.equal(graph.errors.length, 0);
  assert.deepEqual(graph.executionOrder, [
    "TASK-1",
    "TASK-2",
    "TASK-3",
    "TASK-4",
  ]);
  assert.deepEqual(graph.levels, [
    ["TASK-1"],
    ["TASK-2", "TASK-3"],
    ["TASK-4"],
  ]);
  assert.deepEqual(graph.independentTaskIds, ["TASK-1"]);
  assert.deepEqual(graph.readyTaskIds, ["TASK-1"]);
  assert.deepEqual(graph.blockedTaskIds.sort(), [
    "TASK-2",
    "TASK-3",
    "TASK-4",
  ]);
});

test("DAG resolver detects missing dependencies, self-dependencies, and cycles", () => {
  const loader = createTsLoader();
  const { resolveTaskDependencies } = loader.load(
    "src/lib/agent/planning/dependency-resolver.ts"
  );

  const missing = resolveTaskDependencies([
    { id: "TASK-1", dependencies: ["TASK-99"] },
  ]);
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.some((e) => e.includes("TASK-99")));

  const selfDep = resolveTaskDependencies([
    { id: "TASK-1", dependencies: ["TASK-1"] },
  ]);
  assert.equal(selfDep.valid, false);
  assert.ok(selfDep.errors.some((e) => e.includes("cannot depend on itself")));

  const cycle = resolveTaskDependencies([
    { id: "TASK-1", dependencies: ["TASK-3"] },
    { id: "TASK-2", dependencies: ["TASK-1"] },
    { id: "TASK-3", dependencies: ["TASK-2"] },
  ]);
  assert.equal(cycle.valid, false);
  assert.ok(cycle.cycles.length >= 1);
  assert.ok(cycle.errors.some((e) => e.includes("Circular dependency")));
});

test("Manual reorder validation rejects violating dependency constraints", () => {
  const loader = createTsLoader();
  const { validateManualOrder } = loader.load(
    "src/lib/agent/planning/dependency-resolver.ts"
  );

  const tasks = [
    { id: "TASK-1", dependencies: [] },
    { id: "TASK-2", dependencies: ["TASK-1"] },
  ];

  assert.equal(validateManualOrder(tasks, ["TASK-1", "TASK-2"]).valid, true);
  assert.equal(validateManualOrder(tasks, ["TASK-2", "TASK-1"]).valid, false);
  assert.equal(validateManualOrder(tasks, ["TASK-1"]).valid, false);
});

// =========================================================================
// 2. Task Decomposition & Project-Aware Validation
// =========================================================================

test("Decomposer maps Stage 3 plan into structured tasks across categories and never marks completed", () => {
  const loader = createTsLoader();
  const { decomposeImplementationPlan } = loader.load(
    "src/lib/agent/planning/task-decomposer.ts"
  );

  const result = decomposeImplementationPlan({
    implementationPlan: makeSampleImplementationPlan(),
    source: "created",
    knownProjectPaths: new Set(["prisma/schema.prisma"]),
    sourceAvailable: true,
  });

  assert.equal(result.tasks.length, 4);
  assert.equal(result.dependencyGraph.valid, true);
  assert.deepEqual(
    result.tasks.map((t) => t.id),
    ["TASK-1", "TASK-2", "TASK-3", "TASK-4"]
  );
  assert.equal(result.tasks[0].category, "investigation");
  assert.equal(result.tasks[0].status, "ready");
  assert.equal(result.tasks[1].category, "api");
  assert.equal(result.tasks[1].status, "blocked");
  assert.equal(result.tasks[2].category, "frontend");
  assert.equal(result.tasks[3].category, "testing");
  assert.ok(result.tasks.every((t) => t.status !== "completed"));
  assert.equal(
    result.tasks[0].fileReferences[0].status,
    "verified_existing"
  );
  assert.equal(
    result.tasks[1].fileReferences[0].status,
    "newly_proposed"
  );
});

test("Decomposer handles disconnected local project and relabels unverified files honestly", () => {
  const loader = createTsLoader();
  const { decomposeImplementationPlan } = loader.load(
    "src/lib/agent/planning/task-decomposer.ts"
  );

  const plan = makeSampleImplementationPlan();
  plan.steps[0].relevantFiles.push({
    path: "src/nonexistent-hallucinated.ts",
    status: "verified_existing",
    reason: "Model thought this existed",
  });

  const localDisconnected = decomposeImplementationPlan({
    implementationPlan: plan,
    source: "local",
    knownProjectPaths: new Set(["prisma/schema.prisma"]),
    sourceAvailable: false,
  });

  assert.equal(localDisconnected.sourceContext.requiresReconnect, true);
  assert.equal(
    localDisconnected.tasks[0].fileReferences[0].status,
    "unavailable"
  );

  const createdConnected = decomposeImplementationPlan({
    implementationPlan: plan,
    source: "created",
    knownProjectPaths: new Set(["prisma/schema.prisma"]),
    sourceAvailable: true,
  });

  const hallucinated = createdConnected.tasks[0].fileReferences.find(
    (f) => f.path === "src/nonexistent-hallucinated.ts"
  );
  assert.equal(hallucinated.status, "newly_proposed");
  assert.ok(createdConnected.warnings.length >= 1);
});

test("Validator rejects path traversal and downgrades premature completed status", () => {
  const loader = createTsLoader();
  const { validateTaskPlan } = loader.load(
    "src/lib/agent/planning/task-validator.ts"
  );

  const res = validateTaskPlan([
    {
      id: "TASK-1",
      title: "Bad path task",
      description: "Attempt traversal",
      category: "backend",
      priority: "high",
      complexity: "small",
      status: "completed",
      dependencies: [],
      fileReferences: [
        {
          path: "../../etc/passwd",
          status: "verified_existing",
          reason: "bad",
        },
      ],
      expectedOutcome: "",
      acceptanceCriteria: [],
      verification: "",
      riskLevel: "high",
      executionOrder: 1,
    },
  ]);

  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes("unsafe file path")));
  assert.equal(res.normalizedTasks[0].status, "pending");
});

// =========================================================================
// 3. Zod Schemas (Explicit Approval & Untrusted Input Protection)
// =========================================================================

test("Approval schema requires explicit confirmApproval: true", () => {
  const loader = createTsLoader();
  const { approvePlanRequestSchema, patchPlanRequestSchema } = loader.load(
    "src/lib/agent/planning/task-schema.ts"
  );

  assert.equal(
    approvePlanRequestSchema.safeParse({ expectedVersion: 1 }).success,
    false
  );
  assert.equal(
    approvePlanRequestSchema.safeParse({
      expectedVersion: 1,
      confirmApproval: false,
    }).success,
    false
  );
  assert.equal(
    approvePlanRequestSchema.safeParse({
      expectedVersion: 1,
      confirmApproval: true,
    }).success,
    true
  );

  // Patch schema strips any client-supplied status or approvedAt fields
  const parsed = patchPlanRequestSchema.parse({
    expectedVersion: 1,
    title: "Updated title",
    status: "approved",
    approvedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal("status" in parsed, false);
  assert.equal("approvedAt" in parsed, false);
});

// =========================================================================
// 4. Editing, Versioning, Approval Workflow & Ownership Isolation
// =========================================================================

function createInMemoryPlanStore() {
  const plans = new Map();
  const tasks = new Map(); // planId -> Array<task>
  const revisions = new Map(); // planId -> Array<revision>
  let seq = 1;
  const nextUuid = () => {
    const hex = String(seq++).padStart(12, "0");
    return `00000000-0000-4000-8000-${hex}`;
  };

  const hydrate = (plan) => ({
    ...plan,
    tasks: [...(tasks.get(plan.id) ?? [])],
    revisions: [...(revisions.get(plan.id) ?? [])],
  });

  const prisma = {
    agentConversation: {
      async findFirst({ where }) {
        return where.id ? { id: where.id } : null;
      },
    },
    agentTaskPlan: {
      async create({ data }) {
        const now = new Date();
        const plan = {
          id: nextUuid(),
          ...data,
          approvedAt: data.approvedAt ?? null,
          approvedByUserId: data.approvedByUserId ?? null,
          rejectedAt: data.rejectedAt ?? null,
          rejectionReason: data.rejectionReason ?? null,
          cancelledAt: data.cancelledAt ?? null,
          createdAt: now,
          updatedAt: now,
        };
        plans.set(plan.id, plan);
        tasks.set(plan.id, []);
        revisions.set(plan.id, []);
        return plan;
      },
      async findFirst({ where }) {
        for (const p of plans.values()) {
          if (
            p.id === where.id &&
            p.userId === where.userId &&
            p.projectId === where.projectId
          ) {
            return hydrate(p);
          }
        }
        return null;
      },
      async findUniqueOrThrow({ where }) {
        const p = plans.get(where.id);
        if (!p) throw new Error("Not found");
        return hydrate(p);
      },
      async findMany({ where }) {
        const list = [];
        for (const p of plans.values()) {
          if (p.userId === where.userId && p.projectId === where.projectId) {
            list.push(hydrate(p));
          }
        }
        return list;
      },
      async update({ where, data }) {
        const p = plans.get(where.id);
        const updated = { ...p, ...data };
        plans.set(where.id, updated);
        return updated;
      },
      async updateMany({ where, data }) {
        const p = plans.get(where.id);
        if (
          !p ||
          p.userId !== where.userId ||
          p.projectId !== where.projectId ||
          (where.version !== undefined && p.version !== where.version) ||
          (where.status !== undefined && p.status !== where.status)
        ) {
          return { count: 0 };
        }
        plans.set(where.id, { ...p, ...data });
        return { count: 1 };
      },
      async deleteMany({ where }) {
        const p = plans.get(where.id);
        if (!p || p.userId !== where.userId || p.projectId !== where.projectId) {
          return { count: 0 };
        }
        plans.delete(where.id);
        return { count: 1 };
      },
    },
    agentTask: {
      async createMany({ data }) {
        for (const row of data) {
          const list = tasks.get(row.planId) ?? [];
          const now = new Date();
          list.push({ id: nextUuid(), ...row, createdAt: now, updatedAt: now });
          tasks.set(row.planId, list);
        }
        return { count: data.length };
      },
      async deleteMany({ where }) {
        const prev = tasks.get(where.planId) ?? [];
        tasks.set(where.planId, []);
        return { count: prev.length };
      },
      async updateMany({ where, data }) {
        const list = tasks.get(where.planId) ?? [];
        let count = 0;
        for (let i = 0; i < list.length; i++) {
          if (list[i].taskKey === where.taskKey) {
            list[i] = { ...list[i], ...data, updatedAt: new Date() };
            count++;
          }
        }
        return { count };
      },
    },
    agentTaskPlanRevision: {
      async create({ data }) {
        const list = revisions.get(data.planId) ?? [];
        const rev = { id: nextUuid(), ...data, createdAt: new Date() };
        list.push(rev);
        revisions.set(data.planId, list);
        return rev;
      },
    },
    async $transaction(fn) {
      return fn(prisma);
    },
  };

  return { prisma, plans };
}

test("Full lifecycle: create -> edit -> version conflict -> approve -> immutable -> revise -> cross-user blocked", async () => {
  const { prisma } = createInMemoryPlanStore();
  const projectId = "11111111-1111-4111-8111-111111111111";
  const ownerId = "22222222-2222-4222-8222-222222222222";
  const otherUserId = "33333333-3333-4333-8333-333333333333";

  const mocks = {
    "server-only": {},
    "@/lib/prisma": { prisma },
    "@/lib/projects/project-service": {
      async validateProjectOwnership(uid, pid) {
        if (uid !== ownerId || pid !== projectId) {
          const err = new Error("Project not found.");
          err.status = 404;
          throw err;
        }
        return { id: pid, userId: uid, source: "CREATED" };
      },
      toUnifiedProjectSession() {
        return {
          source: "created",
          status: "ready",
          structure: {
            fileTree: [{ path: "prisma/schema.prisma", name: "schema.prisma", type: "file" }],
          },
          runtime: { limitations: [] },
        };
      },
    },
    "@/lib/codebase/scan-service": {
      async getLatestProjectIntelligence() {
        return null;
      },
    },
  };

  const loader = createTsLoader(mocks);
  const planner = loader.load("src/lib/agent/planning/task-planner-service.ts");
  const approval = loader.load("src/lib/agent/planning/approval-service.ts");

  // 1. Create plan from Stage 3 implementation plan
  const created = await planner.createTaskPlanFromImplementation({
    userId: ownerId,
    projectId,
    implementationPlan: makeSampleImplementationPlan(),
  });
  assert.equal(created.status, "awaiting_review");
  assert.equal(created.version, 1);
  assert.equal(created.taskCount, 4);

  // 2. Cross-user access is strictly blocked
  await assert.rejects(
    () => planner.getProjectTaskPlan(otherUserId, projectId, created.id),
    /Project not found/
  );

  // 3. Cannot remove TASK-1 while TASK-2 & TASK-3 depend on it
  await assert.rejects(
    () =>
      planner.editProjectTaskPlan({
        userId: ownerId,
        projectId,
        planId: created.id,
        expectedVersion: 1,
        removeTaskKeys: [{ taskKey: "TASK-1" }],
      }),
    /depend on it/
  );

  // 4. Valid edit increments version and records revision
  const edited = await planner.editProjectTaskPlan({
    userId: ownerId,
    projectId,
    planId: created.id,
    expectedVersion: 1,
    updateTasks: [
      { taskKey: "TASK-3", priority: "critical", title: "Updated UI title" },
    ],
  });
  assert.equal(edited.version, 2);
  assert.equal(
    edited.tasks.find((t) => t.taskKey === "TASK-3").title,
    "Updated UI title"
  );
  assert.equal(edited.revisions.length, 2);

  // 5. Stale version edit is rejected (optimistic concurrency)
  await assert.rejects(
    () =>
      planner.editProjectTaskPlan({
        userId: ownerId,
        projectId,
        planId: created.id,
        expectedVersion: 1,
        title: "Stale overwrite",
      }),
    /modified elsewhere/
  );

  // 6. Explicit approval succeeds and does NOT mark tasks completed
  const approved = await approval.approveProjectTaskPlan({
    userId: ownerId,
    projectId,
    planId: created.id,
    expectedVersion: 2,
    confirmApproval: true,
  });
  assert.equal(approved.status, "approved");
  assert.ok(approved.approvedAt);
  assert.ok(approved.tasks.every((t) => t.status === "approved"));
  assert.ok(approved.tasks.every((t) => t.status !== "completed"));

  // 7. Duplicate approval is rejected
  await assert.rejects(
    () =>
      approval.approveProjectTaskPlan({
        userId: ownerId,
        projectId,
        planId: created.id,
        expectedVersion: approved.version,
        confirmApproval: true,
      }),
    /already been approved/
  );

  // 8. Approved plan is immutable
  await assert.rejects(
    () =>
      planner.editProjectTaskPlan({
        userId: ownerId,
        projectId,
        planId: created.id,
        expectedVersion: approved.version,
        title: "Silent mutation",
      }),
    /immutable/
  );

  // 9. Creating a revised plan branches a new editable draft requiring fresh approval
  const revised = await approval.reviseProjectTaskPlan({
    userId: ownerId,
    projectId,
    planId: created.id,
  });
  assert.notEqual(revised.id, approved.id);
  assert.equal(revised.parentPlanId, approved.id);
  assert.equal(revised.status, "awaiting_review");
  assert.equal(revised.version, 1);
  assert.ok(revised.tasks.every((t) => t.status !== "approved"));
  assert.ok(revised.tasks.every((t) => t.status !== "completed"));
});
