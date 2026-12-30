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
  const projectFiles = new Map();
  const fileOps = new Map();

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
        const rec = {
          id: crypto.randomUUID(),
          updatedAt: new Date(),
          ...data,
        };
        projectFiles.set(fileKey(data.projectId, data.path), rec);
        return structuredClone(rec);
      },
      async upsert({ where, create, update }) {
        const { projectId, path: p } = where.projectId_path;
        const k = fileKey(projectId, p);
        const existing = projectFiles.get(k);
        if (existing) {
          Object.assign(existing, update, { updatedAt: new Date() });
          return structuredClone(existing);
        }
        const rec = {
          id: crypto.randomUUID(),
          updatedAt: new Date(),
          ...create,
        };
        projectFiles.set(k, rec);
        return structuredClone(rec);
      },
      async update({ where, data }) {
        for (const [k, rec] of projectFiles.entries()) {
          if (rec.id === where.id) {
            const next = { ...rec, ...data, updatedAt: new Date() };
            projectFiles.delete(k);
            projectFiles.set(fileKey(next.projectId, next.path), next);
            return structuredClone(next);
          }
        }
        throw new Error("ProjectFile not found");
      },
      async delete({ where }) {
        for (const [k, rec] of projectFiles.entries()) {
          if (rec.id === where.id) {
            projectFiles.delete(k);
            return structuredClone(rec);
          }
        }
        throw new Error("ProjectFile not found");
      },
      async deleteMany({ where }) {
        let count = 0;
        for (const [k, rec] of projectFiles.entries()) {
          if (where.projectId && rec.projectId !== where.projectId) continue;
          if (where.path && rec.path !== where.path) continue;
          if (where.OR) {
            const match = where.OR.some((cond) => {
              if (cond.path && typeof cond.path === "string") return rec.path === cond.path;
              if (cond.path?.startsWith) return rec.path.startsWith(cond.path.startsWith);
              return false;
            });
            if (!match) continue;
          }
          projectFiles.delete(k);
          count++;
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
      async findMany({ where }) {
        const results = [];
        for (const rec of fileOps.values()) {
          if (where.projectId && rec.projectId !== where.projectId) continue;
          if (where.userId && rec.userId !== where.userId) continue;
          results.push(structuredClone(rec));
        }
        return results.reverse();
      },
      async update({ where, data }) {
        const rec = fileOps.get(where.id);
        if (!rec) throw new Error("Operation record not found");
        Object.assign(rec, data);
        return structuredClone(rec);
      },
    },
    async $transaction(fn) {
      return fn(client);
    },
  };

  return {
    client,
    seedProject(project) {
      projects.set(project.id, structuredClone(project));
    },
    seedFile(projectId, filePath, content) {
      projectFiles.set(fileKey(projectId, filePath), {
        id: crypto.randomUUID(),
        projectId,
        path: filePath,
        content,
        size: Buffer.byteLength(content, "utf8"),
        updatedAt: new Date(),
      });
    },
    getFile(projectId, filePath) {
      return projectFiles.get(fileKey(projectId, filePath)) ?? null;
    },
    getProject(projectId) {
      return projects.get(projectId) ?? null;
    },
    getOp(id) {
      return fileOps.get(id) ?? null;
    },
  };
}

