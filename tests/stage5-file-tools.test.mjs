import assert from "node:assert/strict";
import crypto from "node:crypto";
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

function createInMemoryPrisma() {
  const projects = new Map();
  const projectFiles = new Map(); // `${projectId}:${filePath}` -> record
  const fileOps = new Map();
  const taskPlans = new Map();
  const tasks = new Map();

  const fileKey = (projectId, p) => `${projectId}:${p}`;

  const client = {
    project: {
      async findFirst({ where }) {
        const p = projects.get(where.id);
        if (!p) return null;
        if (where.userId && p.userId !== where.userId) return null;
        return structuredClone(p);
      },
      async update({ where, data }) {
        const p = projects.get(where.id);
        if (!p) throw new Error("Project not found");
        Object.assign(p, data);
        return structuredClone(p);
      },
    },
    projectFile: {
      async findUnique({ where }) {
        const { projectId, path: p } = where.projectId_path;
        const rec = projectFiles.get(fileKey(projectId, p));
        return rec ? structuredClone(rec) : null;
      },
      async findMany({ where }) {
        const results = [];
        for (const rec of projectFiles.values()) {
          if (where.projectId && rec.projectId !== where.projectId) continue;
          if (where.path?.startsWith && !rec.path.startsWith(where.path.startsWith)) {
            continue;
          }
          results.push(structuredClone(rec));
        }
        return results;
      },
      async create({ data }) {
        const key = fileKey(data.projectId, data.path);
        if (projectFiles.has(key)) throw new Error("Duplicate project file path");
        const rec = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        projectFiles.set(key, rec);
        return structuredClone(rec);
      },
      async upsert({ where, create, update }) {
        const { projectId, path: p } = where.projectId_path;
        const key = fileKey(projectId, p);
        const existing = projectFiles.get(key);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return structuredClone(existing);
        }
        const rec = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          ...create,
        };
        projectFiles.set(key, rec);
        return structuredClone(rec);
      },
      async update({ where, data }) {
        for (const [key, rec] of projectFiles.entries()) {
          if (rec.id === where.id) {
            const next = { ...rec, ...data, updatedAt: new Date() };
            projectFiles.delete(key);
            projectFiles.set(fileKey(next.projectId, next.path), next);
            return structuredClone(next);
          }
        }
        throw new Error("ProjectFile not found");
      },
      async delete({ where }) {
        for (const [key, rec] of projectFiles.entries()) {
          if (rec.id === where.id) {
            projectFiles.delete(key);
            return structuredClone(rec);
          }
        }
        throw new Error("ProjectFile not found");
      },
      async deleteMany({ where }) {
        let count = 0;
        for (const [key, rec] of Array.from(projectFiles.entries())) {
          if (where.projectId && rec.projectId !== where.projectId) continue;
          if (where.path && rec.path !== where.path) continue;
          if (where.OR) {
            const matched = where.OR.some((clause) => {
              if (clause.path && typeof clause.path === "string") {
                return rec.path === clause.path;
              }
              if (clause.path?.startsWith) {
                return rec.path.startsWith(clause.path.startsWith);
              }
              return false;
            });
            if (!matched) continue;
          }
          projectFiles.delete(key);
          count += 1;
        }
        return { count };
      },
    },
    fileOperationRecord: {
      async create({ data }) {
        const rec = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          rolledBackAt: null,
          rolledBackById: null,
          ...data,
        };
        fileOps.set(rec.id, rec);
        return structuredClone(rec);
      },
      async findFirst({ where }) {
        const rec = fileOps.get(where.id);
        if (!rec) return null;
        if (where.projectId && rec.projectId !== where.projectId) return null;
        if (where.userId && rec.userId !== where.userId) return null;
        return structuredClone(rec);
      },
      async findMany({ where, take }) {
        const out = [];
        for (const rec of fileOps.values()) {
          if (where.projectId && rec.projectId !== where.projectId) continue;
          if (where.userId && rec.userId !== where.userId) continue;
          if (where.planId && rec.planId !== where.planId) continue;
          out.push(structuredClone(rec));
        }
        out.sort((a, b) => b.createdAt - a.createdAt);
        return take ? out.slice(0, take) : out;
      },
      async update({ where, data }) {
        const rec = fileOps.get(where.id);
        if (!rec) throw new Error("Record not found");
        Object.assign(rec, data);
        return structuredClone(rec);
      },
    },
    agentTaskPlan: {
      async findFirst({ where }) {
        const plan = taskPlans.get(where.id);
        if (!plan) return null;
        if (where.userId && plan.userId !== where.userId) return null;
        if (where.projectId && plan.projectId !== where.projectId) return null;
        return structuredClone(plan);
      },
    },
    agentTask: {
      async findFirst({ where }) {
        const t = tasks.get(where.id);
        if (!t) return null;
        if (where.planId && t.planId !== where.planId) return null;
        return structuredClone(t);
      },
    },
    async $transaction(fn) {
      return fn(client);
    },
  };

  return { client, projects, projectFiles, fileOps, taskPlans, tasks };
}

