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

class MockGitHubApiError extends Error {
  constructor(message, status, code = "GITHUB_API_ERROR") {
    super(message);
    this.name = "GitHubApiError";
    this.status = status;
    this.code = code;
  }
}

function createInMemoryPrisma() {
  const projects = [];
  const projectFiles = [];
  const installations = [];
  const scans = [];
  let seq = 1;
  const uuid = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

  const attachInst = (project, include) => {
    if (!project) return null;
    if (!include?.githubInstallation) return { ...project };
    const inst =
      installations.find((i) => i.id === project.githubInstallationId) ?? null;
    return { ...project, githubInstallation: inst };
  };

  const matchesWhere = (row, where) => {
    if (!where) return true;
    for (const [key, val] of Object.entries(where)) {
      if (val === undefined) continue;
      if (key === "status" && val && typeof val === "object" && "in" in val) {
        if (!val.in.includes(row.status)) return false;
      } else if (row[key] !== val) {
        return false;
      }
    }
    return true;
  };

  return {
    _state: { projects, projectFiles, installations, scans },
    seedProject(data) {
      const now = new Date();
      const row = {
        id: data.id ?? uuid(seq++),
        userId: data.userId,
        name: data.name ?? "Demo Project",
        description: data.description ?? null,
        source: data.source,
        githubRepoId: data.githubRepoId ?? null,
        repoOwner: data.repoOwner ?? null,
        repoName: data.repoName ?? null,
        repoUrl: data.repoUrl ?? null,
        repoVisibility: data.repoVisibility ?? null,
        defaultBranch: data.defaultBranch ?? null,
        selectedBranch: data.selectedBranch ?? null,
        githubInstallationId: data.githubInstallationId ?? null,
        primaryLanguage: data.primaryLanguage ?? null,
        languages: data.languages ?? null,
        framework: data.framework ?? null,
        packageManager: data.packageManager ?? null,
        template: data.template ?? null,
        localFolderName: data.localFolderName ?? null,
        configFiles: data.configFiles ?? null,
        fileTree: data.fileTree ?? [],
        codebaseOverview: data.codebaseOverview ?? null,
        lastOpenedAt: now,
        createdAt: now,
        updatedAt: now,
      };
      projects.push(row);
      return row;
    },
    seedFile(projectId, filePath, content) {
      const row = {
        id: uuid(seq++),
        projectId,
        path: filePath,
        content,
        size: Buffer.byteLength(content, "utf8"),
      };
      projectFiles.push(row);
      return row;
    },
    seedInstallation(data) {
      const now = new Date();
      const row = {
        id: data.id ?? uuid(seq++),
        userId: data.userId,
        installationId: BigInt(data.installationId ?? 54321),
        accountLogin: data.accountLogin ?? "acme",
        accountType: "Organization",
        accountAvatarUrl: null,
        repositorySelection: "selected",
        permissions: { contents: "read", metadata: "read" },
        createdAt: now,
        updatedAt: now,
      };
      installations.push(row);
      return row;
    },
    project: {
      async findFirst({ where, include }) {
        const found = projects.find((p) => matchesWhere(p, where));
        return attachInst(found, include);
      },
      async update({ where, data, include }) {
        const idx = projects.findIndex((p) => p.id === where.id);
        if (idx === -1) throw new Error("Project not found");
        projects[idx] = { ...projects[idx], ...data, updatedAt: new Date() };
        return attachInst(projects[idx], include);
      },
      async updateMany({ where, data }) {
        let count = 0;
        for (let i = 0; i < projects.length; i++) {
          if (matchesWhere(projects[i], where)) {
            projects[i] = { ...projects[i], ...data, updatedAt: new Date() };
            count += 1;
          }
        }
        return { count };
      },
    },
    projectFile: {
      async findMany({ where }) {
        return projectFiles.filter((f) => f.projectId === where.projectId);
      },
    },
    projectScan: {
      async findFirst({ where }) {
        const matches = scans.filter((s) => matchesWhere(s, where));
        return matches.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
      },
      async findMany({ where, take }) {
        return scans
          .filter((s) => matchesWhere(s, where))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, take ?? 20);
      },
      async create({ data }) {
        const now = new Date();
        const row = {
          id: uuid(seq++),
          completeness: "METADATA_ONLY",
          stage: null,
          sourceRevision: null,
          contentHash: null,
          fileCount: 0,
          analyzedFileCount: 0,
          warningCount: 0,
          errorMessage: null,
          intelligence: null,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        scans.push(row);
        return row;
      },
      async update({ where, data }) {
        const idx = scans.findIndex((s) => s.id === where.id);
        if (idx === -1) throw new Error("Scan not found");
        scans[idx] = { ...scans[idx], ...data, updatedAt: new Date() };
        return scans[idx];
      },
      async delete({ where }) {
        const idx = scans.findIndex((s) => s.id === where.id);
        if (idx !== -1) scans.splice(idx, 1);
      },
    },
  };
}