function createMockDirectoryHandle(name = "mock-project") {
  const files = new Map();
  const dirs = new Set([""]);

  function makeDirHandle(prefix) {
    const normalize = (child) => (prefix ? `${prefix}/${child}` : child);
    return {
      kind: "directory",
      name: prefix ? prefix.split("/").pop() : name,
      async queryPermission() {
        return "granted";
      },
      async requestPermission() {
        return "granted";
      },
      async *entries() {
        const seenDirs = new Set();
        const prefixSlash = prefix ? `${prefix}/` : "";
        for (const d of dirs) {
          if (!d || d === prefix) continue;
          if (prefix && !d.startsWith(prefixSlash)) continue;
          const rel = prefix ? d.slice(prefixSlash.length) : d;
          const first = rel.split("/")[0];
          if (!seenDirs.has(first)) {
            seenDirs.add(first);
            yield [first, makeDirHandle(normalize(first))];
          }
        }
        for (const f of files.keys()) {
          if (prefix && !f.startsWith(prefixSlash)) continue;
          const rel = prefix ? f.slice(prefixSlash.length) : f;
          if (!rel.includes("/")) {
            yield [rel, { kind: "file", name: rel }];
          }
        }
      },
      async getDirectoryHandle(childName, options) {
        const next = normalize(childName);
        if (!dirs.has(next)) {
          if (options?.create) {
            dirs.add(next);
          } else {
            const err = new Error(`Directory not found: ${next}`);
            err.name = "NotFoundError";
            throw err;
          }
        }
        return makeDirHandle(next);
      },
      async getFileHandle(childName, options) {
        const next = normalize(childName);
        if (!files.has(next)) {
          if (options?.create) {
            files.set(next, "");
          } else {
            const err = new Error(`File not found: ${next}`);
            err.name = "NotFoundError";
            throw err;
          }
        }
        return {
          kind: "file",
          name: childName,
          async getFile() {
            const content = files.get(next) ?? "";
            const buf = new TextEncoder().encode(content);
            return {
              name: childName,
              size: buf.byteLength,
              async text() {
                return content;
              },
              slice(start = 0, end = buf.byteLength) {
                return {
                  async arrayBuffer() {
                    return buf.slice(start, end).buffer;
                  },
                };
              },
            };
          },
          async createWritable() {
            let nextContent = "";
            return {
              async write(data) {
                nextContent += String(data);
              },
              async close() {
                files.set(next, nextContent);
              },
            };
          },
        };
      },
      async removeEntry(childName, options) {
        const next = normalize(childName);
        if (files.has(next)) {
          files.delete(next);
          return;
        }
        if (dirs.has(next)) {
          const nextSlash = `${next}/`;
          const hasChildren =
            Array.from(files.keys()).some((f) => f.startsWith(nextSlash)) ||
            Array.from(dirs).some((d) => d.startsWith(nextSlash));
          if (hasChildren && !options?.recursive) {
            const err = new Error(`Directory not empty: ${next}`);
            err.name = "InvalidModificationError";
            throw err;
          }
          dirs.delete(next);
          if (options?.recursive) {
            for (const f of Array.from(files.keys())) {
              if (f.startsWith(nextSlash)) files.delete(f);
            }
            for (const d of Array.from(dirs)) {
              if (d.startsWith(nextSlash)) dirs.delete(d);
            }
          }
          return;
        }
        const err = new Error(`Entry not found: ${next}`);
        err.name = "NotFoundError";
        throw err;
      },
    };
  }

  return {
    handle: makeDirHandle(""),
    files,
    dirs,
  };
}