test("security: blocks path traversal, absolute paths, drive letters, sensitive files, binary, and oversized files", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { validateRelativeProjectPath } = loader.load(
    "src/lib/agent/tools/security/path-validator.ts"
  );
  const { checkFileOperationSecurity } = loader.load(
    "src/lib/agent/tools/security/file-security.ts"
  );

  // Path traversal & absolute paths
  assert.equal(validateRelativeProjectPath("../secret.txt").valid, false);
  assert.equal(validateRelativeProjectPath("src/../../etc/passwd").valid, false);
  assert.equal(validateRelativeProjectPath("/etc/passwd").valid, false);
  assert.equal(validateRelativeProjectPath("C:\\Windows\\System32").valid, false);
  assert.equal(validateRelativeProjectPath("file:///etc/passwd").valid, false);
  assert.equal(validateRelativeProjectPath("src/ok\x00.ts").valid, false);
  assert.equal(validateRelativeProjectPath("src/components/button.tsx").valid, true);

  // Sensitive files
  assert.equal(checkFileOperationSecurity(".env").code, "SENSITIVE_FILE_BLOCKED");
  assert.equal(checkFileOperationSecurity(".env.local").code, "SENSITIVE_FILE_BLOCKED");
  assert.equal(checkFileOperationSecurity("certs/server.pem").code, "SENSITIVE_FILE_BLOCKED");
  assert.equal(checkFileOperationSecurity(".ssh/id_rsa").code, "SENSITIVE_FILE_BLOCKED");
  assert.equal(checkFileOperationSecurity("secrets.json").code, "SENSITIVE_FILE_BLOCKED");
  assert.equal(checkFileOperationSecurity(".env.example").allowed, true);

  // Binary & oversized
  assert.equal(
    checkFileOperationSecurity("public/logo.png", { checkBinaryExtension: true }).code,
    "BINARY_FILE"
  );
  assert.equal(
    checkFileOperationSecurity("src/a.ts", { content: "abc\x00def" }).code,
    "BINARY_FILE"
  );
  assert.equal(
    checkFileOperationSecurity("src/big.ts", {
      content: "a".repeat(520 * 1024),
    }).code,
    "FILE_TOO_LARGE"
  );
});

test("diff engine: generates accurate create, edit, delete, rename, and empty diffs", () => {
  const loader = createTsLoader({});
  const { generateFileDiff } = loader.load("src/lib/agent/tools/diff/diff-generator.ts");

  // Create
  const created = generateFileDiff({
    path: "src/hello.ts",
    operation: "create_file",
    proposedContent: "export const hi = 1;\nexport const bye = 2;",
  });
  assert.equal(created.hasChanges, true);
  assert.equal(created.stats.addedLines, 2);
  assert.equal(created.stats.removedLines, 0);
  assert.equal(created.stats.isNewFile, true);
  assert.match(created.unifiedDiff, /--- \/dev\/null/);
  assert.match(created.unifiedDiff, /\+\+\+ b\/src\/hello\.ts/);

  // Edit
  const edited = generateFileDiff({
    path: "src/hello.ts",
    operation: "edit_file",
    originalContent: "line1\nline2\nline3",
    proposedContent: "line1\nline2-updated\nline3\nline4",
  });
  assert.equal(edited.hasChanges, true);
  assert.equal(edited.stats.addedLines, 2);
  assert.equal(edited.stats.removedLines, 1);
  assert.match(edited.unifiedDiff, /-line2/);
  assert.match(edited.unifiedDiff, /\+line2-updated/);
  assert.match(edited.unifiedDiff, /\+line4/);

  // Delete
  const deleted = generateFileDiff({
    path: "src/old.ts",
    operation: "delete_file",
    originalContent: "const x = 1;",
  });
  assert.equal(deleted.hasChanges, true);
  assert.equal(deleted.stats.removedLines, 1);
  assert.equal(deleted.stats.isDeletedFile, true);
  assert.match(deleted.unifiedDiff, /\+\+\+ \/dev\/null/);

  // Rename
  const renamed = generateFileDiff({
    path: "src/a.ts",
    newPath: "src/b.ts",
    operation: "rename_file",
    originalContent: "same",
    proposedContent: "same",
  });
  assert.equal(renamed.hasChanges, true);
  assert.equal(renamed.stats.isRename, true);
  assert.match(renamed.unifiedDiff, /rename from src\/a\.ts/);
  assert.match(renamed.unifiedDiff, /rename to src\/b\.ts/);

  // Empty diff
  const empty = generateFileDiff({
    path: "src/same.ts",
    operation: "edit_file",
    originalContent: "unchanged",
    proposedContent: "unchanged",
  });
  assert.equal(empty.hasChanges, false);
  assert.equal(empty.unifiedDiff, "");
});

