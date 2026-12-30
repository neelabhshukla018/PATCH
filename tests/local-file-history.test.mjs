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
  const fileOps = new Map();
  let seq = 0;

  const client = {
    project: {
      async findFirst({ where }) {
        const p = projects.get(where.id);
        if (!p) return null;
        if (where.userId && p.userId !== where.userId) return null;
        return structuredClone(p);
      },
    },
    fileOperationRecord: {
      async create({ data }) {
        seq += 1;
        const row = {
          id: crypto.randomUUID(),
          projectId: data.projectId,
          userId: data.userId,
          source: data.source,
          planId: data.planId ?? null,
          taskId: data.taskId ?? null,
          operation: data.operation,
          status: data.status,
          path: data.path,
          newPath: data.newPath ?? null,
          summary: data.summary ?? null,
          previousFingerprint: data.previousFingerprint ?? null,
          newFingerprint: data.newFingerprint ?? null,
          previousSize: data.previousSize ?? null,
          newSize: data.newSize ?? null,
          previousContent: data.previousContent ?? null,
          newContent: data.newContent ?? null,
          backupTruncated: data.backupTruncated ?? false,
          canRollback: data.canRollback ?? false,
          diffStats: data.diffStats ?? null,
          revertsOperationId: data.revertsOperationId ?? null,
          rolledBackAt: data.rolledBackAt ?? null,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          createdAt: new Date(Date.now() + seq),
        };
        fileOps.set(row.id, row);
        return structuredClone(row);
      },
      async findMany({ where, orderBy, take }) {
        let rows = Array.from(fileOps.values()).filter((r) => {
          if (where.projectId && r.projectId !== where.projectId) return false;
          if (where.userId && r.userId !== where.userId) return false;
          if (where.planId && r.planId !== where.planId) return false;
          return true;
        });
        if (orderBy?.createdAt === "desc") {
          rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        if (typeof take === "number") {
          rows = rows.slice(0, take);
        }
        return rows.map((r) => structuredClone(r));
      },
    },
  };

  return { client, projects, fileOps };
}

function createFakeLocalStore() {
  const files = new Map(); // `${projectId}:${path}` -> content
  const key = (projectId, p) => `${projectId}:${p}`;

  return {
    hasActiveLocalHandle: () => true,
    readLocalProjectFile: async (projectId, filePath) => {
      const k = key(projectId, filePath);
      if (!files.has(k)) {
        return {
          status: "error",
          error: `Could not locate "${filePath}" in the selected folder.`,
        };
      }
      const content = files.get(k);
      return {
        status: "ok",
        file: {
          path: filePath,
          content,
          size: Buffer.byteLength(content, "utf8"),
          isBinary: false,
          truncated: false,
        },
      };
    },
    writeLocalProjectFile: async (projectId, filePath, content) => {
      files.set(key(projectId, filePath), content);
      return {
        status: "ok",
        data: {
          path: filePath,
          content,
          size: Buffer.byteLength(content, "utf8"),
          isBinary: false,
          truncated: false,
        },
      };
    },
    createLocalProjectEntry: async (projectId, filePath, type) => {
      if (type === "file") {
        files.set(key(projectId, filePath), "");
      }
      return { status: "ok", data: { createdPath: filePath } };
    },
    deleteLocalProjectEntry: async (projectId, filePath) => {
      files.delete(key(projectId, filePath));
      return { status: "ok", data: { deletedPath: filePath } };
    },
    refreshLocalProjectTree: async () => ({
      status: "ok",
      fileTree: [],
    }),
    _files: files,
  };
}

function setupHistoryRoute({ sessionUserId, prismaStore }) {
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: prismaStore.client },
    "@/lib/session": {
      getServerSession: async () =>
        sessionUserId ? { user: { id: sessionUserId } } : null,
    },
  });
  return loader.load("src/app/api/projects/[projectId]/files/history/route.ts");
}