test("notification formatting, dedupe keys, and Undo eligibility guards", () => {
  const loader = createTsLoader({ "server-only": {} });
  const notif = loader.load("src/lib/agent/tools/client/file-operation-notifications.ts");

  assert.equal(
    notif.formatFileOpSuccessMessage("create_file", "src/created-by-patch.txt"),
    "New file created — created-by-patch.txt"
  );
  assert.equal(
    notif.formatFileOpSuccessMessage("edit_file", "test.txt"),
    "File saved — test.txt"
  );
  assert.equal(
    notif.formatFileOpSuccessMessage("delete_file", "created-by-patch.txt"),
    "File deleted — created-by-patch.txt"
  );
  assert.equal(
    notif.formatFileOpSuccessMessage("rename_file", "old-name.txt", "new-name.txt"),
    "File renamed — old-name.txt → new-name.txt"
  );
  assert.equal(
    notif.formatFileOpSuccessMessage("create_directory", "src/components"),
    "Folder created — components"
  );
  assert.equal(
    notif.formatFileOpSuccessMessage("revert_change", "test.txt"),
    "Changes reverted — test.txt"
  );

  // Conflict & error formatting
  const conflict = notif.formatFileOpErrorMessage("edit_file", "VERSION_CONFLICT");
  assert.equal(conflict.type, "warning");
  assert.match(conflict.message, /changed since your last version/i);

  assert.equal(
    notif.formatFileOpErrorMessage("create_file", "INTERNAL_ERROR").title,
    "Unable to create file"
  );
  assert.equal(
    notif.formatFileOpErrorMessage("edit_file", "INTERNAL_ERROR").title,
    "File could not be saved"
  );
  assert.equal(
    notif.formatFileOpErrorMessage("delete_file", "INTERNAL_ERROR").title,
    "Deletion failed"
  );

  // Dedupe keys avoid duplicate toasts
  assert.equal(
    notif.buildFileOpDedupeKey("edit_file", "test.txt", "success"),
    notif.buildFileOpDedupeKey("edit_file", "test.txt", "success")
  );
  assert.notEqual(
    notif.buildFileOpDedupeKey("edit_file", "test.txt", "success"),
    notif.buildFileOpDedupeKey("edit_file", "test.txt", "error")
  );

  // GitHub never exposes Undo
  assert.equal(
    notif.canExposeUndo({ source: "GITHUB", operation: "edit_file", operationId: "op-1" }),
    false
  );
  // Non-reversible delete_directory never exposes Undo
  assert.equal(
    notif.canExposeUndo({ source: "CREATED", operation: "delete_directory", operationId: "op-1" }),
    false
  );
  // CREATED requires a real operationId
  assert.equal(
    notif.canExposeUndo({ source: "CREATED", operation: "edit_file", operationId: null }),
    false
  );
  assert.equal(
    notif.canExposeUndo({ source: "CREATED", operation: "edit_file", operationId: "op-123" }),
    true
  );
  assert.equal(
    notif.canExposeUndo({ source: "LOCAL", operation: "create_directory" }),
    true
  );
});

