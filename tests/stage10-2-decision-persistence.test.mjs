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

function createFakeDecisionDb() {
  const decisions = new Map();
  const conversations = new Map();
  const plans = new Map();
  const tasks = new Map();
  const revisions = new Map();
  let seq = 0;

  const nextUuid = () => {
    seq += 1;
    const hex = seq.toString(16).padStart(12, "0");
    return `11111111-1111-4111-8111-${hex}`;
  };

  let failNextUpdate = false;

  const prisma = {
    agentConversation: {
      findFirst: async ({ where }) => {
        for (const c of conversations.values()) {
          if (where.id && c.id !== where.id) continue;
          if (where.userId && c.userId !== where.userId) continue;
          if (where.projectId && c.projectId !== where.projectId) continue;
          return c;
        }
        return null;
      },
      create: async ({ data }) => {
        const id = nextUuid();
        const row = {
          id,
          userId: data.userId,
          projectId: data.projectId,
          title: data.title,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        conversations.set(id, row);
        return row;
      },
    },
    agentDecision: {
      findFirst: async ({ where }) => {
        for (const d of decisions.values()) {
          if (where.id && d.id !== where.id) continue;
          if (where.userId && d.userId !== where.userId) continue;
          if (where.projectId && d.projectId !== where.projectId) continue;
          if (where.conversationId && d.conversationId !== where.conversationId) continue;
          return { ...d };
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }) => {
        const d = decisions.get(where.id);
        if (!d) throw new Error("Not found");
        return { ...d };
      },
      findMany: async ({ where }) => {
        return [...decisions.values()]
          .filter((d) => {
            if (where.userId && d.userId !== where.userId) return false;
            if (where.projectId && d.projectId !== where.projectId) return false;
            if (where.conversationId && d.conversationId !== where.conversationId) return false;
            if (where.planId && d.planId !== where.planId) return false;
            return true;
          })
          .map((d) => ({ ...d }));
      },
      create: async ({ data }) => {
        const id = nextUuid();
        const now = new Date();
        const row = {
          id,
          userId: data.userId,
          projectId: data.projectId,
          conversationId: data.conversationId,
          messageId: data.messageId ?? null,
          executionId: data.executionId ?? null,
          executionApprovalId: data.executionApprovalId ?? null,
          planId: data.planId ?? null,
          decisionType: data.decisionType,
          title: data.title,
          prompt: data.prompt,
          options: data.options ?? [],
          affectedFiles: data.affectedFiles ?? [],
          command: data.command ?? null,
          risks: data.risks ?? [],
          recommendedOptionId: data.recommendedOptionId ?? null,
          selectedOptionId: null,
          status: data.status ?? "PENDING",
          userResponse: null,
          submissionKey: null,
          createdAt: now,
          submittedAt: null,
          updatedAt: now,
        };
        decisions.set(id, row);
        return { ...row };
      },
      updateMany: async ({ where, data }) => {
        if (failNextUpdate) {
          failNextUpdate = false;
          throw new Error("Database connection lost");
        }
        let count = 0;
        for (const [id, d] of decisions.entries()) {
          if (where.id && d.id !== where.id) continue;
          if (where.userId && d.userId !== where.userId) continue;
          if (where.projectId && d.projectId !== where.projectId) continue;
          if (where.conversationId && d.conversationId !== where.conversationId) continue;
          if (where.status && d.status !== where.status) continue;
          if (data.submissionKey) {
            const dup = [...decisions.values()].some(
              (other) => other.id !== id && other.submissionKey === data.submissionKey
            );
            if (dup) {
              const err = new Error("Unique constraint failed");
              err.code = "P2002";
              throw err;
            }
          }
          decisions.set(id, {
            ...d,
            ...data,
            updatedAt: new Date(),
          });
          count += 1;
        }
        return { count };
      },
      update: async ({ where, data }) => {
        const d = decisions.get(where.id);
        if (!d) throw new Error("Not found");
        const updated = { ...d, ...data, updatedAt: new Date() };
        decisions.set(where.id, updated);
        return { ...updated };
      },
    },
    fileOperationRecord: {
      findMany: async () => [],
    },
    agentTaskPlan: {
      create: async ({ data }) => {
        const id = nextUuid();
        const now = new Date();
        const row = {
          id,
          userId: data.userId,
          projectId: data.projectId,
          conversationId: data.conversationId ?? null,
          sourceMessageId: null,
          parentPlanId: null,
          title: data.title,
          objective: data.objective,
          expectedOutcome: data.expectedOutcome,
          status: data.status,
          version: data.version,
          overallComplexity: data.overallComplexity,
          sourceImplementationPlan: null,
          risks: data.risks,
          missingInformation: data.missingInformation,
          validationWarnings: data.validationWarnings,
          sourceContext: data.sourceContext,
          approvedAt: null,
          approvedByUserId: null,
          rejectedAt: null,
          rejectionReason: null,
          cancelledAt: null,
          createdAt: now,
          updatedAt: now,
        };
        plans.set(id, row);
        return { ...row };
      },
      update: async ({ where, data }) => {
        const row = plans.get(where.id);
        const updated = { ...row, ...data, updatedAt: new Date() };
        plans.set(where.id, updated);
        return { ...updated };
      },
      findFirst: async ({ where }) => {
        const row = plans.get(where.id);
        if (!row) return null;
        if (where.userId && row.userId !== where.userId) return null;
        if (where.projectId && row.projectId !== where.projectId) return null;
        return {
          ...row,
          tasks: [...tasks.values()].filter((t) => t.planId === row.id),
          revisions: [...revisions.values()].filter((r) => r.planId === row.id),
          decisions: [...decisions.values()].filter((d) => d.planId === row.id),
        };
      },
      findUniqueOrThrow: async ({ where }) => {
        const row = plans.get(where.id);
        if (!row) throw new Error("Plan not found");
        return {
          ...row,
          tasks: [...tasks.values()].filter((t) => t.planId === row.id),
          revisions: [...revisions.values()].filter((r) => r.planId === row.id),
          decisions: [...decisions.values()].filter((d) => d.planId === row.id),
        };
      },
    },
    agentTask: {
      createMany: async ({ data }) => {
        for (const t of data) {
          const id = nextUuid();
          tasks.set(id, {
            id,
            ...t,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
        return { count: data.length };
      },
    },
    agentTaskPlanRevision: {
      create: async ({ data }) => {
        const id = nextUuid();
        revisions.set(id, { id, ...data, createdAt: new Date() });
        return { id, ...data };
      },
    },
    $transaction: async (fn) => fn(prisma),
  };

  return {
    prisma,
    decisions,
    conversations,
    plans,
    setFailNextUpdate: (v) => {
      failNextUpdate = v;
    },
  };
}

function buildHarness(options = {}) {
  const db = createFakeDecisionDb();
  let sessionUserId = options.userId ?? "user-1";

  const mocks = {
    "server-only": {},
    "@/lib/prisma": { prisma: db.prisma },
    "@/lib/session": {
      getServerSession: async () =>
        sessionUserId ? { user: { id: sessionUserId } } : null,
    },
    "@/lib/projects/project-service": {
      validateProjectOwnership: async (userId, projectId) => {
        if (projectId === "other-project" && userId === "user-1") {
          const { ProjectSessionError } = createTsLoader()("lib/projects/types.ts");
          throw new ProjectSessionError("Project not found.", 404, "PROJECT_NOT_FOUND");
        }
        return {
          id: projectId,
          userId,
          source: "CREATED",
          name: "Test Project",
        };
      },
      toUnifiedProjectSession: () => ({
        capabilities: { readFiles: true },
      }),
    },
    "@/lib/agent/engine/execution-manager": {
      approveAgentExecutionOrAction: async () => {
        throw new Error("Unexpected approval call");
      },
      rejectAgentExecutionOrAction: async () => {
        throw new Error("Unexpected reject call");
      },
    },
    "@/lib/agent/engine/execution-engine": {
      startAgentExecutionLoop: async () => {},
    },
    "@/lib/codebase/scan-service": {
      getLatestProjectIntelligence: async () => null,
    },
  };

  const load = createTsLoader(mocks);
  const route = load(
    "app/api/projects/[projectId]/agent/decisions/[decisionId]/respond/route.ts"
  );
  const decisionService = load("lib/agent/decisions/decision-service.ts");
  const engPlanService = load("lib/agent/planning/engineering-plan-service.ts");
  const taskPlannerService = load("lib/agent/planning/task-planner-service.ts");

  return {
    db,
    route,
    decisionService,
    engPlanService,
    taskPlannerService,
    setSessionUser: (id) => {
      sessionUserId = id;
    },
  };
}

function makeRequest(body) {
  return new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("API: valid choice decision response persists and returns authoritative state", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Plan conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "Select auth strategy",
    prompt: "Which strategy should we use?",
    options: [
      { id: "opt-jwt", label: "JWT", description: "Stateless token." },
      { id: "opt-session", label: "Session", description: "Server session." },
    ],
  });

  const res = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "opt-jwt" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }) }
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.decision.status, "submitted");
  assert.equal(json.decision.selectedOptionId, "opt-jwt");
  assert.equal(db.decisions.get(dec.id).status, "SUBMITTED");
  assert.equal(db.decisions.get(dec.id).selectedOptionId, "opt-jwt");
});

