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

/**
 * Creates a mutable in-memory FileSystemDirectoryHandle mock that supports
 * external file/directory creation, modification, deletion, rename, and
 * simulated permission revocation.
 */
function createMockDirectoryHandle(name, initialFiles = {}) {
  let permissionState = "granted";
  let throwOnValues = null;
  const files = new Map(Object.entries(initialFiles));

  const makeFileObj = (fileName, content) => ({
    name: fileName,
    size: Buffer.byteLength(content, "utf8"),
    text: async () => content,
    slice: (start = 0, end = content.length) => ({
      arrayBuffer: async () => {
        const buf = Buffer.from(content, "utf8").subarray(start, end);
        return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      },
    }),
  });

  const makeDirHandle = (prefix, dirName) => ({
    kind: "directory",
    name: dirName,
    queryPermission: async () => permissionState,
    requestPermission: async () => permissionState,
    async *values() {
      if (throwOnValues) throw throwOnValues;
      if (permissionState !== "granted") {
        throw new DOMException("Permission denied", "NotAllowedError");
      }
      const seenDirs = new Set();
      for (const filePath of files.keys()) {
        if (prefix && !filePath.startsWith(`${prefix}/`)) continue;
        const rest = prefix ? filePath.slice(prefix.length + 1) : filePath;
        if (!rest) continue;
        const slashIdx = rest.indexOf("/");
        if (slashIdx === -1) {
          yield { kind: "file", name: rest };
        } else {
          const childDir = rest.slice(0, slashIdx);
          if (!seenDirs.has(childDir)) {
            seenDirs.add(childDir);
            yield makeDirHandle(
              prefix ? `${prefix}/${childDir}` : childDir,
              childDir
            );
          }
        }
      }
    },
    getDirectoryHandle: async (childName) => {
      if (permissionState !== "granted") {
        throw new DOMException("Permission denied", "NotAllowedError");
      }
      const nextPrefix = prefix ? `${prefix}/${childName}` : childName;
      const exists = Array.from(files.keys()).some((p) =>
        p.startsWith(`${nextPrefix}/`)
      );
      if (!exists) {
        throw new DOMException(`Directory "${childName}" not found`, "NotFoundError");
      }
      return makeDirHandle(nextPrefix, childName);
    },
    getFileHandle: async (fileName) => {
      if (permissionState !== "granted") {
        throw new DOMException("Permission denied", "NotAllowedError");
      }
      const fullPath = prefix ? `${prefix}/${fileName}` : fileName;
      if (!files.has(fullPath)) {
        throw new DOMException(`File "${fileName}" not found`, "NotFoundError");
      }
      const content = files.get(fullPath);
      return {
        kind: "file",
        name: fileName,
        getFile: async () => makeFileObj(fileName, content),
      };
    },
  });

  const root = makeDirHandle("", name);
  return {
    handle: root,
    setFile: (relPath, content) => files.set(relPath, content),
    deleteFile: (relPath) => files.delete(relPath),
    renameFile: (oldPath, newPath) => {
      const content = files.get(oldPath);
      if (content === undefined) return;
      files.delete(oldPath);
      files.set(newPath, content);
    },
    setPermission: (state) => {
      permissionState = state;
    },
    setThrowOnValues: (err) => {
      throwOnValues = err;
    },
  };
}