test("CREATED project: create/edit/delete/rename/create_directory + safe Undo + conflict detection", async () => {
  const db = createInMemoryPrisma();
  const projectId = "11111111-1111-4111-8111-111111111111";
  const userId = "user-1";

  db.seedProject({
    id: projectId,
    userId,
    name: "Demo Created",
    source: "CREATED",
    template: null,
    fileTree: [{ path: "test.txt", name: "test.txt", type: "file", size: 5 }],
  });
  db.seedFile(projectId, "test.txt", "hello");

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.client },
  });

  const service = loader.load("src/lib/agent/tools/services/file-operation-service.ts");
  const rollback = loader.load("src/lib/agent/tools/history/rollback-service.ts");

  // 1. Create file -> Undo removes file
  const created = await service.createProjectFileOp({
    userId,
    projectId,
    path: "created-by-patch.txt",
    content: "new content",
    type: "file",
    confirmMutation: true,
  });
  assert.equal(created.success, true);
  assert.ok(created.operationId);
  assert.equal(db.getFile(projectId, "created-by-patch.txt")?.content, "new content");

  const undoCreate = await rollback.rollbackFileOperation({
    userId,
    projectId,
    operationId: created.operationId,
    confirmRollback: true,
    expectedCurrentFingerprint: created.currentVersion,
  });
  assert.equal(undoCreate.success, true);
  assert.equal(db.getFile(projectId, "created-by-patch.txt"), null);

  // 2. Edit file -> Undo restores previous content
  const edited = await service.editProjectFileOp({
    userId,
    projectId,
    path: "test.txt",
    content: "updated content",
    confirmMutation: true,
  });
  assert.equal(edited.success, true);
  assert.equal(db.getFile(projectId, "test.txt")?.content, "updated content");

  const undoEdit = await rollback.rollbackFileOperation({
    userId,
    projectId,
    operationId: edited.operationId,
    confirmRollback: true,
    expectedCurrentFingerprint: edited.currentVersion,
  });
  assert.equal(undoEdit.success, true);
  assert.equal(db.getFile(projectId, "test.txt")?.content, "hello");

  // 3. Delete file -> Undo restores file with original content
  const deleted = await service.deleteProjectFileOp({
    userId,
    projectId,
    path: "test.txt",
    type: "file",
    confirmMutation: true,
    confirmDestructive: true,
  });
  assert.equal(deleted.success, true);
  assert.equal(db.getFile(projectId, "test.txt"), null);

  const undoDelete = await rollback.rollbackFileOperation({
    userId,
    projectId,
    operationId: deleted.operationId,
    confirmRollback: true,
  });
  assert.equal(undoDelete.success, true);
  assert.equal(db.getFile(projectId, "test.txt")?.content, "hello");

  // 4. Rename file -> Undo restores original name
  const renamed = await service.renameProjectFileOp({
    userId,
    projectId,
    oldPath: "test.txt",
    newPath: "renamed.txt",
    type: "file",
    confirmMutation: true,
  });
  assert.equal(renamed.success, true);
  assert.equal(db.getFile(projectId, "test.txt"), null);
  assert.equal(db.getFile(projectId, "renamed.txt")?.content, "hello");

  const undoRename = await rollback.rollbackFileOperation({
    userId,
    projectId,
    operationId: renamed.operationId,
    confirmRollback: true,
    expectedCurrentFingerprint: renamed.currentVersion,
  });
  assert.equal(undoRename.success, true);
  assert.equal(db.getFile(projectId, "renamed.txt"), null);
  assert.equal(db.getFile(projectId, "test.txt")?.content, "hello");

  // 5. Create directory -> Undo removes empty directory
  const createdDir = await service.createProjectFileOp({
    userId,
    projectId,
    path: "components",
    content: "",
    type: "dir",
    confirmMutation: true,
  });
  assert.equal(createdDir.success, true);
  assert.equal(db.getOp(createdDir.operationId).canRollback, true);
  assert.ok(db.getProject(projectId).fileTree.some((n) => n.path === "components"));

  const undoDir = await rollback.rollbackFileOperation({
    userId,
    projectId,
    operationId: createdDir.operationId,
    confirmRollback: true,
  });
  assert.equal(undoDir.success, true);
  assert.ok(!db.getProject(projectId).fileTree.some((n) => n.path === "components"));

  // 5b. Create non-empty directory -> Undo refuses safely
  const nonEmptyDir = await service.createProjectFileOp({
    userId,
    projectId,
    path: "utils",
    content: "",
    type: "dir",
    confirmMutation: true,
  });
  await service.createProjectFileOp({
    userId,
    projectId,
    path: "utils/helper.ts",
    content: "export const x = 1;",
    type: "file",
    confirmMutation: true,
  });
  await assert.rejects(
    () =>
      rollback.rollbackFileOperation({
        userId,
        projectId,
        operationId: nonEmptyDir.operationId,
        confirmRollback: true,
      }),
    (err) => err.code === "VERSION_CONFLICT" && /not empty/i.test(err.message)
  );

  // 6. External modification conflict detection
  const editForConflict = await service.editProjectFileOp({
    userId,
    projectId,
    path: "test.txt",
    content: "version 2",
    confirmMutation: true,
  });
  // Simulate newer modification
  db.seedFile(projectId, "test.txt", "version 3 from elsewhere");

  await assert.rejects(
    () =>
      rollback.rollbackFileOperation({
        userId,
        projectId,
        operationId: editForConflict.operationId,
        confirmRollback: true,
        expectedCurrentFingerprint: editForConflict.currentVersion,
      }),
    (err) => err.code === "VERSION_CONFLICT"
  );
  // Newer content must remain untouched!
  assert.equal(db.getFile(projectId, "test.txt")?.content, "version 3 from elsewhere");
});

