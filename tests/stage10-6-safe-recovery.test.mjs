import assert from "node:assert/strict";
import fs from "node:fs";
import Module from "node:module";
import os from "node:os";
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
  return { loadFile };
}

const loader = createTsLoader({ "server-only": {} });
const security = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/tools/security/file-security.ts")
);
const lifecycle = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/recovery/recovery-lifecycle.ts")
);
const conflicts = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/recovery/recovery-conflicts.ts")
);
const planner = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/recovery/recovery-planner.ts")
);
const executor = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/recovery/recovery-executor.ts")
);
const schema = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/recovery/recovery-schema.ts")
);

function withTempWorkspace(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "patch-stage10-6-"));
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });
}

// ---------------------------------------------------------------------------
// 1. Recovery Planning & Ordering
// ---------------------------------------------------------------------------

test("reverse dependency ordering undoes dependents before dependencies", () => {
  const res = conflicts.resolveRecoveryOrder([
    { itemKey: "base", dependsOn: [], executionOrder: 0 },
    { itemKey: "mid", dependsOn: ["base"], executionOrder: 1 },
    { itemKey: "leaf", dependsOn: ["mid"], executionOrder: 2 },
  ]);
  assert.deepEqual(res.orderedItemKeys, ["leaf", "mid", "base"]);
  assert.equal(res.cycleKeys.length, 0);
  assert.equal(res.missingDependencies.length, 0);
});

test("detects circular and missing recovery dependencies", () => {
  const cycle = conflicts.resolveRecoveryOrder([
    { itemKey: "a", dependsOn: ["b"] },
    { itemKey: "b", dependsOn: ["a"] },
  ]);
  assert.equal(cycle.cycleKeys.length, 2);

  const missing = conflicts.resolveRecoveryOrder([
    { itemKey: "a", dependsOn: ["ghost"] },
    { itemKey: "b", dependsOn: ["b"] },
  ]);
  assert.equal(missing.missingDependencies.length, 2);
});

test("builds valid non-mutating recovery plan for multi-file Change Set", async () => {
  const oldFp = await security.computeContentFingerprint("old content");
  const newFp = await security.computeContentFingerprint("new content");
  const createdFp = await security.computeContentFingerprint("created content");

  const { plan, plannedItems } = await planner.buildRecoveryPlan({
    recoveryId: "rec-1",
    projectId: "proj-1",
    source: "CREATED",
    targetType: "change_set",
    targetId: "cs-1",
    reason: "failed_verification",
    hasBaselineVerification: true,
    items: [
      {
        itemKey: "i_create",
        operation: "create",
        path: "src/new.ts",
        originalExists: false,
        originalFingerprint: null,
        expectedCurrentFingerprint: createdFp,
        snapshotAvailable: true,
        executionOrder: 0,
      },
      {
        itemKey: "i_update",
        operation: "update",
        path: "src/app.ts",
        dependsOn: ["i_create"],
        originalExists: true,
        originalFingerprint: oldFp,
        expectedCurrentFingerprint: newFp,
        snapshotAvailable: true,
        snapshotContent: "old content",
        executionOrder: 1,
      },
    ],
    liveStates: {
      "src/new.ts": { exists: true, kind: "file", fingerprint: createdFp, parentExists: true },
      "src/app.ts": { exists: true, kind: "file", fingerprint: newFp, parentExists: true },
    },
  });

  assert.equal(plan.isGlobalAtomic, false);
  assert.equal(plan.adapterSupported, true);
  assert.equal(plan.totalFiles, 2);
  assert.equal(plan.recoverableFiles, 2);
  assert.equal(plan.conflictedFiles, 0);
  assert.deepEqual(plan.dependencyOrder, ["i_update", "i_create"]);
  assert.equal(plannedItems[0].initialStatus, "planned");
  assert.ok(plan.expectedVerification.some((v) => v.kind === "baseline_compare"));
});

// ---------------------------------------------------------------------------
// 2. Conflict Detection & Security Boundaries
// ---------------------------------------------------------------------------

test("detects modified-after-apply content conflict and blocks overwrite", async () => {
  const oldFp = await security.computeContentFingerprint("v1");
  const expectedAfterFp = await security.computeContentFingerprint("v2-agent");
  const userEditedFp = await security.computeContentFingerprint("v3-user-edit");

  const res = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "edit_1",
      operation: "update",
      path: "src/index.ts",
      originalExists: true,
      originalFingerprint: oldFp,
      expectedCurrentFingerprint: expectedAfterFp,
      snapshotAvailable: true,
      snapshotContent: "v1",
    },
    livePrimary: { exists: true, kind: "file", fingerprint: userEditedFp, parentExists: true },
  });

  assert.ok(res.conflicts.some((c) => c.code === "RECOVERY_CONTENT_CHANGED"));
});