function loadSyncStack(prismaMock, githubOverrides = {}, sessionUser = { id: "user-1" }) {
  const githubCalls = [];
  const githubMock = {
    GitHubApiError: MockGitHubApiError,
    MAX_TREE_ENTRIES: 500,
    async getGitHubRepositoryTreeSnapshot(params) {
      githubCalls.push({ fn: "tree", ...params });
      if (githubOverrides.getGitHubRepositoryTreeSnapshot) {
        return githubOverrides.getGitHubRepositoryTreeSnapshot(params);
      }
      return { commitSha: "sha-default", truncated: false, entries: [] };
    },
    async getGitHubFileContent(params) {
      githubCalls.push({ fn: "file", ...params });
      if (githubOverrides.getGitHubFileContent) {
        return githubOverrides.getGitHubFileContent(params);
      }
      return {
        path: params.path,
        content: "",
        size: 0,
        sha: "blob-sha",
        isBinary: false,
        truncated: false,
      };
    },
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: prismaMock },
    "@/lib/github-app": githubMock,
    "@/lib/session": {
      getServerSession: async () =>
        sessionUser ? { user: sessionUser } : null,
    },
    "@/lib/project-templates": {
      getTemplateFileContent: () => null,
      getProjectTemplate: () => null,
    },
  });

  return {
    githubCalls,
    syncMod: loader.load("src/lib/projects/github-tree-sync.ts"),
    scanService: loader.load("src/lib/codebase/scan-service.ts"),
    syncRoute: loader.load("src/app/api/projects/[projectId]/sync/route.ts"),
  };
}

test("1-3. successful sync, newly committed files appear, and selected branch is used", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1", installationId: 777 });
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "patch-repo",
    repoOwner: "neelabh",
    repoName: "patch-repo",
    defaultBranch: "main",
    selectedBranch: "feature/sync-fix",
    githubInstallationId: inst.id,
    fileTree: [
      { path: "README.md", name: "README.md", type: "file", size: 120 },
    ],
  });

  const stack = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot(params) {
      assert.equal(params.installationId, BigInt(777));
      assert.equal(params.owner, "neelabh");
      assert.equal(params.repo, "patch-repo");
      assert.equal(params.branch, "feature/sync-fix");
      return {
        commitSha: "commit-new-1",
        truncated: false,
        entries: [
          { path: "README.md", type: "file", size: 120 },
          { path: "src", type: "dir" },
          { path: "src/new-feature.ts", type: "file", size: 245 },
        ],
      };
    },
  });

  const result = await stack.syncMod.syncGitHubProjectFileTree("user-1", proj.id);

  assert.equal(result.branch, "feature/sync-fix");
  assert.equal(result.commitSha, "commit-new-1");
  assert.equal(result.truncated, false);
  assert.equal(result.completeness, "complete");
  assert.equal(result.totalFiles, 2);
  assert.equal(result.totalDirs, 1);
  assert.ok(result.fileTree.some((n) => n.path === "src/new-feature.ts"));

  const stored = prismaMock._state.projects.find((p) => p.id === proj.id);
  assert.equal(stored.fileTree.length, 3);
  assert.ok(stored.fileTree.some((n) => n.path === "src/new-feature.ts"));
});

test("4. failed API request preserves the previous stored tree", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const originalTree = [
    { path: "package.json", name: "package.json", type: "file", size: 80 },
    { path: "src/app.ts", name: "app.ts", type: "file", size: 300 },
  ];
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "stable-repo",
    repoOwner: "acme",
    repoName: "stable-repo",
    selectedBranch: "main",
    githubInstallationId: inst.id,
    fileTree: originalTree,
  });

  const stack = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      throw new MockGitHubApiError("GitHub API rate limit reached.", 429, "GITHUB_RATE_LIMITED");
    },
  });

  await assert.rejects(
    () => stack.syncMod.syncGitHubProjectFileTree("user-1", proj.id),
    /rate limit/i
  );

  const stored = prismaMock._state.projects.find((p) => p.id === proj.id);
  assert.deepEqual(stored.fileTree, originalTree);
});