function createInMemoryPrisma() {
  const projects = [];
  const projectFiles = [];

  const matchesWhere = (row, where) => {
    if (!where) return true;
    for (const [key, val] of Object.entries(where)) {
      if (val === undefined) continue;
      if (row[key] !== val) return false;
    }
    return true;
  };

  return {
    _projects: projects,
    _projectFiles: projectFiles,
    project: {
      findFirst: async ({ where }) => {
        const found = projects.find((p) => matchesWhere(p, where));
        return found ? { ...found, githubInstallation: null } : null;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const p of projects) {
          if (matchesWhere(p, where)) {
            Object.assign(p, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    projectFile: {
      findMany: async ({ where }) => {
        return projectFiles
          .filter((f) => matchesWhere(f, where))
          .map((f) => ({ ...f }))
          .sort((a, b) => a.path.localeCompare(b.path));
      },
    },
  };
}

test("Local refresh detects externally created, deleted, renamed, and modified files while filtering secrets", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const localStore = loader.load("src/lib/local-file-store.ts");
  const { LocalFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/local-file-operations.ts"
  );
  const { diffFileTrees } = loader.load("src/lib/projects/explorer-sync.ts");

  const projectId = "11111111-1111-4111-8111-111111111111";
  const mockFs = createMockDirectoryHandle("my-local-app", {
    "package.json": '{"name":"my-local-app"}',
    "src/index.ts": "console.log('v1');",
    "src/old.ts": "export const oldVal = 1;",
    "src/remove-me.ts": "export const bye = true;",
    ".env": "SECRET=should-never-appear",
    "node_modules/pkg/index.js": "ignored",
  });

  localStore.setLocalProjectHandle(projectId, mockFs.handle);
  const adapter = new LocalFileOperationAdapter(projectId);

  const initial = await adapter.readDirectory();
  assert.equal(initial.success, true);
  const initialPaths = initial.fileTree.map((n) => n.path);
  assert.ok(initialPaths.includes("package.json"));
  assert.ok(initialPaths.includes("src/index.ts"));
  assert.ok(initialPaths.includes("src/old.ts"));
  assert.ok(initialPaths.includes("src/remove-me.ts"));
  assert.ok(!initialPaths.includes(".env"));
  assert.ok(!initialPaths.some((p) => p.includes("node_modules")));

  // Simulate external disk changes
  mockFs.setFile("src/created-externally.ts", "export const created = true;");
  mockFs.deleteFile("src/remove-me.ts");
  mockFs.renameFile("src/old.ts", "src/renamed.ts");
  mockFs.setFile("src/index.ts", "console.log('v2 updated externally');");

  const refreshed = await adapter.readDirectory();
  assert.equal(refreshed.success, true);
  const refreshedPaths = refreshed.fileTree.map((n) => n.path);
  assert.ok(refreshedPaths.includes("src/created-externally.ts"));
  assert.ok(!refreshedPaths.includes("src/remove-me.ts"));
  assert.ok(!refreshedPaths.includes("src/old.ts"));
  assert.ok(refreshedPaths.includes("src/renamed.ts"));

  const diff = diffFileTrees(initial.fileTree, refreshed.fileTree);
  assert.deepEqual(diff.added, ["src/created-externally.ts", "src/renamed.ts"]);
  assert.deepEqual(diff.deleted, ["src/old.ts", "src/remove-me.ts"]);

  const contentRes = await adapter.readFile("src/index.ts");
  assert.equal(contentRes.success, true);
  assert.equal(contentRes.data.content, "console.log('v2 updated externally');");
});

test("Local refresh handles revoked permission, missing handle, and filesystem errors honestly", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const localStore = loader.load("src/lib/local-file-store.ts");
  const { LocalFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/local-file-operations.ts"
  );

  // Missing handle
  const missingAdapter = new LocalFileOperationAdapter(
    "22222222-2222-4222-8222-222222222222"
  );
  const missingRes = await missingAdapter.readDirectory();
  assert.equal(missingRes.success, false);
  assert.equal(missingRes.error.code, "SOURCE_DISCONNECTED");

  // Revoked permission
  const revokedId = "33333333-3333-4333-8333-333333333333";
  const mockFs = createMockDirectoryHandle("perm-app", {
    "README.md": "# hello",
  });
  localStore.setLocalProjectHandle(revokedId, mockFs.handle);
  mockFs.setPermission("denied");
  const revokedRes = await localStore.refreshLocalProjectTree(revokedId);
  assert.equal(revokedRes.status, "needs_reconnect");
  assert.equal(revokedRes.reason, "permission_revoked");

  // Inaccessible folder (NotFoundError)
  mockFs.setPermission("granted");
  mockFs.setThrowOnValues(new DOMException("Folder moved", "NotFoundError"));
  const errorRes = await localStore.refreshLocalProjectTree(revokedId);
  assert.equal(errorRes.status, "error");
  assert.match(errorRes.error, /no longer accessible/i);
});

test("Created project refresh reconciles newly created, deleted, and renamed DB files and preserves empty dirs", async () => {
  const prisma = createInMemoryPrisma();
  const userId = "user-1";
  const projectId = "44444444-4444-4444-8444-444444444444";

  prisma._projects.push({
    id: projectId,
    userId,
    name: "DB App",
    description: null,
    source: "CREATED",
    template: "nextjs",
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/app.ts", name: "app.ts", type: "file", size: 10 },
      { path: "src/stale.ts", name: "stale.ts", type: "file", size: 5 },
      { path: "src/old-name.ts", name: "old-name.ts", type: "file", size: 8 },
      { path: "empty-folder", name: "empty-folder", type: "dir" },
    ],
    configFiles: [],
    languages: {},
    framework: "Next.js",
    primaryLanguage: "TypeScript",
    packageManager: "npm",
    codebaseOverview: null,
    defaultBranch: null,
    selectedBranch: null,
    localFolderName: null,
    repoOwner: null,
    repoName: null,
    repoUrl: null,
    repoVisibility: null,
    githubRepoId: null,
    githubInstallationId: null,
    lastOpenedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  // Authoritative project_files rows: stale.ts deleted, old-name.ts renamed to new-name.ts, new/created.ts added
  prisma._projectFiles.push(
    { projectId, path: "src/app.ts", size: 42, updatedAt: new Date() },
    { projectId, path: "src/new-name.ts", size: 8, updatedAt: new Date() },
    { projectId, path: "src/new/created.ts", size: 15, updatedAt: new Date() },
    { projectId, path: ".env", size: 20, updatedAt: new Date() }
  );

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma },
  });
  const { CreatedProjectAdapter } = loader.load(
    "src/lib/projects/adapters/created-project.adapter.ts"
  );
  const { CreatedFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/created-file-operations.ts"
  );

  const adapter = new CreatedProjectAdapter();
  const structure = await adapter.refreshStructure(projectId, { userId });
  const paths = structure.fileTree.map((n) => n.path);

  assert.ok(paths.includes("src/app.ts"));
  assert.ok(paths.includes("src/new-name.ts"));
  assert.ok(paths.includes("src/new"));
  assert.ok(paths.includes("src/new/created.ts"));
  assert.ok(paths.includes("empty-folder"));
  assert.ok(!paths.includes("src/stale.ts"));
  assert.ok(!paths.includes("src/old-name.ts"));
  assert.ok(!paths.includes(".env"));

  // Updated size reflected
  const appNode = structure.fileTree.find((n) => n.path === "src/app.ts");
  assert.equal(appNode.size, 42);

  // Also persists synchronized tree back to Project.fileTree
  assert.deepEqual(
    prisma._projects[0].fileTree.map((n) => n.path),
    paths
  );

  // CreatedFileOperationAdapter.readDirectory also uses authoritative reconciliation
  const fileOpAdapter = new CreatedFileOperationAdapter(prisma._projects[0]);
  const dirRes = await fileOpAdapter.readDirectory();
  assert.equal(dirRes.success, true);
  assert.deepEqual(
    dirRes.fileTree.map((n) => n.path),
    paths
  );
});