test("detects corrupted snapshot via SHA-256 mismatch", async () => {
  const oldFp = await security.computeContentFingerprint("authentic-old");
  const newFp = await security.computeContentFingerprint("after");

  const res = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "edit_corrupt",
      operation: "update",
      path: "src/index.ts",
      originalExists: true,
      originalFingerprint: oldFp,
      expectedCurrentFingerprint: newFp,
      snapshotAvailable: true,
      snapshotContent: "tampered-content",
    },
    livePrimary: { exists: true, kind: "file", fingerprint: newFp, parentExists: true },
  });

  assert.ok(res.conflicts.some((c) => c.code === "RECOVERY_SNAPSHOT_CORRUPTED"));
});

test("detects missing/truncated snapshot, target exists, origin occupied, non-empty dir", async () => {
  const fp = await security.computeContentFingerprint("data");

  // Missing snapshot on update
  const missingSnap = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "u1",
      operation: "update",
      path: "a.ts",
      originalExists: true,
      originalFingerprint: fp,
      expectedCurrentFingerprint: fp,
      snapshotAvailable: false,
    },
    livePrimary: { exists: true, kind: "file", fingerprint: fp },
  });
  assert.ok(missingSnap.conflicts.some((c) => c.code === "RECOVERY_SNAPSHOT_MISSING"));

  // Target exists on delete restore
  const targetExists = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "d1",
      operation: "delete",
      path: "b.ts",
      originalExists: true,
      originalFingerprint: fp,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
      snapshotContent: "data",
    },
    livePrimary: { exists: true, kind: "file", fingerprint: fp },
  });
  assert.ok(targetExists.conflicts.some((c) => c.code === "RECOVERY_TARGET_EXISTS"));

  // Origin occupied on rename undo
  const originOccupied = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "r1",
      operation: "rename",
      path: "old.ts",
      newPath: "new.ts",
      originalExists: true,
      originalFingerprint: fp,
      expectedCurrentFingerprint: fp,
      snapshotAvailable: true,
    },
    livePrimary: { exists: true, kind: "file", fingerprint: fp },
    liveSecondary: { exists: true, kind: "file", fingerprint: fp },
  });
  assert.ok(originOccupied.conflicts.some((c) => c.code === "RECOVERY_ORIGIN_OCCUPIED"));

  // Non-empty directory
  const dirNotEmpty = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "dir1",
      operation: "create_directory",
      path: "src/temp",
      originalExists: false,
      originalFingerprint: null,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
    },
    livePrimary: { exists: true, kind: "dir", fingerprint: null, isEmptyDir: false },
  });
  assert.ok(dirNotEmpty.conflicts.some((c) => c.code === "RECOVERY_DIRECTORY_NOT_EMPTY"));
});

test("blocks sensitive paths, traversal, GitHub remote, and bridged-less Local", async () => {
  const envBlocked = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "s1",
      operation: "update",
      path: ".env",
      originalExists: true,
      originalFingerprint: null,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
    },
    livePrimary: { exists: true, kind: "file", fingerprint: null },
  });
  assert.ok(envBlocked.conflicts.some((c) => c.code === "RECOVERY_PATH_BLOCKED"));

  const traversalBlocked = await conflicts.detectRecoveryItemConflicts({
    source: "CREATED",
    item: {
      itemKey: "s2",
      operation: "create",
      path: "../outside.txt",
      originalExists: false,
      originalFingerprint: null,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
    },
    livePrimary: { exists: false, fingerprint: null },
  });
  assert.ok(traversalBlocked.conflicts.some((c) => c.code === "RECOVERY_PATH_BLOCKED"));

  const ghBlocked = await conflicts.detectRecoveryItemConflicts({
    source: "GITHUB",
    item: {
      itemKey: "gh1",
      operation: "update",
      path: "src/a.ts",
      originalExists: true,
      originalFingerprint: null,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
    },
    livePrimary: { exists: true, kind: "file", fingerprint: null },
  });
  assert.ok(ghBlocked.conflicts.some((c) => c.code === "RECOVERY_UNSUPPORTED_ADAPTER"));

  const localBlocked = await conflicts.detectRecoveryItemConflicts({
    source: "LOCAL",
    bridgeAvailable: false,
    item: {
      itemKey: "loc1",
      operation: "update",
      path: "src/a.ts",
      originalExists: true,
      originalFingerprint: null,
      expectedCurrentFingerprint: null,
      snapshotAvailable: true,
    },
    livePrimary: { exists: true, kind: "file", fingerprint: null },
  });
  assert.ok(localBlocked.conflicts.some((c) => c.code === "RECOVERY_UNSUPPORTED_ADAPTER"));
});

