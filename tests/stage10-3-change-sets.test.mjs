import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import Module from "node:module";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const ROOT = path.resolve(process.cwd());
const SRC_DIR = path.join(ROOT, "src");

function sha256(content) {
  return `sha256:${crypto.createHash("sha256").update(content).digest("hex")}`;
}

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
  return { loadFile };
}

const baseLoader = createTsLoader({
  "server-only": {},
});

const lifecycle = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/change-set-lifecycle.ts")
);
const conflicts = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/change-set-conflicts.ts")
);
const schemas = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/change-set-schema.ts")
);

// ---------------------------------------------------------------------------
// 1. Lifecycle State Machine Tests
// ---------------------------------------------------------------------------

test("lifecycle: enforces approval gating and blocks unapproved apply transitions", () => {
  assert.equal(lifecycle.isValidTransition("draft", "awaiting_approval"), true);
  assert.equal(lifecycle.isValidTransition("ready", "awaiting_approval"), true);
  assert.equal(lifecycle.isValidTransition("awaiting_approval", "approved"), true);
  assert.equal(lifecycle.isValidTransition("approved", "applying"), true);
  assert.equal(lifecycle.isValidTransition("applying", "applied"), true);
  assert.equal(lifecycle.isValidTransition("applying", "partially_applied"), true);

  // Illegal unapproved jumps
  assert.equal(lifecycle.isValidTransition("draft", "applying"), false);
  assert.equal(lifecycle.isValidTransition("ready", "applied"), false);
  assert.equal(lifecycle.isValidTransition("awaiting_approval", "applying"), false);
  assert.equal(lifecycle.isValidTransition("rejected", "approved"), false);
  assert.equal(lifecycle.isValidTransition("cancelled", "approved"), false);
  assert.equal(lifecycle.isValidTransition("rolled_back", "applying"), false);

  assert.throws(
    () => lifecycle.assertValidTransition("draft", "applied"),
    (err) => err.code === "INVALID_TRANSITION" && err.status === 409
  );
});

test("lifecycle: computes item counts and aggregate status honestly", () => {
  const counts = lifecycle.summarizeItemCounts([
    { operation: "create", status: "applied" },
    { operation: "modify", status: "conflict" },
    { operation: "delete", status: "skipped" },
    { operation: "rename", status: "ready" },
  ]);
  assert.equal(counts.total, 4);
  assert.equal(counts.create, 1);
  assert.equal(counts.modify, 1);
  assert.equal(counts.delete, 1);
  assert.equal(counts.rename, 1);
  assert.equal(counts.applied, 1);
  assert.equal(counts.conflict, 1);
  assert.equal(counts.skipped, 1);
  assert.equal(counts.ready, 1);

  assert.equal(
    lifecycle.computeAggregateStatusAfterApply([
      { status: "applied" },
      { status: "applied" },
    ]),
    "applied"
  );
  assert.equal(
    lifecycle.computeAggregateStatusAfterApply([
      { status: "applied" },
      { status: "conflict" },
      { status: "skipped" },
    ]),
    "partially_applied"
  );
  assert.equal(
    lifecycle.computeAggregateStatusAfterApply([
      { status: "conflict" },
      { status: "skipped" },
    ]),
    "conflict"
  );
  assert.equal(
    lifecycle.computeAggregateStatusAfterApply([
      { status: "failed" },
      { status: "skipped" },
    ]),
    "failed"
  );
});

// ---------------------------------------------------------------------------
// 2. Conflict Detection Engine Tests
// ---------------------------------------------------------------------------