test("LOCAL project: create/edit/delete/rename/create_directory + safe Undo + conflict detection", async () => {
  const projectId = "22222222-2222-4222-8222-222222222222";
  const mock = createMockDirectoryHandle("local-demo");
  mock.files.set("test.txt", "initial");

  // Provide DOMException in Node if missing
  if (typeof globalThis.DOMException === "undefined") {
    globalThis.DOMException = class DOMException extends Error {
      constructor(message, name) {
        super(message);
        this.name = name;
      }
    };
  }

  const loader = createTsLoader({ "server-only": {} });
  const localStore = loader.load("src/lib/local-file-store.ts");
  const { LocalFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/local-file-operations.ts"
  );
  const { executeLocalUndo } = loader.load(
    "src/lib/agent/tools/client/file-operation-notifications.ts"
  );

  localStore.setLocalProjectHandle(projectId, mock.handle);
  const adapter = new LocalFileOperationAdapter(projectId);

  // 1. Create file -> Undo removes file
  const createRes = await adapter.createFile("created-by-patch.txt", "abc");
  assert.equal(createRes.success, true);
  assert.equal(mock.files.get("created-by-patch.txt"), "abc");

  const undoCreate = await executeLocalUndo(projectId, {
    operation: "create_file",
    path: "created-by-patch.txt",
    expectedCurrentFingerprint: createRes.currentVersion,
  });
  assert.equal(undoCreate.success, true);
  assert.equal(mock.files.has("created-by-patch.txt"), false);

  // 2. Edit file -> Undo restores previous content
  const editRes = await adapter.editFile("test.txt", "modified");
  assert.equal(editRes.success, true);
  assert.equal(mock.files.get("test.txt"), "modified");

  const undoEdit = await executeLocalUndo(projectId, {
    operation: "edit_file",
    path: "test.txt",
    previousContent: "initial",
    previousFingerprint: editRes.previousVersion,
    expectedCurrentFingerprint: editRes.currentVersion,
  });
  assert.equal(undoEdit.success, true);
  assert.equal(mock.files.get("test.txt"), "initial");

  // 3. Delete file -> Undo restores file with original content
  const delRes = await adapter.deleteFile("test.txt", { type: "file" });
  assert.equal(delRes.success, true);
  assert.equal(mock.files.has("test.txt"), false);

  const undoDel = await executeLocalUndo(projectId, {
    operation: "delete_file",
    path: "test.txt",
    previousContent: delRes.data.previousContent,
    previousFingerprint: delRes.previousVersion,
  });
  assert.equal(undoDel.success, true);
  assert.equal(mock.files.get("test.txt"), "initial");

  // 4. Rename file -> Undo restores original name
  const renameRes = await adapter.renameFile("test.txt", "new-name.txt", {
    type: "file",
  });
  assert.equal(renameRes.success, true);
  assert.equal(mock.files.has("test.txt"), false);
  assert.equal(mock.files.get("new-name.txt"), "initial");

  const undoRename = await executeLocalUndo(projectId, {
    operation: "rename_file",
    path: "test.txt",
    newPath: "new-name.txt",
    expectedCurrentFingerprint: renameRes.currentVersion,
  });
  assert.equal(undoRename.success, true);
  assert.equal(mock.files.has("new-name.txt"), false);
  assert.equal(mock.files.get("test.txt"), "initial");

  // 5. Create empty directory -> Undo removes it
  const dirRes = await adapter.createDirectory("components");
  assert.equal(dirRes.success, true);
  assert.equal(mock.dirs.has("components"), true);

  const undoDir = await executeLocalUndo(projectId, {
    operation: "create_directory",
    path: "components",
  });
  assert.equal(undoDir.success, true);
  assert.equal(mock.dirs.has("components"), false);

  // 5b. Non-empty directory -> Undo refuses safely
  await adapter.createDirectory("nonempty");
  mock.files.set("nonempty/keep.txt", "keep");
  const undoNonEmpty = await executeLocalUndo(projectId, {
    operation: "create_directory",
    path: "nonempty",
  });
  assert.equal(undoNonEmpty.success, false);
  assert.equal(undoNonEmpty.code, "VERSION_CONFLICT");
  assert.equal(mock.dirs.has("nonempty"), true);

  // 6. External modification conflict detection
  const edit2 = await adapter.editFile("test.txt", "v2");
  mock.files.set("test.txt", "external v3");
  const conflictUndo = await executeLocalUndo(projectId, {
    operation: "edit_file",
    path: "test.txt",
    previousContent: "initial",
    previousFingerprint: edit2.previousVersion,
    expectedCurrentFingerprint: edit2.currentVersion,
  });
  assert.equal(conflictUndo.success, false);
  assert.equal(conflictUndo.code, "VERSION_CONFLICT");
  assert.equal(mock.files.get("test.txt"), "external v3");

  // 7. Sensitive file blocked
  const sensitiveUndo = await executeLocalUndo(projectId, {
    operation: "edit_file",
    path: ".env",
    previousContent: "SECRET=1",
  });
  assert.equal(sensitiveUndo.success, false);
  assert.equal(sensitiveUndo.code, "SENSITIVE_FILE_BLOCKED");
});
