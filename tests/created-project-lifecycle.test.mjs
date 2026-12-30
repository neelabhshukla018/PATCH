import assert from "node:assert/strict";
import crypto from "node:crypto";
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
      return Module.createRequire(filePath)(resolved.specifier);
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
  const executions = new Map();
  let seq = 0;

  const client = {
    async $transaction(fn) {
      return fn(client);
    },
    project: {
      async create({ data }) {
        const now = new Date();
        const row = {
          id: crypto.randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
          githubInstallation: null,
        };
        projects.set(row.id, row);
        return structuredClone(row);
      },
      async findFirst({ where }) {
        const p = projects.get(where.id);
        if (!p) return null;
        if (where.userId && p.userId !== where.userId) return null;
        return structuredClone(p);
      },
      async update({ where, data }) {
        const p = projects.get(where.id);
        if (!p) throw new Error("Project not found");
        Object.assign(p, data, { updatedAt: new Date() });
        return structuredClone(p);
      },
    },
    projectFile: {
      async createMany({ data }) {
        for (const row of data) {
          const key = `${row.projectId}:${row.path}`;
          if (!projectFiles.has(key)) {
            projectFiles.set(key, {
              id: crypto.randomUUID(),
              ...row,
              createdAt: new Date(),
              updatedAt: new Date(),
            });
          }
        }
        return { count: data.length };
      },
      async findMany({ where }) {
        return Array.from(projectFiles.values())
          .filter((f) => f.projectId === where.projectId)
          .sort((a, b) => a.path.localeCompare(b.path))
          .map((f) => structuredClone(f));
      },
    },
    commandExecution: {
      async create({ data }) {
        seq += 1;
        const now = new Date(Date.now() + seq);
        const row = {
          id: crypto.randomUUID(),
          ...data,
          arguments: data.arguments ?? [],
          workingDirectory: data.workingDirectory ?? ".",
          requiresApproval: Boolean(data.requiresApproval),
          approvedAt: data.approvedAt ?? null,
          approvedByUserId: data.approvedByUserId ?? null,
          cancelledAt: data.cancelledAt ?? null,
          cancelledByUserId: data.cancelledByUserId ?? null,
          exitCode: data.exitCode ?? null,
          signal: data.signal ?? null,
          stdout: data.stdout ?? "",
          stderr: data.stderr ?? "",
          stdoutTruncated: Boolean(data.stdoutTruncated),
          stderrTruncated: Boolean(data.stderrTruncated),
          durationMs: data.durationMs ?? null,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          metadata: data.metadata ?? null,
          createdAt: now,
          startedAt: null,
          completedAt: null,
          updatedAt: now,
        };
        executions.set(row.id, row);
        return structuredClone(row);
      },
      async findFirst({ where }) {
        const row = executions.get(where.id);
        if (!row) return null;
        if (where.projectId && row.projectId !== where.projectId) return null;
        if (where.userId && row.userId !== where.userId) return null;
        return structuredClone(row);
      },
      async update({ where, data }) {
        const row = executions.get(where.id);
        if (!row) throw new Error("Execution not found");
        Object.assign(row, data, { updatedAt: new Date() });
        return structuredClone(row);
      },
      async findMany({ where }) {
        return Array.from(executions.values())
          .filter((r) => (!where.projectId || r.projectId === where.projectId))
          .map((r) => structuredClone(r));
      },
      async count({ where }) {
        return Array.from(executions.values()).filter(
          (r) => !where.projectId || r.projectId === where.projectId
        ).length;
      },
    },
  };

  return { client, projects, projectFiles, executions };
}