test("operation guard: enforces approval flags, destructive confirmations, and version conflicts", () => {
  const loader = createTsLoader({});
  const {
    assertExpectedFingerprint,
    assertMutationApproval,
    assertSourceSupportsOperation,
  } = loader.load("src/lib/agent/tools/security/operation-guard.ts");

  assert.throws(
    () => assertMutationApproval({ operation: "edit_file", confirmMutation: false }),
    (err) => err.code === "APPROVAL_REQUIRED"
  );
  assert.throws(
    () =>
      assertMutationApproval({
        operation: "delete_file",
        confirmMutation: true,
        confirmDestructive: false,
      }),
    (err) => err.code === "APPROVAL_REQUIRED"
  );
  assert.doesNotThrow(() =>
    assertMutationApproval({
      operation: "delete_file",
      confirmMutation: true,
      confirmDestructive: true,
    })
  );

  // Version conflict
  assert.throws(
    () =>
      assertExpectedFingerprint({
        path: "src/index.ts",
        actualFingerprint: "sha256:new",
        expectedFingerprint: "sha256:old",
      }),
    (err) => err.code === "VERSION_CONFLICT"
  );
  assert.doesNotThrow(() =>
    assertExpectedFingerprint({
      path: "src/index.ts",
      actualFingerprint: "sha256:same",
      expectedFingerprint: "sha256:same",
    })
  );

  // GitHub write rejected
  assert.throws(
    () =>
      assertSourceSupportsOperation(
        {
          source: "github",
          storageBackend: "github-api",
          readFiles: true,
          searchFiles: true,
          createFiles: false,
          editFiles: false,
          deleteFiles: false,
          renameFiles: false,
          createDirectory: false,
          renameDirectory: false,
          readDirectory: true,
          rollbackSupported: false,
          notes: [],
          limitations: [],
        },
        "edit_file"
      ),
    (err) => err.code === "WRITE_NOT_SUPPORTED"
  );
});