test("5. respects GitHub API truncation and MAX_TREE_ENTRIES limit honestly", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "big-repo",
    repoOwner: "acme",
    repoName: "big-repo",
    selectedBranch: "develop",
    githubInstallationId: inst.id,
    fileTree: [],
  });

  // Case A: GitHub API itself sets truncated: true
  const stackApiTruncated = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "sha-api-trunc",
        truncated: true,
        entries: [{ path: "src/a.ts", type: "file", size: 10 }],
      };
    },
  });
  const resA = await stackApiTruncated.syncMod.syncGitHubProjectFileTree("user-1", proj.id);
  assert.equal(resA.truncated, true);
  assert.equal(resA.apiTruncated, true);
  assert.equal(resA.limitTruncated, false);
  assert.equal(resA.completeness, "truncated");

  // Case B: Exceeds MAX_TREE_ENTRIES (500)
  const manyEntries = Array.from({ length: 550 }, (_, i) => ({
    path: `src/file-${i}.ts`,
    type: "file",
    size: 20,
  }));
  const stackLimitTruncated = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "sha-limit-trunc",
        truncated: false,
        entries: manyEntries,
      };
    },
  });
  const resB = await stackLimitTruncated.syncMod.syncGitHubProjectFileTree("user-1", proj.id);
  assert.equal(resB.truncated, true);
  assert.equal(resB.apiTruncated, false);
  assert.equal(resB.limitTruncated, true);
  assert.equal(resB.completeness, "truncated");
  assert.equal(resB.totalEntries, 550);
  assert.equal(resB.storedEntries, 500);
  assert.equal(resB.fileTree.length, 500);
});

test("6. sensitive-file filtering excludes secrets while keeping .env.example", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "sec-repo",
    repoOwner: "acme",
    repoName: "sec-repo",
    selectedBranch: "main",
    githubInstallationId: inst.id,
    fileTree: [],
  });

  const stack = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "sha-sec",
        truncated: false,
        entries: [
          { path: "src/index.ts", type: "file", size: 50 },
          { path: ".env", type: "file", size: 100 },
          { path: ".env.local", type: "file", size: 100 },
          { path: ".env.example", type: "file", size: 40 },
          { path: "keys/private.pem", type: "file", size: 900 },
          { path: ".ssh/id_rsa", type: "file", size: 1600 },
          { path: "credentials.json", type: "file", size: 200 },
          { path: "../escape.txt", type: "file", size: 10 },
        ],
      };
    },
  });

  const res = await stack.syncMod.syncGitHubProjectFileTree("user-1", proj.id);
  const paths = res.fileTree.map((n) => n.path);

  assert.ok(paths.includes("src/index.ts"));
  assert.ok(paths.includes(".env.example"));
  assert.ok(!paths.includes(".env"));
  assert.ok(!paths.includes(".env.local"));
  assert.ok(!paths.includes("keys/private.pem"));
  assert.ok(!paths.includes(".ssh/id_rsa"));
  assert.ok(!paths.includes("credentials.json"));
  assert.ok(!paths.includes("../escape.txt"));
  assert.equal(res.filteredSensitiveCount, 5);
});