test("templates: Next.js + TypeScript generates complete valid starter files and escapes special project names", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { getProjectTemplate, getTemplateFileContent, PROJECT_TEMPLATES } =
    loader.load("src/lib/project-templates.ts");

  const nextTpl = getProjectTemplate("nextjs");
  assert.ok(nextTpl);
  assert.equal(nextTpl.templateVersion, "2.1.0");

  const paths = nextTpl.fileTree.map((n) => n.path);
  for (const required of [
    "package.json",
    "tsconfig.json",
    "next.config.ts",
    "next-env.d.ts",
    "postcss.config.mjs",
    "eslint.config.mjs",
    ".gitignore",
    "README.md",
    "src/app/layout.tsx",
    "src/app/page.tsx",
    "src/app/globals.css",
    "public",
  ]) {
    assert.ok(paths.includes(required), `Missing required Next.js entry: ${required}`);
  }

  // Test escaping with quotes and angle brackets
  const trickyName = 'My "Cool" <App> & Demo';
  const pkgRaw = getTemplateFileContent("nextjs", "package.json", trickyName);
  const pkg = JSON.parse(pkgRaw);
  assert.equal(pkg.private, true);
  assert.ok(pkg.scripts.dev);
  assert.ok(pkg.scripts.build);
  assert.ok(pkg.scripts.start);
  assert.ok(pkg.scripts.lint);
  assert.ok(pkg.scripts.typecheck);
  assert.ok(pkg.dependencies.next);
  assert.ok(pkg.dependencies.react);
  assert.ok(pkg.devDependencies["@tailwindcss/postcss"]);
  assert.ok(pkg.devDependencies["eslint-config-next"]);

  const tsconfig = JSON.parse(
    getTemplateFileContent("nextjs", "tsconfig.json", trickyName)
  );
  assert.equal(tsconfig.compilerOptions.strict, true);
  assert.equal(tsconfig.compilerOptions.paths["@/*"][0], "./src/*");

  const page = getTemplateFileContent("nextjs", "src/app/page.tsx", trickyName);
  assert.ok(page.includes("&lt;App&gt;"));
  assert.ok(page.includes("&amp;"));

  // Every file node in every template must return non-null content
  for (const tpl of PROJECT_TEMPLATES) {
    for (const node of tpl.fileTree) {
      if (node.type !== "file") continue;
      const content = getTemplateFileContent(tpl.id, node.path, "demo-app");
      assert.notEqual(content, null, `Template ${tpl.id} missing content for ${node.path}`);
    }
  }
});

test("project creation: atomically persists Next.js project and all ProjectFile rows", async () => {
  const store = createInMemoryPrisma();
  const userId = crypto.randomUUID();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const { createProjectSession, getProjectSession } = loader.load(
    "src/lib/projects/project-service.ts"
  );

  const created = await createProjectSession(userId, {
    source: "created",
    name: "my-nextjs-app",
    description: "Lifecycle test project",
    template: "nextjs",
  });

  assert.equal(created.reused, false);
  const projectId = created.session.id;
  const dbFiles = await store.client.projectFile.findMany({
    where: { projectId },
  });

  assert.ok(dbFiles.some((f) => f.path === "package.json"));
  assert.ok(dbFiles.some((f) => f.path === "src/app/page.tsx"));
  assert.ok(dbFiles.some((f) => f.path === "postcss.config.mjs"));
  assert.ok(dbFiles.some((f) => f.path === "eslint.config.mjs"));
  assert.ok(dbFiles.some((f) => f.path === "next-env.d.ts"));

  // Reopening preserves files & metadata
  const reopened = await getProjectSession(userId, projectId);
  assert.equal(reopened.id, projectId);
  assert.equal(reopened.framework, "Next.js");
  assert.equal(reopened.packageManager, "npm");
});

test("dependency manager: lockfile detection, cache keys, and readiness states", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const dm = loader.load("src/lib/agent/execution/dependency-manager.ts");

  assert.equal(
    dm.detectPackageManagerFromFiles([
      { path: "package.json", content: "{}" },
      { path: "package-lock.json", content: "{}" },
    ]).manager,
    "npm"
  );
  assert.equal(
    dm.detectPackageManagerFromFiles([
      { path: "package.json", content: "{}" },
      { path: "pnpm-lock.yaml", content: "lockfileVersion: 9.0" },
    ]).supported,
    false
  );
  assert.equal(
    dm.detectPackageManagerFromFiles([
      { path: "package.json", content: "{}" },
      { path: "yarn.lock", content: "" },
    ]).supported,
    false
  );

  // Distinct manifests produce distinct cache keys
  const keyA = dm.computeDependencyCacheKey([
    { path: "package.json", content: JSON.stringify({ dependencies: { react: "^19.0.0" } }) },
  ]);
  const keyB = dm.computeDependencyCacheKey([
    { path: "package.json", content: JSON.stringify({ dependencies: { vue: "^3.0.0" } }) },
  ]);
  assert.ok(keyA && keyB && keyA !== keyB);

  // Readiness: legacy unseeded project (fileTree populated, 0 DB files)
  const uninit = await dm.evaluateProjectReadiness({
    files: [],
    treeFileCount: 9,
    packageManagerHint: "npm",
    frameworkHint: "Next.js",
  });
  assert.equal(uninit.status, "not_initialized");
  assert.equal(uninit.initialized, false);

  // Readiness: missing package.json
  const missingPkg = await dm.evaluateProjectReadiness({
    files: [{ path: "README.md", content: "# hi" }],
    treeFileCount: 1,
    packageManagerHint: "npm",
    frameworkHint: "Next.js",
  });
  assert.equal(missingPkg.status, "missing_package_json");

  // Readiness: declared deps not installed yet
  const needsDeps = await dm.evaluateProjectReadiness({
    files: [
      {
        path: "package.json",
        content: JSON.stringify({ dependencies: { "nonexistent-patch-test-pkg": "1.0.0" } }),
      },
    ],
    treeFileCount: 1,
    packageManagerHint: "npm",
    frameworkHint: "Next.js",
  });
  assert.equal(needsDeps.status, "dependencies_not_installed");
  assert.equal(needsDeps.dependenciesInstalled, false);
  assert.equal(needsDeps.writesPersisted, false);
});