test("created project lifecycle: CRUD, conflict protection, search, history, rollback, and plan linkage", async () => {
  const db = createInMemoryPrisma();
  const userId = crypto.randomUUID();
  const otherUserId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const approvedPlanId = crypto.randomUUID();
  const draftPlanId = crypto.randomUUID();
  const taskId = crypto.randomUUID();

  db.projects.set(projectId, {
    id: projectId,
    userId,
    name: "Demo Created App",
    source: "CREATED",
    template: null,
    fileTree: [],
    githubInstallation: null,
  });

  db.taskPlans.set(approvedPlanId, {
    id: approvedPlanId,
    userId,
    projectId,
    status: "APPROVED",
    title: "Approved Plan",
    version: 2,
  });
  db.taskPlans.set(draftPlanId, {
    id: draftPlanId,
    userId,
    projectId,
    status: "AWAITING_REVIEW",
    title: "Draft Plan",
    version: 1,
  });
  db.tasks.set(taskId, {
    id: taskId,
    planId: approvedPlanId,
    taskKey: "T1",
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.client },
    "@/lib/project-templates": { getTemplateFileContent: () => null },
    "@/lib/github-app": {
      GitHubApiError: class GitHubApiError extends Error {
        constructor(msg, status) {
          super(msg);
          this.status = status;
        }
      },
      getGitHubFileContent: async () => {
        throw new Error("Should not call GitHub for CREATED project");
      },
    },
  });

  const service = loader.load("src/lib/agent/tools/services/file-operation-service.ts");
  const { rollbackFileOperation } = loader.load(
    "src/lib/agent/tools/history/rollback-service.ts"
  );
  const { listProjectFileOperationHistory } = loader.load(
    "src/lib/agent/tools/history/change-history.ts"
  );

  // Unapproved plan linkage rejected
  await assert.rejects(
    () =>
      service.createProjectFileOp({
        userId,
        projectId,
        path: "src/app.ts",
        content: "export const a = 1;",
        type: "file",
        confirmMutation: true,
        planId: draftPlanId,
      }),
    (err) => err.code === "INVALID_PLAN_CONTEXT"
  );

  // Create file linked to APPROVED plan
  const created = await service.createProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
    content: "export const version = 1;",
    type: "file",
    confirmMutation: true,
    planId: approvedPlanId,
    taskId,
  });
  assert.equal(created.success, true);
  assert.equal(created.operation, "create_file");
  assert.ok(created.operationId);
  assert.ok(created.currentVersion);

  // Duplicate file rejected
  const dup = await service.createProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
    content: "duplicate",
    type: "file",
    confirmMutation: true,
  });
  assert.equal(dup.success, false);
  assert.equal(dup.error.code, "FILE_ALREADY_EXISTS");

  // Search finds content
  const search = await service.searchProjectFilesOp({
    userId,
    projectId,
    query: "version = 1",
  });
  assert.equal(search.success, true);
  assert.ok(search.data.some((m) => m.path === "src/app.ts"));

  // Cross-user access blocked
  await assert.rejects(
    () =>
      service.readProjectFileOp({
        userId: otherUserId,
        projectId,
        path: "src/app.ts",
      }),
    (err) => err.status === 404
  );

  // Edit with stale fingerprint rejected
  const conflict = await service.editProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
    content: "export const version = 999;",
    expectedFingerprint: "sha256:stale",
    confirmMutation: true,
  });
  assert.equal(conflict.success, false);
  assert.equal(conflict.error.code, "VERSION_CONFLICT");

  // Edit with matching fingerprint succeeds
  const edited = await service.editProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
    content: "export const version = 2;",
    expectedFingerprint: created.currentVersion,
    confirmMutation: true,
  });
  assert.equal(edited.success, true);
  assert.notEqual(edited.currentVersion, created.currentVersion);

  // Rollback edit restores version 1
  const revertedEdit = await rollbackFileOperation({
    userId,
    projectId,
    operationId: edited.operationId,
    confirmRollback: true,
  });
  assert.equal(revertedEdit.success, true);
  const afterRevert = await service.readProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
  });
  assert.equal(afterRevert.data.content, "export const version = 1;");

  // Rename file -> reverse rename via rollback
  const renamed = await service.renameProjectFileOp({
    userId,
    projectId,
    oldPath: "src/app.ts",
    newPath: "src/main.ts",
    type: "file",
    confirmMutation: true,
  });
  assert.equal(renamed.success, true);
  const revertedRename = await rollbackFileOperation({
    userId,
    projectId,
    operationId: renamed.operationId,
    confirmRollback: true,
  });
  assert.equal(revertedRename.success, true);
  const backAtApp = await service.readProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
  });
  assert.equal(backAtApp.success, true);

  // Delete file -> restore via rollback
  const deleted = await service.deleteProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
    type: "file",
    confirmMutation: true,
    confirmDestructive: true,
  });
  assert.equal(deleted.success, true);
  const restored = await rollbackFileOperation({
    userId,
    projectId,
    operationId: deleted.operationId,
    confirmRollback: true,
  });
  assert.equal(restored.success, true);
  const afterRestore = await service.readProjectFileOp({
    userId,
    projectId,
    path: "src/app.ts",
  });
  assert.equal(afterRestore.data.content, "export const version = 1;");

  // Audit history captured operations
  const history = await listProjectFileOperationHistory({ userId, projectId });
  assert.ok(history.length >= 6);
  // Approved plan was never mutated
  assert.equal(db.taskPlans.get(approvedPlanId).status, "APPROVED");
});

