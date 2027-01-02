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

const baseLoader = createTsLoader({ "server-only": {} });
const diffGen = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/tools/diff/diff-generator.ts")
);
const syntax = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/diff-syntax.ts")
);
const risk = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/review-risk.ts")
);
const schemas = baseLoader.loadFile(
  path.join(SRC_DIR, "lib/agent/changes/review-schema.ts")
);

// ---------------------------------------------------------------------------
// 1. Diff Engine Tests
// ---------------------------------------------------------------------------

test("diff-engine: handles create, modify, delete, rename, and empty files deterministically", () => {
  // CREATE
  const created = diffGen.generateFileDiff({
    path: "src/new.test.ts",
    operation: "create_file",
    proposedContent: "import assert from 'node:assert';\nassert.ok(true);",
  });
  assert.equal(created.hasChanges, true);
  assert.equal(created.stats.isNewFile, true);
  assert.equal(created.stats.addedLines, 2);
  assert.equal(created.stats.removedLines, 0);
  assert.ok(created.unifiedDiff.includes("--- /dev/null"));
  assert.ok(created.unifiedDiff.includes("+++ b/src/new.test.ts"));

  // MODIFY (determinism check)
  const modA = diffGen.generateFileDiff({
    path: "src/app.ts",
    operation: "edit_file",
    originalContent: "const a = 1;\nconst b = 2;\nconst c = 3;",
    proposedContent: "const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;",
  });
  const modB = diffGen.generateFileDiff({
    path: "src/app.ts",
    operation: "edit_file",
    originalContent: "const a = 1;\nconst b = 2;\nconst c = 3;",
    proposedContent: "const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;",
  });
  assert.equal(modA.unifiedDiff, modB.unifiedDiff);
  assert.equal(modA.stats.addedLines, 2);
  assert.equal(modA.stats.removedLines, 1);
  assert.equal(modA.stats.modifiedLines, 1);

  // Side-by-side row pairing
  const sbs = diffGen.buildSideBySideHunks(modA.hunks);
  assert.equal(sbs.length, 1);
  assert.ok(sbs[0].rows.some((r) => r.kind === "modify"));
  assert.ok(sbs[0].rows.some((r) => r.kind === "add"));

  // DELETE
  const deleted = diffGen.generateFileDiff({
    path: "src/old-fixture.ts",
    operation: "delete_file",
    originalContent: "export const tmp = true;\nexport const x = 1;",
  });
  assert.equal(deleted.stats.isDeletedFile, true);
  assert.equal(deleted.stats.removedLines, 2);
  assert.equal(deleted.stats.addedLines, 0);
  assert.ok(deleted.unifiedDiff.includes("+++ /dev/null"));

  // RENAME (identity preserved + content modification)
  const renamed = diffGen.generateFileDiff({
    path: "src/helper.ts",
    newPath: "src/utils/helper.ts",
    operation: "rename_file",
    originalContent: "export const v = 1;",
    proposedContent: "export const v = 2;",
  });
  assert.equal(renamed.stats.isRename, true);
  assert.equal(renamed.hasChanges, true);
  assert.ok(renamed.unifiedDiff.includes("rename from src/helper.ts"));
  assert.ok(renamed.unifiedDiff.includes("rename to src/utils/helper.ts"));
  assert.equal(renamed.stats.addedLines, 1);
  assert.equal(renamed.stats.removedLines, 1);

  // EMPTY
  const empty = diffGen.generateFileDiff({
    path: "src/empty.ts",
    operation: "edit_file",
    originalContent: "",
    proposedContent: "",
  });
  assert.equal(empty.hasChanges, false);
  assert.equal(empty.hunks.length, 0);
});