test("conflicts: detects duplicate ops, destination collisions, concurrent mods, stale hashes, and missing sources", () => {
  const result = conflicts.detectChangeSetConflicts({
    items: [
      {
        itemKey: "a",
        operation: "modify",
        path: "src/index.ts",
        newPath: null,
        dependsOn: [],
        originalExists: true,
        originalHash: sha256("v1"),
        expectedHash: null,
      },
      {
        itemKey: "b",
        operation: "create",
        path: "src/new.ts",
        newPath: null,
        dependsOn: [],
        originalExists: false,
        originalHash: null,
        expectedHash: null,
      },
      {
        itemKey: "c",
        operation: "rename",
        path: "src/old.ts",
        newPath: "src/new.ts",
        dependsOn: [],
        originalExists: true,
        originalHash: sha256("old"),
        expectedHash: sha256("expected-different"),
      },
      {
        itemKey: "d",
        operation: "delete",
        path: "src/gone.ts",
        newPath: null,
        dependsOn: [],
        originalExists: true,
        originalHash: sha256("gone"),
        expectedHash: null,
      },
      {
        itemKey: "e",
        operation: "modify",
        path: "src/index.ts",
        newPath: null,
        dependsOn: [],
        originalExists: true,
        originalHash: sha256("v1"),
        expectedHash: null,
      },
    ],
    liveFiles: {
      "src/index.ts": { exists: true, hash: sha256("v2-concurrent") },
      "src/old.ts": { exists: true, hash: sha256("old") },
      "src/gone.ts": { exists: false, hash: null },
      "src/new.ts": { exists: false, hash: null },
    },
  });

  const types = new Set(result.conflicts.map((c) => c.type));
  assert.ok(types.has("duplicate_operation"), "should detect duplicate operation");
  assert.ok(types.has("destination_collision"), "should detect destination collision");
  assert.ok(types.has("concurrent_modification"), "should detect concurrent modification");
  assert.ok(types.has("stale_version"), "should detect stale version hash");
  assert.ok(types.has("missing_source"), "should detect missing source");
  assert.ok(result.blockingCount >= 5);
});

test("conflicts: detects missing dependencies, self-dependencies, and cycles; resolves valid topo order", () => {
  const valid = conflicts.resolveChangeSetOrder([
    { itemKey: "c", dependsOn: ["b"] },
    { itemKey: "b", dependsOn: ["a"] },
    { itemKey: "a", dependsOn: [] },
  ]);
  assert.deepEqual(valid.orderedItemKeys, ["a", "b", "c"]);
  assert.equal(valid.cycleKeys.length, 0);
  assert.equal(valid.missingDependencies.length, 0);

  const cyclic = conflicts.detectChangeSetConflicts({
    items: [
      {
        itemKey: "x",
        operation: "create",
        path: "src/x.ts",
        newPath: null,
        dependsOn: ["y"],
        originalExists: false,
        originalHash: null,
        expectedHash: null,
      },
      {
        itemKey: "y",
        operation: "create",
        path: "src/y.ts",
        newPath: null,
        dependsOn: ["x", "ghost"],
        originalExists: false,
        originalHash: null,
        expectedHash: null,
      },
    ],
  });
  assert.equal(cyclic.hasCycle, true);
  assert.ok(cyclic.conflicts.some((c) => c.type === "dependency_conflict"));
  assert.ok(cyclic.conflicts.some((c) => c.relatedItemKey === "ghost"));
});

test("conflicts: blocks sensitive paths and traversal; emits importer warning from impact graph", () => {
  const res = conflicts.detectChangeSetConflicts({
    items: [
      {
        itemKey: "sec",
        operation: "modify",
        path: ".env",
        newPath: null,
        dependsOn: [],
        originalExists: true,
        originalHash: null,
        expectedHash: null,
      },
      {
        itemKey: "trav",
        operation: "create",
        path: "../escape.ts",
        newPath: null,
        dependsOn: [],
        originalExists: false,
        originalHash: null,
        expectedHash: null,
      },
      {
        itemKey: "del",
        operation: "delete",
        path: "src/utils.ts",
        newPath: null,
        dependsOn: [],
        originalExists: true,
        originalHash: sha256("u"),
        expectedHash: null,
      },
    ],
    liveFiles: {
      "src/utils.ts": { exists: true, hash: sha256("u") },
    },
    importersByPath: {
      "src/utils.ts": ["src/app.ts", "src/service.ts"],
    },
  });

  assert.ok(res.conflicts.some((c) => c.type === "security_blocked"));
  assert.ok(res.conflicts.some((c) => c.type === "path_conflict"));
  assert.ok(
    res.conflicts.some(
      (c) =>
        c.type === "dependency_conflict" &&
        c.severity === "warning" &&
        c.path === "src/utils.ts"
    )
  );
});