test("execution service: reports actionable errors for uninitialized, missing package.json, missing script, and missing deps", async () => {
  const store = createInMemoryPrisma();
  const userId = crypto.randomUUID();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const service = loader.load("src/lib/agent/execution/execution-service.ts");

  // 1. Legacy uninitialized project (fileTree has package.json, ProjectFile is empty)
  const legacyProj = await store.client.project.create({
    data: {
      userId,
      name: "legacy-app",
      source: "CREATED",
      template: "nextjs",
      framework: "Next.js",
      packageManager: "npm",
      fileTree: [{ path: "package.json", name: "package.json", type: "file" }],
    },
  });

  const c1 = await service.createValidatedExecution({
    userId,
    projectId: legacyProj.id,
    command: "npm",
    args: ["run", "build"],
  });
  await service.approveExecution({
    userId,
    projectId: legacyProj.id,
    executionId: c1.execution.id,
  });
  const r1 = await service.executePreparedCommand({
    userId,
    projectId: legacyProj.id,
    executionId: c1.execution.id,
  });
  assert.equal(r1.status, "failed");
  assert.equal(r1.errorCode, "PROJECT_NOT_INITIALIZED");

  // 2. Project with files but missing package.json
  const noPkgProj = await store.client.project.create({
    data: {
      userId,
      name: "no-pkg-app",
      source: "CREATED",
      template: "empty",
      fileTree: [{ path: "README.md", name: "README.md", type: "file" }],
    },
  });
  await store.client.projectFile.createMany({
    data: [{ projectId: noPkgProj.id, path: "README.md", content: "# hi", size: 4 }],
  });

  const c2 = await service.createValidatedExecution({
    userId,
    projectId: noPkgProj.id,
    command: "npm",
    args: ["run", "build"],
  });
  await service.approveExecution({
    userId,
    projectId: noPkgProj.id,
    executionId: c2.execution.id,
  });
  const r2 = await service.executePreparedCommand({
    userId,
    projectId: noPkgProj.id,
    executionId: c2.execution.id,
  });
  assert.equal(r2.status, "failed");
  assert.equal(r2.errorCode, "MISSING_PACKAGE_JSON");

  // 3. Project with valid package.json & dependencies not cached -> DEPENDENCIES_NOT_INSTALLED
  const needsDepsProj = await store.client.project.create({
    data: {
      userId,
      name: "deps-app",
      source: "CREATED",
      template: "nextjs",
      framework: "Next.js",
      packageManager: "npm",
      fileTree: [{ path: "package.json", name: "package.json", type: "file" }],
    },
  });
  await store.client.projectFile.createMany({
    data: [
      {
        projectId: needsDepsProj.id,
        path: "package.json",
        content: JSON.stringify({
          name: "deps-app",
          scripts: { build: "node -e \"console.log('ok')\"" },
          dependencies: { "patch-missing-dep-check": "^1.0.0" },
        }),
        size: 120,
      },
    ],
  });

  const c3 = await service.createValidatedExecution({
    userId,
    projectId: needsDepsProj.id,
    command: "npm",
    args: ["run", "build"],
  });
  await service.approveExecution({
    userId,
    projectId: needsDepsProj.id,
    executionId: c3.execution.id,
  });
  const r3 = await service.executePreparedCommand({
    userId,
    projectId: needsDepsProj.id,
    executionId: c3.execution.id,
  });
  assert.equal(r3.status, "failed");
  assert.equal(r3.errorCode, "DEPENDENCIES_NOT_INSTALLED");

  // 4. Bare npm install requires approval; arbitrary package install remains blocked
  const bareInstall = await service.createValidatedExecution({
    userId,
    projectId: needsDepsProj.id,
    command: "npm",
    args: ["install"],
  });
  assert.equal(bareInstall.canRunImmediately, false);
  assert.equal(bareInstall.execution.status, "awaiting_approval");

  await assert.rejects(
    () =>
      service.createValidatedExecution({
        userId,
        projectId: needsDepsProj.id,
        command: "npm",
        args: ["install", "lodash"],
      }),
    /blocked/i
  );

  // 5. Missing script returns MISSING_SCRIPT
  const c4 = await service.createValidatedExecution({
    userId,
    projectId: needsDepsProj.id,
    command: "npm",
    args: ["run", "does-not-exist"],
  });
  await service.approveExecution({
    userId,
    projectId: needsDepsProj.id,
    executionId: c4.execution.id,
  });
  const r4 = await service.executePreparedCommand({
    userId,
    projectId: needsDepsProj.id,
    executionId: c4.execution.id,
  });
  assert.equal(r4.status, "failed");
  assert.equal(r4.errorCode, "MISSING_SCRIPT");
});