test("diff-engine: handles multiple hunks, Unicode, and Windows CRLF line endings", () => {
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}: café 日本語 🚀`);
  const original = lines.join("\r\n");
  const updatedLines = lines.slice();
  updatedLines[1] = "line 2: CHANGED café";
  updatedLines[25] = "line 26: CHANGED 🚀";
  const proposed = updatedLines.join("\n");

  const diff = diffGen.generateFileDiff({
    path: "src/i18n.ts",
    operation: "edit_file",
    originalContent: original,
    proposedContent: proposed,
    contextLines: 2,
  });

  assert.equal(diff.stats.hunkCount, 2);
  assert.equal(diff.stats.addedLines, 2);
  assert.equal(diff.stats.removedLines, 2);
});

test("diff-engine: protects binary files and truncates oversized files cleanly", () => {
  const binary = diffGen.generateFileDiff({
    path: "assets/logo.bin",
    operation: "edit_file",
    originalContent: "abc\u0000def\u0000ghi",
    proposedContent: "xyz\u0000123",
  });
  assert.equal(binary.isBinary, true);
  assert.equal(binary.hunks.length, 0);
  assert.equal(binary.originalContent, "");
  assert.equal(binary.proposedContent, "");
  assert.ok(binary.unifiedDiff.includes("Binary files"));

  const huge = Array.from({ length: 200 }, (_, i) => `const line${i} = ${i};`).join("\n");
  const truncated = diffGen.generateFileDiff({
    path: "src/huge.ts",
    operation: "edit_file",
    originalContent: huge,
    proposedContent: `${huge}\nconst extra = 999;`,
    maxDiffLines: 50,
  });
  assert.equal(truncated.truncated, true);
  assert.ok(truncated.truncationReason?.includes("50-line"));
});

// ---------------------------------------------------------------------------
// 2. Syntax Highlighter Tests
// ---------------------------------------------------------------------------

test("syntax: detects languages and tokenizes safely without emitting raw HTML", () => {
  assert.equal(syntax.detectLanguageFromPath("src/app.tsx"), "typescript");
  assert.equal(syntax.detectLanguageFromPath("prisma/schema.prisma"), "prisma");
  assert.equal(syntax.detectLanguageFromPath("scripts/run.py"), "python");
  assert.equal(syntax.detectLanguageFromPath("notes.unknownext"), "text");

  const tsTokens = syntax.tokenizeCodeLine(
    'export const msg = "<script>alert(1)</script>"; // note',
    "typescript"
  );
  assert.ok(tsTokens.some((t) => t.kind === "keyword" && t.value === "export"));
  assert.ok(tsTokens.some((t) => t.kind === "string" && t.value.includes("<script>")));
  assert.ok(tsTokens.some((t) => t.kind === "comment"));
  // Concatenated tokens must preserve exact source text
  assert.equal(
    tsTokens.map((t) => t.value).join(""),
    'export const msg = "<script>alert(1)</script>"; // note'
  );
});

// ---------------------------------------------------------------------------
// 3. Risk Intelligence Tests
// ---------------------------------------------------------------------------

test("risk: distinguishes confirmed evidence from inferred warnings and avoids auto-rejecting test files", () => {
  const testAuth = risk.assessFileRisk({
    path: "tests/auth.test.ts",
    newPath: null,
    operation: "modify",
    addedLines: 10,
    removedLines: 2,
    taskKey: "T1",
    planTitle: "Plan A",
    isSensitive: false,
    isBinary: false,
    impactSummary: null,
    conflicts: [],
  });
  // Test file with "auth" in name must NOT be flagged as high/critical auth area
  assert.equal(testAuth.level, "low");

  const schemaRisk = risk.assessFileRisk({
    path: "prisma/schema.prisma",
    newPath: null,
    operation: "modify",
    addedLines: 40,
    removedLines: 0,
    taskKey: "T2",
    planTitle: "Plan A",
    isSensitive: false,
    isBinary: false,
    impactSummary: {
      riskLevel: "high",
      riskExplanation: "Schema changed",
      targetFiles: ["prisma/schema.prisma"],
      directImporters: ["src/lib/prisma.ts"],
      transitiveDependentCount: 3,
      affectedApiRoutes: ["GET /api/projects"],
      affectedDatabaseSchemas: ["prisma/schema.prisma (prisma)"],
      affectedTests: [],
      potentialBreakingChanges: [],
      verificationStrategy: [],
      analyzedAt: new Date().toISOString(),
    },
    conflicts: [],
  });
  assert.equal(schemaRisk.level, "high");
  assert.ok(schemaRisk.findings.some((f) => f.source === "confirmed" && f.code === "AFFECTED_DEPENDENTS"));
  assert.ok(schemaRisk.findings.some((f) => f.source === "inferred" && f.code === "DATABASE_SCHEMA"));
  assert.ok(schemaRisk.findings.some((f) => f.source === "inferred" && f.code === "NO_TESTS_MAPPED"));
});

// ---------------------------------------------------------------------------
// 4. Schema Validation Tests
// ---------------------------------------------------------------------------

test("review-schemas: validates comments, resolution, item state, and decisions", () => {
  assert.equal(
    schemas.addReviewCommentSchema.safeParse({
      itemKey: "chg-1",
      diffSide: "proposed",
      lineNumber: 12,
      body: "Please handle null.",
    }).success,
    true
  );
  assert.equal(
    schemas.addReviewCommentSchema.safeParse({
      itemKey: "chg-1",
      diffSide: "file",
      body: "   ",
    }).success,
    false
  );
  assert.equal(
    schemas.resolveReviewCommentSchema.safeParse({ resolved: true }).success,
    true
  );
  assert.equal(
    schemas.submitReviewDecisionSchema.safeParse({
      decision: "approved",
      confirmApproval: true,
      expectedVersion: 2,
    }).success,
    true
  );
});

// ---------------------------------------------------------------------------
// 5. Full Review Service Integration Tests (End-to-End 4-file Change Set)
// ---------------------------------------------------------------------------

function createReviewHarness(overrides = {}) {
  const userId = "11111111-1111-4111-8111-111111111111";
  const otherUserId = "99999999-9999-4999-8999-999999999999";
  const projectId = "22222222-2222-4222-8222-222222222222";
  const changeSetId = "33333333-3333-4333-8333-333333333333";

  const now = new Date();
  const cs = {
    id: changeSetId,
    userId,
    projectId,
    planId: "44444444-4444-4444-8444-444444444444",
    source: overrides.source ?? "CREATED",
    title: "Stage 10.4 E2E Review Change Set",
    description: "Four-file verification set",
    status: overrides.status ?? "AWAITING_APPROVAL",
    version: overrides.version ?? 2,
    baseSnapshotHash: overrides.baseSnapshotHash ?? sha256("snapshot-v2"),
    impactSummary: overrides.impactSummary ?? {
      riskLevel: "medium",
      riskExplanation: "Affects 1 helper module",
      targetFiles: ["src/service.ts"],
      directImporters: ["src/app/page.tsx"],
      transitiveDependentCount: 1,
      affectedApiRoutes: ["GET /api/demo"],
      affectedDatabaseSchemas: [],
      affectedTests: ["tests/service.test.ts"],
      potentialBreakingChanges: [],
      verificationStrategy: ["Run unit tests"],
      analyzedAt: now.toISOString(),
    },
    conflicts: overrides.conflicts ?? [],
    plan: { title: "Demo Plan", version: 1 },
    items: overrides.items ?? [
      {
        id: "item-1",
        changeSetId,
        itemKey: "chg-1",
        operation: "MODIFY",
        status: "READY",
        path: "src/service.ts",
        newPath: null,
        summary: "Update greeting",
        taskKey: "T1",
        executionOrder: 0,
        originalExists: true,
        originalContent: "export function greet(name: string) {\n  return `Hello ${name}`;\n}",
        originalHash: sha256("orig"),
        originalSize: 64,
        proposedContent: "export function greet(name: string) {\n  return `Welcome, ${name}!`;\n}",
        proposedHash: sha256("prop"),
        proposedSize: 68,
        snapshotTruncated: false,
        conflictDetails: [],
      },
      {
        id: "item-2",
        changeSetId,
        itemKey: "chg-2",
        operation: "CREATE",
        status: "READY",
        path: "tests/service.test.ts",
        newPath: null,
        summary: "Add test",
        taskKey: "T2",
        executionOrder: 1,
        originalExists: false,
        originalContent: null,
        originalHash: null,
        originalSize: null,
        proposedContent: "import assert from 'node:assert';\nassert.ok(true);",
        proposedHash: sha256("test"),
        proposedSize: 50,
        snapshotTruncated: false,
        conflictDetails: [],
      },
      {
        id: "item-3",
        changeSetId,
        itemKey: "chg-3",
        operation: "RENAME",
        status: "READY",
        path: "src/legacy.ts",
        newPath: "src/utils/legacy.ts",
        summary: "Relocate legacy module",
        taskKey: "T3",
        executionOrder: 2,
        originalExists: true,
        originalContent: "export const legacy = 1;",
        originalHash: sha256("leg"),
        originalSize: 24,
        proposedContent: "export const legacy = 2;",
        proposedHash: sha256("leg2"),
        proposedSize: 24,
        snapshotTruncated: false,
        conflictDetails: [],
      },
      {
        id: "item-4",
        changeSetId,
        itemKey: "chg-4",
        operation: "DELETE",
        status: "READY",
        path: "tests/fixtures/disposable.txt",
        newPath: null,
        summary: "Remove disposable fixture",
        taskKey: "T4",
        executionOrder: 3,
        originalExists: true,
        originalContent: "temp fixture line",
        originalHash: sha256("fix"),
        originalSize: 17,
        proposedContent: null,
        proposedHash: null,
        proposedSize: null,
        snapshotTruncated: false,
        conflictDetails: [],
      },
    ],
  };

  const reviews = [];
  const comments = [];
  const itemStates = new Map();
  let applyCalled = 0;

  const mockPrisma = {
    changeSet: {
      findFirst: async ({ where }) => {
        if (
          where.id === cs.id &&
          where.userId === cs.userId &&
          where.projectId === cs.projectId
        ) {
          return cs;
        }
        return null;
      },
      update: async ({ data }) => {
        if (data.status) cs.status = data.status;
        if (data.version) cs.version = data.version;
        return cs;
      },
    },
    changeSetReview: {
      findMany: async () => reviews.slice().reverse(),
      create: async ({ data }) => {
        const rec = {
          id: `rev-${reviews.length + 1}`,
          ...data,
          isStale: false,
          staleReason: null,
          reviewer: { name: "Alice", email: "alice@example.com" },
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        reviews.push(rec);
        return rec;
      },
      updateMany: async ({ data }) => {
        for (const r of reviews) {
          if (!r.isStale) Object.assign(r, data);
        }
        return { count: reviews.length };
      },
    },
    changeSetReviewComment: {
      findMany: async () => comments,
      findFirst: async ({ where }) =>
        comments.find((c) => c.id === where.id && c.changeSetId === where.changeSetId) ?? null,
      create: async ({ data }) => {
        const rec = {
          id: `cmt-${comments.length + 1}`,
          ...data,
          isResolved: false,
          resolvedByUserId: null,
          resolvedAt: null,
          isOutdated: false,
          outdatedReason: null,
          author: { name: "Alice", email: "alice@example.com" },
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        comments.push(rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const c = comments.find((x) => x.id === where.id);
        Object.assign(c, data, { updatedAt: new Date() });
        return c;
      },
    },
    changeSetReviewItemState: {
      findMany: async () => Array.from(itemStates.values()),
      upsert: async ({ where, create, update }) => {
        const key = `${where.itemId_reviewerUserId.itemId}:${where.itemId_reviewerUserId.reviewerUserId}`;
        const existing = itemStates.get(key);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return existing;
        }
        const rec = {
          id: `state-${itemStates.size + 1}`,
          ...create,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        itemStates.set(key, rec);
        return rec;
      },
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
        return { id: projectId, userId, source: cs.source };
      },
    },
    "@/lib/agent/changes/change-set-service": {
      submitChangeSetForApproval: async () => {
        cs.status = "AWAITING_APPROVAL";
        cs.version += 1;
        return { status: "awaiting_approval", version: cs.version };
      },
      approveChangeSet: async () => {
        cs.status = "APPROVED";
        cs.version += 1;
        return { status: "approved", version: cs.version };
      },
      rejectChangeSet: async () => {
        cs.status = "REJECTED";
        cs.version += 1;
        return { status: "rejected", version: cs.version };
      },
      applyChangeSet: async () => {
        applyCalled += 1;
        return {};
      },
    },
  });

  const service = loader.loadFile(
    path.join(SRC_DIR, "lib/agent/changes/review-service.ts")
  );

  return {
    userId,
    otherUserId,
    projectId,
    changeSetId,
    cs,
    reviews,
    comments,
    getApplyCalled: () => applyCalled,
    service,
  };
}

test("review-service E2E: 4-file diff preview, comments, replies, resolution, obsolete line detection, and cross-project rejection", async () => {
  const h = createReviewHarness();

  // 1. Cross-user access must fail
  await assert.rejects(() =>
    h.service.getChangeSetDiff({
      userId: h.otherUserId,
      projectId: h.projectId,
      changeSetId: h.changeSetId,
    })
  );

  // 2. Full diff generation for 4-file Change Set
  const diffPayload = await h.service.getChangeSetDiff({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
  });
  assert.equal(diffPayload.stats.totalFiles, 4);
  assert.equal(diffPayload.stats.filesModified, 1);
  assert.equal(diffPayload.stats.filesCreated, 1);
  assert.equal(diffPayload.stats.filesRenamed, 1);
  assert.equal(diffPayload.stats.filesDeleted, 1);
  assert.equal(diffPayload.files.length, 4);
  assert.equal(diffPayload.files[2].newPath, "src/utils/legacy.ts");
  assert.equal(diffPayload.files[2].diff.stats.isRename, true);

  // 3. Add file-level and line-level comment + reply
  const fileComment = await h.service.addReviewComment({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
    itemId: "item-1",
    diffSide: "file",
    body: "Overall looks clean.",
  });
  const lineComment = await h.service.addReviewComment({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
    itemId: "item-1",
    diffSide: "proposed",
    lineNumber: 2,
    body: "Consider sanitizing name.",
  });
  const reply = await h.service.addReviewComment({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
    itemId: "item-1",
    parentCommentId: lineComment.id,
    diffSide: "proposed",
    lineNumber: 2,
    body: "Good catch, noted.",
  });
  assert.equal(reply.parentCommentId, lineComment.id);

  // 4. Resolve comment
  const resolved = await h.service.resolveReviewComment({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
    commentId: fileComment.id,
    resolved: true,
  });
  assert.equal(resolved.isResolved, true);

  // 5. Simulate line content changing -> comment flagged as outdated, NOT relocated
  h.cs.items[0].proposedContent =
    "export function greet(name: string) {\n  return `Hi ${name.trim()}!`;\n}";
  const summary = await h.service.getChangeSetReviewSummary({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
  });
  const foundLineComment = summary.comments.find((c) => c.id === lineComment.id);
  assert.equal(foundLineComment.isOutdated, true);
  assert.equal(foundLineComment.lineNumber, 2);
  assert.ok(foundLineComment.outdatedReason?.includes("changed"));
  assert.equal(foundLineComment.replies.length, 1);

  // 6. Mark file reviewed
  const state = await h.service.markItemReviewed({
    userId: h.userId,
    projectId: h.projectId,
    changeSetId: h.changeSetId,
    itemId: "item-1",
    reviewed: true,
  });
  assert.equal(state.reviewed, true);
});

test("review-service: lifecycle decisions never auto-apply, block conflicts and stale reviews, and preserve GitHub read-only", async () => {
  // 1. Conflicted Change Set CANNOT be approved
  const conflicted = createReviewHarness({
    status: "CONFLICT",
    conflicts: [
      {
        id: "c1",
        type: "concurrent_modification",
        severity: "blocking",
        itemKey: "chg-1",
        path: "src/service.ts",
        message: "File changed concurrently",
      },
    ],
  });
  await assert.rejects(
    () =>
      conflicted.service.submitChangeSetReviewDecision({
        userId: conflicted.userId,
        projectId: conflicted.projectId,
        changeSetId: conflicted.changeSetId,
        decision: "approved",
        confirmApproval: true,
      }),
    (err) => err.code === "CONFLICT_DETECTED" && err.status === 409
  );

  // 2. Stale review rejected
  const stale = createReviewHarness({ version: 5 });
  await assert.rejects(
    () =>
      stale.service.submitChangeSetReviewDecision({
        userId: stale.userId,
        projectId: stale.projectId,
        changeSetId: stale.changeSetId,
        decision: "approved",
        confirmApproval: true,
        expectedVersion: 3,
      }),
    (err) => err.code === "STALE_REVIEW" && err.status === 409
  );

  // 3. Request changes moves awaiting_approval -> ready and preserves comments
  const reqChanges = createReviewHarness({ status: "AWAITING_APPROVAL" });
  const cmt = await reqChanges.service.addReviewComment({
    userId: reqChanges.userId,
    projectId: reqChanges.projectId,
    changeSetId: reqChanges.changeSetId,
    itemId: "item-1",
    diffSide: "file",
    body: "Please add error handling.",
  });
  const reqResult = await reqChanges.service.submitChangeSetReviewDecision({
    userId: reqChanges.userId,
    projectId: reqChanges.projectId,
    changeSetId: reqChanges.changeSetId,
    decision: "changes_requested",
    summary: "Needs error handling",
  });
  assert.equal(reqResult.changeSetStatus, "ready");
  assert.equal(reqChanges.comments.some((c) => c.id === cmt.id), true);

  // 4. Approve never auto-applies
  const approvable = createReviewHarness({ status: "AWAITING_APPROVAL" });
  const approved = await approvable.service.submitChangeSetReviewDecision({
    userId: approvable.userId,
    projectId: approvable.projectId,
    changeSetId: approvable.changeSetId,
    decision: "approved",
    confirmApproval: true,
    expectedVersion: approvable.cs.version,
  });
  assert.equal(approved.changeSetStatus, "approved");
  assert.equal(approvable.getApplyCalled(), 0);

  // 5. Reject transitions to REJECTED
  const rejectable = createReviewHarness({ status: "AWAITING_APPROVAL" });
  const rejected = await rejectable.service.submitChangeSetReviewDecision({
    userId: rejectable.userId,
    projectId: rejectable.projectId,
    changeSetId: rejectable.changeSetId,
    decision: "rejected",
    summary: "Wrong approach",
  });
  assert.equal(rejected.changeSetStatus, "rejected");

  // 6. GitHub remains read-only
  const gh = createReviewHarness({ source: "GITHUB" });
  const ghDiff = await gh.service.getChangeSetDiff({
    userId: gh.userId,
    projectId: gh.projectId,
    changeSetId: gh.changeSetId,
  });
  assert.equal(ghDiff.isReadOnlySource, true);
});