// ---------------------------------------------------------------------------
// 3. Zod Schema Validation Tests
// ---------------------------------------------------------------------------

test("schemas: require explicit confirmations for approve, apply, and rollback", () => {
  assert.equal(schemas.approveChangeSetSchema.safeParse({ confirmApproval: false }).success, false);
  assert.equal(schemas.approveChangeSetSchema.safeParse({ confirmApproval: true }).success, true);

  assert.equal(schemas.applyChangeSetSchema.safeParse({ confirmApply: false }).success, false);
  assert.equal(schemas.applyChangeSetSchema.safeParse({ confirmApply: true }).success, true);

  assert.equal(schemas.rollbackChangeSetSchema.safeParse({ confirmRollback: false }).success, false);
  assert.equal(schemas.rollbackChangeSetSchema.safeParse({ confirmRollback: true }).success, true);

  assert.equal(
    schemas.createChangeSetSchema.safeParse({ title: "Empty", items: [] }).success,
    false
  );
});

// ---------------------------------------------------------------------------
// 4. Service Integration Tests (Mocked DB + Adapters)
// ---------------------------------------------------------------------------

function createServiceHarness(projectOverrides = {}) {
  const userId = "11111111-1111-4111-8111-111111111111";
  const projectId = "22222222-2222-4222-8222-222222222222";
  const planId = "33333333-3333-4333-8333-333333333333";

  const project = {
    id: projectId,
    userId,
    source: "CREATED",
    name: "Test Project",
    template: null,
    fileTree: [],
    ...projectOverrides,
  };

  const files = new Map([
    ["src/a.ts", "export const a = 1;"],
    ["src/b.ts", "export const b = 2;"],
  ]);

  const changeSets = new Map();
  const fileOps = [];
  const rollbackCalls = [];
  let seq = 1;

  const makeAdapter = () => ({
    source: project.source.toLowerCase(),
    readFile: async (p) => {
      if (!files.has(p)) {
        return { success: false, error: { code: "FILE_NOT_FOUND", message: "Not found" } };
      }
      const content = files.get(p);
      return {
        success: true,
        data: {
          path: p,
          content,
          size: Buffer.byteLength(content, "utf8"),
          fingerprint: sha256(content),
        },
      };
    },
    createFile: async (p, content) => {
      if (files.has(p)) {
        return { success: false, error: { code: "FILE_ALREADY_EXISTS", message: "Exists" } };
      }
      files.set(p, content);
      return { success: true, path: p, currentVersion: sha256(content) };
    },
    editFile: async (p, content, opts) => {
      if (!files.has(p)) {
        return { success: false, error: { code: "FILE_NOT_FOUND", message: "Missing" } };
      }
      const currentFp = sha256(files.get(p));
      if (opts?.expectedFingerprint && currentFp !== opts.expectedFingerprint) {
        return { success: false, error: { code: "VERSION_CONFLICT", message: "Stale" } };
      }
      files.set(p, content);
      return { success: true, path: p, previousVersion: currentFp, currentVersion: sha256(content) };
    },
    deleteFile: async (p) => {
      if (!files.has(p)) {
        return { success: false, error: { code: "FILE_NOT_FOUND", message: "Missing" } };
      }
      const prev = files.get(p);
      files.delete(p);
      return { success: true, path: p, previousVersion: sha256(prev), currentVersion: null };
    },
    renameFile: async (oldP, newP) => {
      if (!files.has(oldP)) {
        return { success: false, error: { code: "FILE_NOT_FOUND", message: "Missing" } };
      }
      if (files.has(newP)) {
        return { success: false, error: { code: "FILE_ALREADY_EXISTS", message: "Exists" } };
      }
      const prev = files.get(oldP);
      files.delete(oldP);
      files.set(newP, prev);
      return { success: true, path: oldP, newPath: newP, previousVersion: sha256(prev), currentVersion: sha256(prev) };
    },
  });

  const hydrate = (row) => ({
    ...row,
    items: row.items ?? [],
    revisions: row.revisions ?? [],
    plan: row.planId ? { title: "Stage 10.2 Plan", version: 1 } : null,
  });

  const mockPrisma = {
    $transaction: async (fn) => fn(mockPrisma),
    agentTaskPlan: {
      findFirst: async ({ where }) => {
        if (where.id === planId && where.userId === userId && where.projectId === projectId) {
          return {
            id: planId,
            title: "Stage 10.2 Plan",
            version: 1,
            conversationId: null,
            tasks: [
              {
                taskKey: "T1",
                title: "Update a.ts",
                fileReferences: [
                  { path: "src/a.ts", status: "verified_existing", reason: "Modify module" },
                  { path: "src/new.ts", status: "newly_proposed", reason: "Add helper" },
                ],
              },
            ],
          };
        }
        return null;
      },
    },
    changeSet: {
      findFirst: async ({ where }) => {
        for (const row of changeSets.values()) {
          if (where.id && row.id !== where.id) continue;
          if (where.idempotencyKey && row.idempotencyKey !== where.idempotencyKey) continue;
          if (where.userId && row.userId !== where.userId) continue;
          if (where.projectId && row.projectId !== where.projectId) continue;
          return hydrate(row);
        }
        return null;
      },
      findMany: async ({ where }) => {
        const list = [];
        for (const row of changeSets.values()) {
          if (where.userId && row.userId !== where.userId) continue;
          if (where.projectId && row.projectId !== where.projectId) continue;
          list.push(hydrate(row));
        }
        return list;
      },
      create: async ({ data }) => {
        const id = `cs-${seq++}`;
        const now = new Date();
        const items = (data.items?.create ?? []).map((it, idx) => ({
          id: `${id}-item-${idx + 1}`,
          changeSetId: id,
          ...it,
          appliedHash: null,
          fileOperationId: null,
          errorCode: null,
          errorMessage: null,
          appliedAt: null,
          rolledBackAt: null,
          createdAt: now,
          updatedAt: now,
        }));
        const revisions = data.revisions?.create
          ? [{ id: `${id}-rev-1`, changeSetId: id, ...data.revisions.create, metadata: data.revisions.create.metadata ?? null, createdAt: now }]
          : [];
        const row = {
          id,
          ...data,
          items,
          revisions,
          approvedAt: null,
          approvedByUserId: null,
          rejectedAt: null,
          rejectionReason: null,
          cancelledAt: null,
          cancellationReason: null,
          appliedAt: null,
          rolledBackAt: null,
          createdAt: now,
          updatedAt: now,
        };
        changeSets.set(id, row);
        return hydrate(row);
      },
      update: async ({ where, data }) => {
        const row = changeSets.get(where.id);
        const now = new Date();
        for (const [k, v] of Object.entries(data)) {
          if (k === "revisions" && v?.create) {
            row.revisions.push({
              id: `${row.id}-rev-${row.revisions.length + 1}`,
              changeSetId: row.id,
              ...v.create,
              metadata: v.create.metadata ?? null,
              createdAt: now,
            });
          } else {
            row[k] = v;
          }
        }
        row.updatedAt = now;
        return hydrate(row);
      },
    },
    changeSetItem: {
      update: async ({ where, data }) => {
        for (const row of changeSets.values()) {
          const item = row.items.find((i) => i.id === where.id);
          if (item) {
            Object.assign(item, data, { updatedAt: new Date() });
            return item;
          }
        }
        return null;
      },
      deleteMany: async () => ({ count: 0 }),
    },
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: mockPrisma },
    "@/lib/projects/adapters/adapter-helpers": {
      loadOwnedProject: async (pid, uid) => {
        if (pid !== projectId || uid !== userId) {
          const err = new Error("Forbidden");
          err.status = 403;
          throw err;
        }
        return project;
      },
    },
    "@/lib/agent/tools/adapters/file-operation-registry": {
      getServerFileOperationAdapter: () => makeAdapter(),
    },
    "@/lib/agent/tools/history/change-history": {
      recordFileOperation: async (input) => {
        const rec = { id: `op-${fileOps.length + 1}`, ...input };
        fileOps.push(rec);
        return rec;
      },
    },
    "@/lib/agent/tools/history/rollback-service": {
      rollbackFileOperation: async (input) => {
        rollbackCalls.push(input);
        return { success: true };
      },
    },
    "@/lib/codebase/scan-service": {
      getLatestProjectIntelligence: async () => null,
    },
  });

  const service = loader.loadFile(
    path.join(SRC_DIR, "lib/agent/changes/change-set-service.ts")
  );

  return { userId, projectId, planId, files, fileOps, rollbackCalls, service };
}