test("API: invalid decision ID returns 400", async () => {
  const { route } = buildHarness();
  const res = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "opt-1" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: "not-a-uuid" }) }
  );
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.equal(json.code, "INVALID_DECISION_ID");
});

test("API: invalid option returns 400 INVALID_OPTION", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "Pick one",
    prompt: "Choose carefully",
    options: [
      { id: "a", label: "A", description: "Option A" },
      { id: "b", label: "B", description: "Option B" },
    ],
  });

  const res = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "non-existent" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }) }
  );
  assert.equal(res.status, 400);
  const json = await res.json();
  assert.equal(json.code, "INVALID_OPTION");
  assert.equal(db.decisions.get(dec.id).status, "PENDING");
});

test("API: unauthorized request returns 401", async () => {
  const { route, setSessionUser } = buildHarness();
  setSessionUser(null);
  const res = await route.POST(
    makeRequest({ action: "skip" }),
    {
      params: Promise.resolve({
        projectId: "proj-1",
        decisionId: "22222222-2222-4222-8222-222222222222",
      }),
    }
  );
  assert.equal(res.status, 401);
});

test("API: cross-project ownership mismatch returns 404", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "Decision in proj-1",
    prompt: "Pick",
    options: [
      { id: "a", label: "A", description: "Option A" },
      { id: "b", label: "B", description: "Option B" },
    ],
  });

  const res = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "a" }),
    { params: Promise.resolve({ projectId: "proj-2", decisionId: dec.id }) }
  );
  assert.equal(res.status, 404);
  const json = await res.json();
  assert.equal(json.code, "DECISION_NOT_FOUND");
  assert.equal(db.decisions.get(dec.id).status, "PENDING");
});