test("history API: persists metadata-only LOCAL create/edit/rename/delete records and refreshes from DB", async () => {
  const userId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const prismaStore = createInMemoryPrisma();
  prismaStore.projects.set(projectId, {
    id: projectId,
    userId,
    source: "LOCAL",
    name: "Local Test Project",
    fileTree: [],
    githubInstallation: null,
  });

  const route = setupHistoryRoute({ sessionUserId: userId, prismaStore });
  const context = { params: Promise.resolve({ projectId }) };

  const ops = [
    {
      operation: "create_file",
      status: "applied",
      path: "component-test.txt",
      summary: 'Created file "component-test.txt" via local browser handle.',
      newFingerprint: "sha256:aaa",
      newSize: 0,
      // Attempt to sneak content in — must NEVER be persisted for LOCAL projects
      previousContent: "secret-old-content",
      newContent: "secret-new-content",
    },
    {
      operation: "edit_file",
      status: "applied",
      path: "component-test.txt",
      summary: 'Edited "component-test.txt" via local browser handle (verified).',
      previousFingerprint: "sha256:aaa",
      newFingerprint: "sha256:bbb",
      previousSize: 0,
      newSize: 12,
      diffStats: {
        addedLines: 1,
        removedLines: 0,
        modifiedLines: 0,
        hunkCount: 1,
      },
      newContent: "must-not-upload-to-neon",
    },
    {
      operation: "rename_file",
      status: "applied",
      path: "component-test.txt",
      newPath: "renamed-test.txt",
      summary: "File renamed — component-test.txt → renamed-test.txt",
      previousFingerprint: "sha256:bbb",
      newFingerprint: "sha256:bbb",
      diffStats: {
        addedLines: 0,
        removedLines: 0,
        modifiedLines: 0,
        hunkCount: 0,
        isRename: true,
      },
    },
    {
      operation: "delete_file",
      status: "applied",
      path: "renamed-test.txt",
      summary: "File deleted — renamed-test.txt",
      previousFingerprint: "sha256:bbb",
      previousSize: 12,
    },
  ];

  for (const payload of ops) {
    const req = new Request(`http://localhost/api/projects/${projectId}/files/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const res = await route.POST(req, context);
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.ok(body.record.id);
    assert.equal(body.record.source, "local");
    assert.equal(body.record.operation, payload.operation);
    assert.equal(body.record.path, payload.path);
    assert.equal(body.record.canRollback, false);
  }

  // Verify NO file content was persisted in the database
  for (const stored of prismaStore.fileOps.values()) {
    assert.equal(stored.previousContent, null);
    assert.equal(stored.newContent, null);
    assert.equal(stored.source, "LOCAL");
  }

  // Refresh via GET reloads authoritative persisted records in descending order
  const getReq = new Request(
    `http://localhost/api/projects/${projectId}/files/history?limit=40`,
    { method: "GET" }
  );
  const getRes = await route.GET(getReq, context);
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.history.length, 4);
  assert.deepEqual(
    getBody.history.map((item) => item.operation),
    ["delete_file", "rename_file", "edit_file", "create_file"]
  );
  assert.equal(getBody.history[1].path, "component-test.txt");
  assert.equal(getBody.history[1].newPath, "renamed-test.txt");
});