test("service: idempotent preparation, approval gate, apply, partial failure tracking, and rollback on CREATED", async () => {
  const h = createServiceHarness({ source: "CREATED" });

  // 1. Idempotent creation
  const first = await h.service.createChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    title: "Batch edit",
    idempotencyKey: "idem-1",
    items: [
      { itemKey: "m1", operation: "modify", path: "src/a.ts", proposedContent: "export const a = 2;" },
      { itemKey: "c1", operation: "create", path: "src/c.ts", proposedContent: "export const c = 3;", dependsOn: ["m1"] },
    ],
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.changeSet.status, "ready");
  assert.equal(first.changeSet.items[0].originalContent, "export const a = 1;");
  assert.equal(first.changeSet.items[0].originalHash, sha256("export const a = 1;"));

  const dup = await h.service.createChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    title: "Batch edit duplicate",
    idempotencyKey: "idem-1",
    items: [{ itemKey: "m1", operation: "modify", path: "src/a.ts", proposedContent: "ignored" }],
  });
  assert.equal(dup.deduplicated, true);
  assert.equal(dup.changeSet.id, first.changeSet.id);

  // 2. Unapproved apply MUST fail
  await assert.rejects(
    () =>
      h.service.applyChangeSet({
        userId: h.userId,
        projectId: h.projectId,
        changeSetId: first.changeSet.id,
        confirmApply: true,
      }),
    (err) => err.code === "APPROVAL_REQUIRED" && err.status === 403
  );

  // 3. Submit -> Approve -> Apply
  await h.service.submitChangeSetForApproval({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: first.changeSet.id,
  });
  await h.service.approveChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: first.changeSet.id,
    confirmApproval: true,
  });

  const applied = await h.service.applyChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: first.changeSet.id,
    confirmApply: true,
  });
  assert.equal(applied.status, "applied");
  assert.equal(h.files.get("src/a.ts"), "export const a = 2;");
  assert.equal(h.files.get("src/c.ts"), "export const c = 3;");
  assert.equal(h.fileOps.length, 2);

  // 4. Rollback in reverse order
  const rolledBack = await h.service.rollbackChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: first.changeSet.id,
    confirmRollback: true,
  });
  assert.equal(rolledBack.status, "rolled_back");
  assert.equal(h.rollbackCalls.length, 2);
  assert.equal(h.rollbackCalls[0].operationId, "op-2");
  assert.equal(h.rollbackCalls[1].operationId, "op-1");
});