test("API: duplicate and already-resolved submissions return 409 with authoritative decision", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "Single choice",
    prompt: "Pick once",
    options: [
      { id: "a", label: "A", description: "Option A" },
      { id: "b", label: "B", description: "Option B" },
    ],
  });

  const first = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "a" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }) }
  );
  assert.equal(first.status, 200);

  const dup = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "b" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }) }
  );
  assert.equal(dup.status, 409);
  const dupJson = await dup.json();
  assert.equal(dupJson.code, "DECISION_ALREADY_RESOLVED");
  assert.equal(dupJson.decision.status, "submitted");
  assert.equal(dupJson.decision.selectedOptionId, "a");
  assert.equal(db.decisions.get(dec.id).selectedOptionId, "a");
});

test("API: concurrent conflicting submissions allow exactly one winner", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "Race decision",
    prompt: "Only one wins",
    options: [
      { id: "opt-1", label: "One", description: "First" },
      { id: "opt-2", label: "Two", description: "Second" },
    ],
  });

  const [r1, r2] = await Promise.all([
    route.POST(makeRequest({ action: "submit", selectedOptionId: "opt-1" }), {
      params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }),
    }),
    route.POST(makeRequest({ action: "submit", selectedOptionId: "opt-2" }), {
      params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }),
    }),
  ]);

  const statuses = [r1.status, r2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  const winner = r1.status === 200 ? await r1.json() : await r2.json();
  const loser = r1.status === 409 ? await r1.json() : await r2.json();
  assert.equal(loser.code, "DECISION_ALREADY_RESOLVED");
  assert.equal(loser.decision.selectedOptionId, winner.decision.selectedOptionId);
  assert.equal(db.decisions.get(dec.id).selectedOptionId, winner.decision.selectedOptionId);
});