test("7. ownership enforcement and route authentication / input validation", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "owned-repo",
    repoOwner: "acme",
    repoName: "owned-repo",
    selectedBranch: "main",
    githubInstallationId: inst.id,
    fileTree: [{ path: "old.ts", name: "old.ts", type: "file", size: 10 }],
  });

  // Unauthenticated route request -> 401
  const unauthStack = loadSyncStack(prismaMock, {}, null);
  const unauthRes = await unauthStack.syncRoute.POST(
    new Request(`http://localhost/api/projects/${proj.id}/sync`, { method: "POST" }),
    { params: Promise.resolve({ projectId: proj.id }) }
  );
  assert.equal(unauthRes.status, 401);

  // Other user -> 404 (ownership enforced)
  const otherUserStack = loadSyncStack(prismaMock, {}, { id: "user-2" });
  const otherRes = await otherUserStack.syncRoute.POST(
    new Request(`http://localhost/api/projects/${proj.id}/sync`, { method: "POST" }),
    { params: Promise.resolve({ projectId: proj.id }) }
  );
  assert.equal(otherRes.status, 404);
  assert.equal(otherUserStack.githubCalls.length, 0);

  // Invalid mutation/branch-override body -> 400
  const ownerStack = loadSyncStack(prismaMock, {}, { id: "user-1" });
  const badBodyRes = await ownerStack.syncRoute.POST(
    new Request(`http://localhost/api/projects/${proj.id}/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branch: "evil-branch", mutate: true }),
    }),
    { params: Promise.resolve({ projectId: proj.id }) }
  );
  assert.equal(badBodyRes.status, 400);
  assert.equal(ownerStack.githubCalls.length, 0);
});

test("8. Stage 2 scanner syncs Project.fileTree safely and skips overwrite if branch changed mid-scan", async () => {
  const prismaMock = createInMemoryPrisma();
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const initialTree = [
    { path: "initial.ts", name: "initial.ts", type: "file", size: 10 },
  ];
  const proj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "scan-sync-repo",
    repoOwner: "acme",
    repoName: "scan-sync-repo",
    selectedBranch: "main",
    githubInstallationId: inst.id,
    fileTree: initialTree,
  });

  // 8a. Normal scan updates Project.fileTree with fresh snapshot
  const stackNormal = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "rev-1",
        truncated: false,
        entries: [
          { path: "package.json", type: "file", size: 50, sha: "s1" },
          { path: "src/index.ts", type: "file", size: 40, sha: "s2" },
          { path: ".env", type: "file", size: 30, sha: "s3" },
        ],
      };
    },
    async getGitHubFileContent({ path: p }) {
      return {
        path: p,
        content: p === "package.json" ? '{"name":"scan-sync"}' : "export const ok = true;\n",
        size: 30,
        sha: "s1",
        isBinary: false,
        truncated: false,
      };
    },
  });

  const scan1 = await stackNormal.scanService.startProjectScan("user-1", proj.id);
  assert.equal(scan1.scan.sourceRevision, "rev-1");
  const afterScan1 = prismaMock._state.projects.find((p) => p.id === proj.id);
  assert.deepEqual(
    afterScan1.fileTree.map((n) => n.path),
    ["package.json", "src/index.ts"]
  );

  // 8b. Cached scan reuse keeps Project.fileTree consistent with sourceRevision
  afterScan1.fileTree = [{ path: "stale.ts", name: "stale.ts", type: "file", size: 1 }];
  const scanCached = await stackNormal.scanService.startProjectScan("user-1", proj.id);
  assert.equal(scanCached.reusedCached, true);
  const afterCachedScan = prismaMock._state.projects.find((p) => p.id === proj.id);
  assert.deepEqual(
    afterCachedScan.fileTree.map((n) => n.path),
    ["package.json", "src/index.ts"]
  );

  // 8c. Branch change during file content reading does NOT overwrite the new branch's tree
  const branchTree = [
    { path: "feature-only.ts", name: "feature-only.ts", type: "file", size: 99 },
  ];
  const stackBranchChange = loadSyncStack(prismaMock, {
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "rev-main-2",
        truncated: false,
        entries: [
          { path: "main-only.ts", type: "file", size: 50, sha: "s9" },
        ],
      };
    },
    async getGitHubFileContent({ path: p }) {
      // Simulate user switching branch mid-scan
      const row = prismaMock._state.projects.find((x) => x.id === proj.id);
      row.selectedBranch = "feature/new-branch";
      row.fileTree = branchTree;
      return {
        path: p,
        content: "export const mainOnly = true;\n",
        size: 30,
        sha: "s9",
        isBinary: false,
        truncated: false,
      };
    },
  });

  await stackBranchChange.scanService.startProjectScan("user-1", proj.id, { force: true });
  const afterBranchChange = prismaMock._state.projects.find((p) => p.id === proj.id);
  assert.equal(afterBranchChange.selectedBranch, "feature/new-branch");
  assert.deepEqual(afterBranchChange.fileTree, branchTree);
});

test("9. Local and Created projects are unaffected and rejected by GitHub sync", async () => {
  const prismaMock = createInMemoryPrisma();
  const localProj = prismaMock.seedProject({
    userId: "user-1",
    source: "LOCAL",
    name: "local-app",
    localFolderName: "local-app",
    fileTree: [{ path: "src/main.ts", name: "main.ts", type: "file", size: 42 }],
  });
  const createdProj = prismaMock.seedProject({
    userId: "user-1",
    source: "CREATED",
    name: "starter-app",
    fileTree: [{ path: "package.json", name: "package.json", type: "file", size: 60 }],
  });
  prismaMock.seedFile(createdProj.id, "package.json", '{"name":"starter-app"}');

  const stack = loadSyncStack(prismaMock);

  await assert.rejects(
    () => stack.syncMod.syncGitHubProjectFileTree("user-1", localProj.id),
    /only available for GitHub-backed/i
  );
  await assert.rejects(
    () => stack.syncMod.syncGitHubProjectFileTree("user-1", createdProj.id),
    /only available for GitHub-backed/i
  );
  assert.equal(stack.githubCalls.length, 0);

  // Local and Created scans still work as before
  const localScan = await stack.scanService.startProjectScan("user-1", localProj.id);
  assert.equal(localScan.scan.completeness, "metadata-only");

  const createdScan = await stack.scanService.startProjectScan("user-1", createdProj.id);
  assert.equal(createdScan.scan.status, "completed");
});