test("service: detects concurrent modification mid-apply and tracks partially_applied safely", async () => {
  const h = createServiceHarness({ source: "CREATED" });

  const { changeSet } = await h.service.createChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    title: "Partial apply test",
    items: [
      { itemKey: "i1", operation: "create", path: "src/step1.ts", proposedContent: "1" },
      { itemKey: "i2", operation: "modify", path: "src/b.ts", proposedContent: "new b", dependsOn: ["i1"] },
      { itemKey: "i3", operation: "create", path: "src/step3.ts", proposedContent: "3", dependsOn: ["i2"] },
    ],
  });

  await h.service.submitChangeSetForApproval({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: changeSet.id,
  });
  await h.service.approveChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: changeSet.id,
    confirmApproval: true,
  });

  // Simulate user concurrently editing src/b.ts before apply
  h.files.set("src/b.ts", "user concurrent edit!");

  const result = await h.service.applyChangeSet({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: changeSet.id,
    confirmApply: true,
    stopOnError: true,
  });

  assert.equal(result.status, "partially_applied");
  const byKey = new Map(result.items.map((i) => [i.itemKey, i.status]));
  assert.equal(byKey.get("i1"), "applied");
  assert.equal(byKey.get("i2"), "conflict");
  assert.equal(byKey.get("i3"), "skipped");
  // User's concurrent edit must NOT be overwritten
  assert.equal(h.files.get("src/b.ts"), "user concurrent edit!");
});