test("github adapter: allows read/search, rejects all writes honestly even if write permission exists", async () => {
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/github-app": {
      GitHubApiError: class GitHubApiError extends Error {
        constructor(msg, status) {
          super(msg);
          this.status = status;
        }
      },
      getGitHubFileContent: async ({ path: filePath }) => ({
        path: filePath,
        content: "console.log('from github');",
        size: 27,
        sha: "abc123",
        isBinary: false,
        truncated: false,
      }),
    },
  });

  const { GitHubFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/github-file-operations.ts"
  );

  const adapter = new GitHubFileOperationAdapter({
    id: "p1",
    userId: "u1",
    repoOwner: "acme",
    repoName: "web",
    selectedBranch: "main",
    fileTree: [
      { path: "src/index.ts", name: "index.ts", type: "file" },
      { path: ".env", name: ".env", type: "file" },
    ],
    githubInstallation: {
      installationId: BigInt(12345),
      userId: "u1",
      permissions: { contents: "write" },
    },
  });

  const caps = adapter.getCapabilities();
  assert.equal(caps.readFiles, true);
  assert.equal(caps.editFiles, false);
  assert.equal(caps.createFiles, false);
  assert.equal(caps.deleteFiles, false);
  assert.equal(caps.rollbackSupported, false);

  const read = await adapter.readFile("src/index.ts");
  assert.equal(read.success, true);
  assert.equal(read.data.sha, "abc123");

  const search = await adapter.searchFiles("index");
  assert.equal(search.success, true);
  assert.equal(search.data.length, 1);

  const blockedEnv = await adapter.readFile(".env");
  assert.equal(blockedEnv.success, false);
  assert.equal(blockedEnv.error.code, "SENSITIVE_FILE_BLOCKED");

  const edit = await adapter.editFile("src/index.ts", "nope");
  assert.equal(edit.success, false);
  assert.equal(edit.error.code, "WRITE_NOT_SUPPORTED");

  const create = await adapter.createFile("src/new.ts", "nope");
  assert.equal(create.success, false);
  assert.equal(create.error.code, "WRITE_NOT_SUPPORTED");

  const del = await adapter.deleteFile("src/index.ts");
  assert.equal(del.success, false);
  assert.equal(del.error.code, "WRITE_NOT_SUPPORTED");
});

test("agent tool registry: exposes 11 typed tools and blocks unapproved mutations", async () => {
  const db = createInMemoryPrisma();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.client },
    "@/lib/project-templates": { getTemplateFileContent: () => null },
    "@/lib/github-app": {
      GitHubApiError: class GitHubApiError extends Error {},
      getGitHubFileContent: async () => ({}),
    },
  });

  const { listRegisteredFileTools, invokeRegisteredFileTool } = loader.load(
    "src/lib/agent/tools/services/agent-tool-registry.ts"
  );

  const tools = listRegisteredFileTools();
  assert.equal(tools.length, 11);
  const names = new Set(tools.map((t) => t.name));
  for (const required of [
    "read_file",
    "search_files",
    "read_directory",
    "generate_diff",
    "create_file",
    "edit_file",
    "delete_file",
    "rename_file",
    "create_directory",
    "apply_change",
    "revert_change",
  ]) {
    assert.ok(names.has(required), `Missing tool: ${required}`);
  }

  // Missing confirmMutation fails Zod validation before touching project storage
  await assert.rejects(() =>
    invokeRegisteredFileTool(
      "edit_file",
      { path: "src/a.ts", content: "hack", confirmMutation: false },
      { userId: crypto.randomUUID(), projectId: crypto.randomUUID() }
    )
  );
});

test("history: never persists content backups for LOCAL projects or sensitive files", async () => {
  const db = createInMemoryPrisma();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.client },
  });

  const { recordFileOperation } = loader.load(
    "src/lib/agent/tools/history/change-history.ts"
  );

  const localEntry = await recordFileOperation({
    projectId: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    source: "LOCAL",
    operation: "edit_file",
    status: "applied",
    path: "src/secret.ts",
    previousContent: "should-not-store",
    newContent: "also-should-not-store",
  });
  const storedLocal = db.fileOps.get(localEntry.id);
  assert.equal(storedLocal.previousContent, null);
  assert.equal(storedLocal.newContent, null);
  assert.equal(localEntry.canRollback, false);

  const envEntry = await recordFileOperation({
    projectId: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    source: "CREATED",
    operation: "edit_file",
    status: "applied",
    path: ".env.local",
    previousContent: "API_KEY=secret",
    newContent: "API_KEY=secret2",
  });
  const storedEnv = db.fileOps.get(envEntry.id);
  assert.equal(storedEnv.previousContent, null);
  assert.equal(storedEnv.newContent, null);
  assert.equal(envEntry.canRollback, false);
});