test("workspace materializer: unlinks cached node_modules without deleting the cache directory", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const dm = loader.load("src/lib/agent/execution/dependency-manager.ts");
  const { materializeIsolatedWorkspace } = loader.load(
    "src/lib/agent/execution/workspace-materializer.ts"
  );

  const pkgContent = JSON.stringify({
    name: "cache-link-test",
    dependencies: { "test-cache-only-dep": "1.0.0" },
  });
  const cacheKey = dm.computeDependencyCacheKey([
    { path: "package.json", content: pkgContent },
  ]);
  const { cacheDir, nodeModulesDir, metaPath } =
    await dm.getDependencyCachePaths(cacheKey);

  // Prepare temporary cache entry
  fs.mkdirSync(path.join(nodeModulesDir, "test-cache-only-dep"), {
    recursive: true,
  });
  fs.writeFileSync(
    metaPath,
    JSON.stringify({ cacheKey, status: "installed" }),
    "utf8"
  );

  try {
    const ws = await materializeIsolatedWorkspace([
      { path: "package.json", content: pkgContent },
      { path: "src/index.ts", content: "export const ok = true;\n" },
    ]);

    assert.equal(ws.hasPackageJson, true);
    assert.equal(ws.packageJsonValid, true);
    assert.equal(ws.hasNodeModules, true);
    assert.ok(fs.existsSync(path.join(ws.rootDir, "package.json")));
    assert.ok(fs.existsSync(path.join(ws.rootDir, "src/index.ts")));
    assert.ok(
      fs.existsSync(path.join(ws.rootDir, "node_modules", "test-cache-only-dep"))
    );

    await ws.cleanup();

    // Workspace is removed, cache MUST remain intact!
    assert.equal(fs.existsSync(ws.rootDir), false);
    assert.equal(
      fs.existsSync(path.join(nodeModulesDir, "test-cache-only-dep")),
      true
    );
  } finally {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
});

test("real npm run build: executes build script in materialized workspace with no-dep manifest", async () => {
  const store = createInMemoryPrisma();
  const userId = crypto.randomUUID();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const service = loader.load("src/lib/agent/execution/execution-service.ts");

  const project = await store.client.project.create({
    data: {
      userId,
      name: "real-build-project",
      source: "CREATED",
      template: "nodejs",
      framework: "Node.js",
      packageManager: "npm",
      fileTree: [
        { path: "package.json", name: "package.json", type: "file" },
        { path: "build.mjs", name: "build.mjs", type: "file" },
      ],
    },
  });
  await store.client.projectFile.createMany({
    data: [
      {
        projectId: project.id,
        path: "package.json",
        content: JSON.stringify({
          name: "real-build-project",
          private: true,
          scripts: { build: "node build.mjs" },
        }),
        size: 90,
      },
      {
        projectId: project.id,
        path: "build.mjs",
        content: "console.log('BUILD_OK_PATCH');\n",
        size: 31,
      },
    ],
  });

  const created = await service.createValidatedExecution({
    userId,
    projectId: project.id,
    command: "npm",
    args: ["run", "build"],
  });
  await service.approveExecution({
    userId,
    projectId: project.id,
    executionId: created.execution.id,
  });
  const result = await service.executePreparedCommand({
    userId,
    projectId: project.id,
    executionId: created.execution.id,
  });

  assert.equal(result.status, "completed");
  assert.equal(result.exitCode, 0);
  assert.match(result.stdout, /BUILD_OK_PATCH/);
  assert.equal(result.metadata?.hasPackageJson, true);
  assert.equal(result.metadata?.writesPersisted, false);
});