test("service: enforces strict GitHub read-only and Local browser-only boundaries", async () => {
  // GitHub
  const gh = createServiceHarness({ source: "GITHUB" });
  const ghCs = await gh.service.createChangeSet({
    userId: gh.userId,
    projectId: gh.projectId,
    title: "GitHub draft",
    items: [{ itemKey: "m1", operation: "modify", path: "src/a.ts", proposedContent: "nope" }],
  });
  // Never persist remote content
  assert.equal(ghCs.changeSet.items[0].originalContent, null);
  assert.equal(ghCs.changeSet.items[0].proposedContent, null);
  await gh.service.submitChangeSetForApproval({
    userId: gh.userId,
    projectId: gh.projectId,
    changeSetId: ghCs.changeSet.id,
  });
  await gh.service.approveChangeSet({
    userId: gh.userId,
    projectId: gh.projectId,
    changeSetId: ghCs.changeSet.id,
    confirmApproval: true,
  });
  await assert.rejects(
    () =>
      gh.service.applyChangeSet({
        userId: gh.userId,
        projectId: gh.projectId,
        changeSetId: ghCs.changeSet.id,
        confirmApply: true,
      }),
    (err) => err.code === "WRITE_NOT_SUPPORTED" && err.status === 403
  );

  // Local
  const loc = createServiceHarness({ source: "LOCAL" });
  const locCs = await loc.service.createChangeSet({
    userId: loc.userId,
    projectId: loc.projectId,
    title: "Local draft",
    items: [{ itemKey: "m1", operation: "modify", path: "src/a.ts", proposedContent: "local only" }],
  });
  // Never persist local file contents in DB
  assert.equal(locCs.changeSet.items[0].originalContent, null);
  assert.equal(locCs.changeSet.items[0].proposedContent, null);
  await loc.service.submitChangeSetForApproval({
    userId: loc.userId,
    projectId: loc.projectId,
    changeSetId: locCs.changeSet.id,
  });
  await loc.service.approveChangeSet({
    userId: loc.userId,
    projectId: loc.projectId,
    changeSetId: locCs.changeSet.id,
    confirmApproval: true,
  });
  await assert.rejects(
    () =>
      loc.service.applyChangeSet({
        userId: loc.userId,
        projectId: loc.projectId,
        changeSetId: locCs.changeSet.id,
        confirmApply: true,
      }),
    (err) => err.code === "WRITE_NOT_SUPPORTED" && err.status === 403
  );

  // Record metadata-only browser outcome
  const recorded = await loc.service.recordLocalChangeSetResult({
    userId: loc.userId,
    projectId: loc.projectId,
    changeSetId: locCs.changeSet.id,
    results: [{ itemKey: "m1", status: "applied", appliedHash: sha256("local only") }],
  });
  assert.equal(recorded.status, "applied");
});

test("service: prepares Change Set from Stage 10.2 engineering plan", async () => {
  const h = createServiceHarness({ source: "CREATED" });
  const { changeSet } = await h.service.prepareChangeSetFromPlan({
    userId: h.userId,
    projectId: h.projectId,
    planId: h.planId,
  });
  assert.equal(changeSet.planId, h.planId);
  assert.equal(changeSet.items.length, 2);
  assert.equal(changeSet.items[0].operation, "modify");
  assert.equal(changeSet.items[1].operation, "create");
});

test("static: API routes and UI tab are wired without Stage 10.4 diff editor", () => {
  const routeFiles = [
    "src/app/api/projects/[projectId]/change-sets/route.ts",
    "src/app/api/projects/[projectId]/change-sets/from-plan/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/validate/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/submit/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/approve/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/reject/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/cancel/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/apply/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/rollback/route.ts",
    "src/app/api/projects/[projectId]/change-sets/[changeSetId]/local-result/route.ts",
  ];
  for (const rel of routeFiles) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), true, `Missing route: ${rel}`);
  }

  const shellSrc = fs.readFileSync(
    path.join(SRC_DIR, "components/workspace/project-workspace-shell.tsx"),
    "utf8"
  );
  assert.ok(shellSrc.includes("ChangeSetsPanel"));
  assert.ok(shellSrc.includes("__changes__"));
});