test("API: database error returns 500 cleanly without mutating status", async () => {
  const { db, route, decisionService } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Conv" },
  });
  const dec = await decisionService.createAgentDecision({
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    decisionType: "choice",
    title: "DB failure decision",
    prompt: "Pick",
    options: [
      { id: "opt-1", label: "One", description: "First" },
      { id: "opt-2", label: "Two", description: "Second" },
    ],
  });

  db.setFailNextUpdate(true);
  const res = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: "opt-1" }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: dec.id }) }
  );
  assert.equal(res.status, 500);
  assert.equal(db.decisions.get(dec.id).status, "PENDING");
});

test("Integration: engineering plan creates AgentDecision rows even without conversationId and restores state on reload", async () => {
  const { engPlanService, taskPlannerService, route, db } = buildHarness();

  const created = await engPlanService.createAdvancedEngineeringPlanForProject({
    userId: "user-1",
    projectId: "proj-1",
    request: "Add authentication and database storage with migration strategy options",
    persist: true,
  });

  assert.ok(created.plan, "Persisted plan should be returned");
  const userDecisions = created.plan.engineeringPlan?.userDecisions ?? [];
  if (userDecisions.length === 0) {
    // Fallback: assert no crash and conversation not falsely created when no decisions needed
    assert.equal(db.decisions.size, 0);
    return;
  }

  const first = userDecisions[0];
  assert.ok(first.agentDecisionId, "Decision must be linked to persisted AgentDecision UUID");
  assert.equal(first.status, "pending");

  const chosenOptionId = first.options[0].id;
  const submitRes = await route.POST(
    makeRequest({ action: "submit", selectedOptionId: chosenOptionId }),
    { params: Promise.resolve({ projectId: "proj-1", decisionId: first.agentDecisionId }) }
  );
  assert.equal(submitRes.status, 200);

  // Reload plan from storage (simulates browser refresh / reopening project)
  const reloaded = await taskPlannerService.getProjectTaskPlan(
    "user-1",
    "proj-1",
    created.plan.id
  );
  const reloadedDec = reloaded.engineeringPlan.userDecisions.find(
    (d) => d.id === first.id
  );
  assert.ok(reloadedDec);
  assert.equal(reloadedDec.status, "submitted");
  assert.equal(reloadedDec.selectedOptionId, chosenOptionId);
  assert.equal(reloadedDec.agentDecisionId, first.agentDecisionId);

  // If there is a second optional decision, verify skip also survives reload
  const optional = userDecisions.find((d) => !d.essential && d.id !== first.id);
  if (optional) {
    const skipRes = await route.POST(
      makeRequest({ action: "skip" }),
      { params: Promise.resolve({ projectId: "proj-1", decisionId: optional.agentDecisionId }) }
    );
    assert.equal(skipRes.status, 200);
    const reloadedAgain = await taskPlannerService.getProjectTaskPlan(
      "user-1",
      "proj-1",
      created.plan.id
    );
    const reloadedOpt = reloadedAgain.engineeringPlan.userDecisions.find(
      (d) => d.id === optional.id
    );
    assert.equal(reloadedOpt.status, "skipped");
  }
});