test("Refresh never duplicates entries, preserves expanded dirs, and rejects stale concurrent responses", () => {
  const loader = createTsLoader({ "server-only": {} });
  const {
    normalizeExplorerTree,
    pruneExpandedDirs,
    shouldApplyRefreshResponse,
  } = loader.load("src/lib/projects/explorer-sync.ts");

  const { fileTree } = normalizeExplorerTree([
    { path: "src", name: "src", type: "dir" },
    { path: "src", name: "src", type: "dir" },
    { path: "src/index.ts", name: "index.ts", type: "file", size: 12 },
    { path: "src/index.ts", name: "index.ts", type: "file", size: 20 },
    { path: "src/utils/helper.ts", name: "helper.ts", type: "file", size: 5 },
  ]);

  const paths = fileTree.map((n) => n.path);
  assert.equal(paths.length, new Set(paths).size, "No duplicate entries allowed");
  assert.ok(paths.includes("src/utils"));
  assert.equal(fileTree.find((n) => n.path === "src/index.ts").size, 20);

  const pruned = pruneExpandedDirs(
    new Set(["src", "src/utils", "deleted-dir"]),
    fileTree
  );
  assert.deepEqual(Array.from(pruned).sort(), ["src", "src/utils"]);

  // Stale refresh guard
  assert.equal(
    shouldApplyRefreshResponse({
      requestId: 1,
      latestRequestId: 2,
      startedAtMutationSeq: 5,
      currentMutationSeq: 5,
    }),
    false
  );
  assert.equal(
    shouldApplyRefreshResponse({
      requestId: 2,
      latestRequestId: 2,
      startedAtMutationSeq: 5,
      currentMutationSeq: 6,
    }),
    false
  );
  assert.equal(
    shouldApplyRefreshResponse({
      requestId: 2,
      latestRequestId: 2,
      startedAtMutationSeq: 6,
      currentMutationSeq: 6,
    }),
    true
  );
});