test("history API: enforces auth, valid project ID, LOCAL source, and valid planId", async () => {
  const userId = crypto.randomUUID();
  const createdProjectId = crypto.randomUUID();
  const prismaStore = createInMemoryPrisma();
  prismaStore.projects.set(createdProjectId, {
    id: createdProjectId,
    userId,
    source: "CREATED",
    name: "Created Project",
    fileTree: [],
    githubInstallation: null,
  });

  // Unauthenticated request rejected with 401
  const unauthRoute = setupHistoryRoute({ sessionUserId: null, prismaStore });
  const unauthRes = await unauthRoute.GET(
    new Request(`http://localhost/api/projects/${createdProjectId}/files/history`),
    { params: Promise.resolve({ projectId: createdProjectId }) }
  );
  assert.equal(unauthRes.status, 401);

  const authRoute = setupHistoryRoute({ sessionUserId: userId, prismaStore });

  // Invalid UUID rejected with 404
  const badIdRes = await authRoute.GET(
    new Request("http://localhost/api/projects/not-a-uuid/files/history"),
    { params: Promise.resolve({ projectId: "not-a-uuid" }) }
  );
  assert.equal(badIdRes.status, 404);

  // Invalid planId rejected with 400
  const badPlanRes = await authRoute.GET(
    new Request(
      `http://localhost/api/projects/${createdProjectId}/files/history?planId=bad-plan`
    ),
    { params: Promise.resolve({ projectId: createdProjectId }) }
  );
  assert.equal(badPlanRes.status, 400);

  // Client audit POST rejected for non-LOCAL project
  const wrongSourceRes = await authRoute.POST(
    new Request(`http://localhost/api/projects/${createdProjectId}/files/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        operation: "create_file",
        status: "applied",
        path: "test.txt",
      }),
    }),
    { params: Promise.resolve({ projectId: createdProjectId }) }
  );
  assert.equal(wrongSourceRes.status, 400);
});

test("LocalFileOperationAdapter: create/edit/rename/delete preserve exact filenames without duplicate extensions", async () => {
  const localStore = createFakeLocalStore();
  const loader = createTsLoader({
    "@/lib/local-file-store": localStore,
  });
  const { LocalFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/local-file-operations.ts"
  );

  const projectId = crypto.randomUUID();
  const adapter = new LocalFileOperationAdapter(projectId);

  const names = [
    "component-test.txt",
    "docs/notes.md",
    "src/index.ts",
    "config.local.json",
  ];

  for (const name of names) {
    const created = await adapter.createFile(name, "initial content");
    assert.equal(created.success, true);
    assert.equal(created.path, name);
    assert.equal(created.data.name, name.split("/").pop());
    assert.equal(localStore._files.has(`${projectId}:${name}`), true);
    assert.equal(localStore._files.has(`${projectId}:${name}.txt`), false);
  }

  // Binary extensions remain blocked by security policy
  const binaryRes = await adapter.createFile("archive.tar.gz", "not-text");
  assert.equal(binaryRes.success, false);
  assert.equal(binaryRes.error?.code, "BINARY_FILE");

  const edited = await adapter.editFile("component-test.txt", "updated content");
  assert.equal(edited.success, true);
  assert.equal(edited.path, "component-test.txt");
  assert.equal(localStore._files.get(`${projectId}:component-test.txt`), "updated content");
  assert.equal(localStore._files.has(`${projectId}:component-test.txt.txt`), false);

  const renamed = await adapter.renameFile("component-test.txt", "renamed-component.txt");
  assert.equal(renamed.success, true);
  assert.equal(renamed.path, "component-test.txt");
  assert.equal(renamed.newPath, "renamed-component.txt");
  assert.equal(localStore._files.has(`${projectId}:component-test.txt`), false);
  assert.equal(localStore._files.has(`${projectId}:renamed-component.txt`), true);
  assert.equal(localStore._files.has(`${projectId}:renamed-component.txt.txt`), false);

  const deleted = await adapter.deleteFile("renamed-component.txt", { type: "file" });
  assert.equal(deleted.success, true);
  assert.equal(deleted.path, "renamed-component.txt");
  assert.equal(localStore._files.has(`${projectId}:renamed-component.txt`), false);
});

test("prisma singleton guard checks fileOperationRecord and agentTaskPlan models", () => {
  const prismaSource = fs.readFileSync(path.join(ROOT, "src/lib/prisma.ts"), "utf8");
  assert.match(prismaSource, /"fileOperationRecord"\s+in\s+client/);
  assert.match(prismaSource, /"agentTaskPlan"\s+in\s+client/);
  assert.match(prismaSource, /"agentTaskPlanRevision"\s+in\s+client/);
  assert.match(prismaSource, /"projectFile"\s+in\s+client/);
});

test("UI history logging does not silently swallow persistence errors and distinguishes load errors from empty history", () => {
  const shellSource = fs.readFileSync(
    path.join(ROOT, "src/components/workspace/project-workspace-shell.tsx"),
    "utf8"
  );
  assert.match(shellSource, /if \(!res\.ok\)/);
  assert.match(shellSource, /History audit log failed/);

  const panelSource = fs.readFileSync(
    path.join(ROOT, "src/components/workspace/file-history-panel.tsx"),
    "utf8"
  );
  assert.match(panelSource, /error && history\.length === 0/);
  assert.match(panelSource, /Unable to load persisted operation log/);
});