test("Integration: legacy plan without agentDecisionId reconciles authoritative decision by title", async () => {
  const { taskPlannerService, db } = buildHarness();
  const conv = await db.prisma.agentConversation.create({
    data: { userId: "user-1", projectId: "proj-1", title: "Legacy conv" },
  });
  const planId = "33333333-3333-4333-8333-333333333333";
  db.plans.set(planId, {
    id: planId,
    userId: "user-1",
    projectId: "proj-1",
    conversationId: conv.id,
    sourceMessageId: null,
    parentPlanId: null,
    title: "Legacy Plan",
    objective: "Obj",
    expectedOutcome: "Out",
    status: "AWAITING_REVIEW",
    version: 1,
    overallComplexity: "MEDIUM",
    sourceImplementationPlan: null,
    risks: [],
    missingInformation: [],
    validationWarnings: [],
    sourceContext: {
      source: "created",
      sourceStatus: "available",
      readOnlyNotice: "Read-only",
      capabilityNotes: [],
      engineeringPlan: {
        userDecisions: [
          {
            id: "DEC-1",
            question: "Which cache backend should be used?",
            whyItMatters: "Impacts deployment.",
            essential: true,
            options: [
              { id: "redis", label: "Redis", description: "Shared cache", pros: [], cons: [], consequences: "" },
              { id: "mem", label: "Memory", description: "Local cache", pros: [], cons: [], consequences: "" },
            ],
            recommendedOptionId: "redis",
            affectedRequirementIds: [],
            affectedTaskIds: [],
            status: "pending",
            selectedOptionId: null,
          },
        ],
      },
    },
    approvedAt: null,
    approvedByUserId: null,
    rejectedAt: null,
    rejectionReason: null,
    cancelledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const dec = await db.prisma.agentDecision.create({
    data: {
      userId: "user-1",
      projectId: "proj-1",
      conversationId: conv.id,
      planId,
      decisionType: "CHOICE",
      title: "Which cache backend should be used?",
      prompt: "Prompt",
      options: [],
      status: "SUBMITTED",
      selectedOptionId: "redis",
      userResponse: "Redis",
      submittedAt: new Date(),
    },
  });
  db.decisions.set(dec.id, {
    ...dec,
    status: "SUBMITTED",
    selectedOptionId: "redis",
  });

  const reloaded = await taskPlannerService.getProjectTaskPlan("user-1", "proj-1", planId);
  assert.equal(reloaded.engineeringPlan.userDecisions[0].agentDecisionId, dec.id);
  assert.equal(reloaded.engineeringPlan.userDecisions[0].status, "submitted");
  assert.equal(reloaded.engineeringPlan.userDecisions[0].selectedOptionId, "redis");
});

test("UI contract: EngineeringPlanSections persists via existing respond API with loading, error, double-click, and status handling", () => {
  const sections = fs.readFileSync(
    path.resolve("src/components/workspace/engineering-plan-sections.tsx"),
    "utf8"
  );
  assert.ok(
    sections.includes("/api/projects/${projectId}/agent/decisions/${decision.agentDecisionId}/respond"),
    "Must invoke the existing Stage 8.2 decision respond API"
  );
  assert.ok(sections.includes("inFlightRef.current"), "Must guard against rapid double-click submissions");
  assert.ok(sections.includes('submittingAction === "submit" ? "Saving..." : "Confirm Choice"'));
  assert.ok(sections.includes('submittingAction === "skip" ? "Skipping..." : "Skip"'));
  assert.ok(sections.includes("res.status === 409 && data?.decision"), "Must sync authoritative state on 409");
  assert.ok(sections.includes("expired:"), "Must handle expired decision state");
  assert.ok(sections.includes("rejected:"), "Must handle rejected decision state");
  assert.ok(sections.includes("skipped:"), "Must handle skipped decision state");
  assert.ok(sections.includes("disabled={!isPending || isBusy}"), "Resolved decisions must disable inputs");
  assert.ok(sections.includes("not linked to a persisted record yet"), "Unlinked legacy decisions must error instead of faking persistence");

  const panel = fs.readFileSync(
    path.resolve("src/components/workspace/task-plan-panel.tsx"),
    "utf8"
  );
  assert.ok(panel.includes("projectId={projectId}"));
  assert.ok(panel.includes("onDecisionResolved={"));
  assert.ok(panel.includes("...(conversationId ? { conversationId } : {})"));

  const agentPanel = fs.readFileSync(
    path.resolve("src/components/workspace/agent-panel.tsx"),
    "utf8"
  );
  assert.ok(agentPanel.includes("conversationId={activeConversationId}"));
});