test("redacts secrets from recovery error messages", () => {
  const input =
    "Failed auth Bearer eyJhbGciOiJIUzI1NiJ9.secret and sk-1234567890abcdef and password=supersecret";
  const redacted = conflicts.redactRecoverySecrets(input);
  assert.ok(!redacted.includes("eyJhbGciOiJIUzI1NiJ9"));
  assert.ok(!redacted.includes("sk-1234567890abcdef"));
  assert.ok(!redacted.includes("supersecret"));
  assert.ok(redacted.includes("[REDACTED]"));
});

// ---------------------------------------------------------------------------
// 3. Real Isolated Filesystem Execution Tests
// ---------------------------------------------------------------------------

test("real filesystem: full multi-file rollback restores create, update, delete, rename, empty dir", async () => {
  await withTempWorkspace(async (rootDir) => {
    fs.mkdirSync(path.join(rootDir, "src"), { recursive: true });
    fs.mkdirSync(path.join(rootDir, "empty-dir"), { recursive: true });
    fs.writeFileSync(path.join(rootDir, "src/created.ts"), "export const x = 1;\n", "utf8");
    fs.writeFileSync(path.join(rootDir, "src/updated.ts"), "after\n", "utf8");
    fs.writeFileSync(path.join(rootDir, "src/renamed-new.ts"), "renamed-body\n", "utf8");

    const createdFp = await security.computeContentFingerprint("export const x = 1;\n");
    const updatedOldFp = await security.computeContentFingerprint("before\n");
    const updatedNewFp = await security.computeContentFingerprint("after\n");
    const deletedOldFp = await security.computeContentFingerprint("deleted-original\n");
    const renamedFp = await security.computeContentFingerprint("renamed-body\n");

    const adapter = executor.createLocalFsRecoveryAdapter(rootDir, "CREATED");
    const result = await executor.executeRecoverySequence({
      adapter,
      items: [
        {
          itemKey: "k_create",
          operation: "create",
          path: "src/created.ts",
          newPath: null,
          recoveryOrder: 0,
          dependsOn: [],
          originalExists: false,
          originalFingerprint: null,
          expectedCurrentFp: createdFp,
          expectedRestoreFp: null,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: null,
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "k_update",
          operation: "update",
          path: "src/updated.ts",
          newPath: null,
          recoveryOrder: 1,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: updatedOldFp,
          expectedCurrentFp: updatedNewFp,
          expectedRestoreFp: updatedOldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "before\n",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "k_delete",
          operation: "delete",
          path: "src/deleted.ts",
          newPath: null,
          recoveryOrder: 2,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: deletedOldFp,
          expectedCurrentFp: null,
          expectedRestoreFp: deletedOldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "deleted-original\n",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "k_rename",
          operation: "rename",
          path: "src/renamed-old.ts",
          newPath: "src/renamed-new.ts",
          recoveryOrder: 3,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: renamedFp,
          expectedCurrentFp: renamedFp,
          expectedRestoreFp: renamedFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: null,
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "k_dir",
          operation: "create_directory",
          path: "empty-dir",
          newPath: null,
          recoveryOrder: 4,
          dependsOn: [],
          originalExists: false,
          originalFingerprint: null,
          expectedCurrentFp: null,
          expectedRestoreFp: null,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: null,
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
      ],
    });

    assert.equal(result.finalStatus, "recovered");
    assert.equal(result.recoveredCount, 5);
    assert.equal(fs.existsSync(path.join(rootDir, "src/created.ts")), false);
    assert.equal(fs.readFileSync(path.join(rootDir, "src/updated.ts"), "utf8"), "before\n");
    assert.equal(fs.readFileSync(path.join(rootDir, "src/deleted.ts"), "utf8"), "deleted-original\n");
    assert.equal(fs.existsSync(path.join(rootDir, "src/renamed-new.ts")), false);
    assert.equal(fs.readFileSync(path.join(rootDir, "src/renamed-old.ts"), "utf8"), "renamed-body\n");
    assert.equal(fs.existsSync(path.join(rootDir, "empty-dir")), false);
  });
});

test("real filesystem: NEVER overwrites newer user edits and reports partially_recovered", async () => {
  await withTempWorkspace(async (rootDir) => {
    fs.writeFileSync(path.join(rootDir, "safe.ts"), "agent-v2", "utf8");
    fs.writeFileSync(path.join(rootDir, "edited-by-user.ts"), "USER-NEW-WORK", "utf8");

    const oldFp = await security.computeContentFingerprint("v1");
    const agentV2Fp = await security.computeContentFingerprint("agent-v2");

    const adapter = executor.createLocalFsRecoveryAdapter(rootDir, "CREATED");
    const result = await executor.executeRecoverySequence({
      adapter,
      skipConflicted: true,
      items: [
        {
          itemKey: "safe",
          operation: "update",
          path: "safe.ts",
          newPath: null,
          recoveryOrder: 0,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: oldFp,
          expectedCurrentFp: agentV2Fp,
          expectedRestoreFp: oldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "v1",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "user_edited",
          operation: "update",
          path: "edited-by-user.ts",
          newPath: null,
          recoveryOrder: 1,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: oldFp,
          expectedCurrentFp: agentV2Fp,
          expectedRestoreFp: oldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "v1",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
      ],
    });

    assert.equal(result.finalStatus, "partially_recovered");
    assert.equal(result.recoveredCount, 1);
    assert.equal(result.conflictCount, 1);
    // Safe file restored
    assert.equal(fs.readFileSync(path.join(rootDir, "safe.ts"), "utf8"), "v1");
    // Newer user changes strictly preserved!
    assert.equal(
      fs.readFileSync(path.join(rootDir, "edited-by-user.ts"), "utf8"),
      "USER-NEW-WORK"
    );
  });
});

test("real filesystem: dependency blocking prevents undoing prerequisite when dependent conflicts", async () => {
  await withTempWorkspace(async (rootDir) => {
    fs.writeFileSync(path.join(rootDir, "base.ts"), "base-v2", "utf8");
    fs.writeFileSync(path.join(rootDir, "dependent.ts"), "user-modified-dep", "utf8");

    const oldFp = await security.computeContentFingerprint("v1");
    const v2Fp = await security.computeContentFingerprint("base-v2");
    const depV2Fp = await security.computeContentFingerprint("dep-v2");

    const adapter = executor.createLocalFsRecoveryAdapter(rootDir, "CREATED");
    const result = await executor.executeRecoverySequence({
      adapter,
      items: [
        {
          itemKey: "dep",
          operation: "update",
          path: "dependent.ts",
          newPath: null,
          recoveryOrder: 0,
          dependsOn: ["base"],
          originalExists: true,
          originalFingerprint: oldFp,
          expectedCurrentFp: depV2Fp,
          expectedRestoreFp: oldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "v1",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "base",
          operation: "update",
          path: "base.ts",
          newPath: null,
          recoveryOrder: 1,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: oldFp,
          expectedCurrentFp: v2Fp,
          expectedRestoreFp: oldFp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "v1",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
      ],
    });

    assert.equal(result.finalStatus, "conflict");
    assert.equal(result.recoveredCount, 0);
    assert.equal(result.conflictCount, 2);
    assert.equal(fs.readFileSync(path.join(rootDir, "base.ts"), "utf8"), "base-v2");
    assert.equal(
      result.results.find((r) => r.itemKey === "base").errorCode,
      "RECOVERY_DEPENDENCY_BLOCKED"
    );
  });
});

test("real filesystem: interruption reconciliation classifies completed, not_started, uncertain", async () => {
  await withTempWorkspace(async (rootDir) => {
    fs.writeFileSync(path.join(rootDir, "already-done.ts"), "v1", "utf8");
    fs.writeFileSync(path.join(rootDir, "not-started.ts"), "v2", "utf8");
    fs.writeFileSync(path.join(rootDir, "weird.ts"), "mystery-content", "utf8");

    const v1Fp = await security.computeContentFingerprint("v1");
    const v2Fp = await security.computeContentFingerprint("v2");
    const adapter = executor.createLocalFsRecoveryAdapter(rootDir, "CREATED");

    const baseItem = {
      operation: "update",
      newPath: null,
      recoveryOrder: 0,
      dependsOn: [],
      originalExists: true,
      originalFingerprint: v1Fp,
      expectedCurrentFp: v2Fp,
      expectedRestoreFp: v1Fp,
      snapshotAvailable: true,
      snapshotTruncated: false,
      snapshotContent: "v1",
      status: "running",
      conflicts: [],
      attemptCount: 1,
    };

    const done = await executor.reconcileInterruptedItem({
      adapter,
      item: { ...baseItem, itemKey: "a", path: "already-done.ts" },
    });
    assert.equal(done.classification, "completed");
    assert.equal(done.nextStatus, "recovered");

    const pending = await executor.reconcileInterruptedItem({
      adapter,
      item: { ...baseItem, itemKey: "b", path: "not-started.ts" },
    });
    assert.equal(pending.classification, "not_started");
    assert.equal(pending.nextStatus, "ready");

    const uncertain = await executor.reconcileInterruptedItem({
      adapter,
      item: { ...baseItem, itemKey: "c", path: "weird.ts" },
    });
    assert.equal(uncertain.classification, "uncertain");
    assert.equal(uncertain.nextStatus, "uncertain");
  });
});

test("real filesystem: cancellation stops remaining items and reports partially_recovered", async () => {
  await withTempWorkspace(async (rootDir) => {
    fs.writeFileSync(path.join(rootDir, "f1.ts"), "after", "utf8");
    fs.writeFileSync(path.join(rootDir, "f2.ts"), "after", "utf8");

    const v1Fp = await security.computeContentFingerprint("before");
    const v2Fp = await security.computeContentFingerprint("after");
    const adapter = executor.createLocalFsRecoveryAdapter(rootDir, "CREATED");

    let updates = 0;
    const result = await executor.executeRecoverySequence({
      adapter,
      isCancelled: () => updates >= 1,
      onItemUpdate: () => {
        updates += 1;
      },
      items: [
        {
          itemKey: "f1",
          operation: "update",
          path: "f1.ts",
          newPath: null,
          recoveryOrder: 0,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: v1Fp,
          expectedCurrentFp: v2Fp,
          expectedRestoreFp: v1Fp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "before",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
        {
          itemKey: "f2",
          operation: "update",
          path: "f2.ts",
          newPath: null,
          recoveryOrder: 1,
          dependsOn: [],
          originalExists: true,
          originalFingerprint: v1Fp,
          expectedCurrentFp: v2Fp,
          expectedRestoreFp: v1Fp,
          snapshotAvailable: true,
          snapshotTruncated: false,
          snapshotContent: "before",
          status: "ready",
          conflicts: [],
          attemptCount: 0,
        },
      ],
    });

    assert.equal(result.cancelled, true);
    assert.equal(result.finalStatus, "partially_recovered");
    assert.equal(fs.readFileSync(path.join(rootDir, "f1.ts"), "utf8"), "before");
    assert.equal(fs.readFileSync(path.join(rootDir, "f2.ts"), "utf8"), "after");
  });
});

// ---------------------------------------------------------------------------
// 4. Lifecycle, Risk Classification & Schema Validation
// ---------------------------------------------------------------------------

test("lifecycle transitions, risk classification, and schema validation", () => {
  assert.equal(lifecycle.isValidRecoveryTransition("awaiting_approval", "approved"), true);
  assert.equal(lifecycle.isValidRecoveryTransition("awaiting_approval", "running"), false);
  assert.equal(lifecycle.isValidRecoveryTransition("recovered", "running"), false);

  assert.equal(
    lifecycle.classifyOperationRisk({
      operation: "create",
      hasBlockingConflict: false,
      snapshotAvailable: true,
    }),
    "low"
  );
  assert.equal(
    lifecycle.classifyOperationRisk({
      operation: "update",
      hasBlockingConflict: false,
      snapshotAvailable: true,
    }),
    "medium"
  );
  assert.equal(
    lifecycle.classifyOperationRisk({
      operation: "rename",
      hasBlockingConflict: false,
      snapshotAvailable: true,
    }),
    "high"
  );
  assert.equal(
    lifecycle.classifyOperationRisk({
      operation: "update",
      hasBlockingConflict: true,
      snapshotAvailable: true,
    }),
    "blocked"
  );

  assert.equal(lifecycle.requiredApprovalForRisk("high"), "explicit_approval");
  assert.equal(lifecycle.requiredApprovalForRisk("blocked"), "blocked");

  assert.equal(
    lifecycle.computeAggregateRecoveryStatus([
      { status: "recovered" },
      { status: "conflict" },
    ]),
    "partially_recovered"
  );
  assert.equal(
    lifecycle.computeAggregateRecoveryStatus([{ status: "recovered" }]),
    "recovered"
  );

  const parsed = schema.createRecoveryPlanSchema.safeParse({
    targetType: "change_set",
    targetId: "00000000-0000-4000-8000-000000000001",
    reason: "failed_verification",
  });
  assert.equal(parsed.success, true);

  const badId = schema.createRecoveryPlanSchema.safeParse({
    targetType: "change_set",
    targetId: "not-a-uuid",
  });
  assert.equal(badId.success, false);
});