test("Refresh protects unsaved editor changes and detects modified/deleted conflicts while updating clean tabs", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { evaluateOpenTabRefresh } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const result = evaluateOpenTabRefresh({
    openTabs: ["clean.ts", "dirty-mod.ts", "dirty-del.ts", "clean-del.ts"],
    fileCache: {
      "clean.ts": { path: "clean.ts", content: "old", size: 3, isBinary: false, truncated: false },
      "dirty-mod.ts": { path: "dirty-mod.ts", content: "base", size: 4, isBinary: false, truncated: false },
      "dirty-del.ts": { path: "dirty-del.ts", content: "base", size: 4, isBinary: false, truncated: false },
      "clean-del.ts": { path: "clean-del.ts", content: "gone", size: 4, isBinary: false, truncated: false },
    },
    drafts: {
      "dirty-mod.ts": "my unsaved draft",
      "dirty-del.ts": "my unsaved draft for deleted file",
    },
    fileFingerprints: {
      "clean.ts": "fp-old",
      "dirty-mod.ts": "fp-base",
      "dirty-del.ts": "fp-base",
    },
    refreshedFiles: {
      "clean.ts": {
        status: "ok",
        file: { path: "clean.ts", content: "new remote", size: 10, isBinary: false, truncated: false },
        fingerprint: "fp-new",
      },
      "dirty-mod.ts": {
        status: "ok",
        file: { path: "dirty-mod.ts", content: "remote edit", size: 11, isBinary: false, truncated: false },
        fingerprint: "fp-remote",
      },
      "dirty-del.ts": { status: "deleted" },
      "clean-del.ts": { status: "deleted" },
    },
  });

  // Clean modified tab updates silently
  assert.equal(result.updatedCache["clean.ts"].content, "new remote");
  assert.equal(result.updatedFingerprints["clean.ts"], "fp-new");
  assert.deepEqual(result.changedCleanTabs, ["clean.ts"]);

  // Clean deleted tab is flagged for clean closure
  assert.deepEqual(result.deletedCleanTabs, ["clean-del.ts"]);

  // Dirty modified tab is NOT overwritten and raises a conflict
  assert.equal(result.updatedCache["dirty-mod.ts"].content, "base");
  assert.equal(result.updatedFingerprints["dirty-mod.ts"], "fp-base");
  assert.equal(result.conflicts["dirty-mod.ts"].kind, "modified");
  assert.equal(result.conflicts["dirty-mod.ts"].latestFile.content, "remote edit");

  // Dirty deleted tab is NOT dropped and raises a deleted conflict
  assert.equal(result.conflicts["dirty-del.ts"].kind, "deleted");
});

test("LocalProjectAdapter.refreshStructure rejects server-side refresh honestly", async () => {
  const prisma = createInMemoryPrisma();
  const projectId = "55555555-5555-4555-8555-555555555555";
  prisma._projects.push({
    id: projectId,
    userId: "user-1",
    name: "Local",
    source: "LOCAL",
    fileTree: [],
    configFiles: [],
    languages: {},
    localFolderName: "local-app",
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma },
  });
  const { LocalProjectAdapter } = loader.load(
    "src/lib/projects/adapters/local-project.adapter.ts"
  );
  const adapter = new LocalProjectAdapter();

  await assert.rejects(
    () => adapter.refreshStructure(projectId, { userId: "user-1" }),
    (err) => err.code === "LOCAL_REFRESH_BROWSER_ONLY" && err.status === 400
  );
});
