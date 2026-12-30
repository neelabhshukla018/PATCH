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

function createInMemoryPrismaForScans() {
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
        installationId: BigInt(data.installationId ?? 12345),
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
        const found = projects.find(
          (p) =>
            (where.id === undefined || p.id === where.id) &&
            (where.userId === undefined || p.userId === where.userId)
        );
        return attachInst(found, include);
      },
    },
    projectFile: {
      async findMany({ where }) {
        return projectFiles.filter((f) => f.projectId === where.projectId);
      },
    },
    projectScan: {
      async findFirst({ where }) {
        const matches = scans.filter((s) => {
          if (where.id !== undefined && s.id !== where.id) return false;
          if (where.projectId !== undefined && s.projectId !== where.projectId)
            return false;
          if (where.userId !== undefined && s.userId !== where.userId)
            return false;
          if (where.sourceRevision !== undefined && s.sourceRevision !== where.sourceRevision)
            return false;
          if (where.scannerVersion !== undefined && s.scannerVersion !== where.scannerVersion)
            return false;
          if (where.status?.in && !where.status.in.includes(s.status))
            return false;
          return true;
        });
        return matches.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
      },
      async findMany({ where, take }) {
        return scans
          .filter(
            (s) =>
              s.projectId === where.projectId &&
              (where.userId === undefined || s.userId === where.userId)
          )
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

const loader = createTsLoader({ "server-only": {} });
const scannerMod = loader.load("src/lib/codebase/scanner.ts");
const securityMod = loader.load("src/lib/codebase/scanner-security.ts");
const inventoryMod = loader.load("src/lib/codebase/file-inventory.ts");
const summarizerMod = loader.load("src/lib/codebase/project-summarizer.ts");

test("1-4. file inventory, directory traversal, sensitive exclusions, and path traversal protection", () => {
  const entries = [
    { path: "src/index.ts", type: "file", size: 120 },
    { path: "src/utils/helper.ts", type: "file", size: 80 },
    { path: "node_modules/pkg/index.js", type: "file", size: 500 },
    { path: ".git/config", type: "file", size: 100 },
    { path: "vendor/lib/a.php", type: "file", size: 200 },
    { path: ".env", type: "file", size: 42 },
    { path: ".env.local", type: "file", size: 42 },
    { path: ".env.example", type: "file", size: 42 },
    { path: "certs/server.pem", type: "file", size: 900 },
    { path: "credentials.json", type: "file", size: 300 },
    { path: "../etc/passwd", type: "file", size: 10 },
    { path: "C:\\Windows\\System32\\config", type: "file", size: 10 },
    { path: "README.md", type: "file", size: 200 },
    { path: "src/index.test.ts", type: "file", size: 150 },
    { path: "public/logo.png", type: "file", size: 2048 },
  ];

  const inv = inventoryMod.buildFileInventory(entries, { maxFiles: 100 });
  const paths = inv.files.map((f) => f.path);

  assert.ok(paths.includes("src/index.ts"));
  assert.ok(paths.includes("src/utils/helper.ts"));
  assert.ok(paths.includes(".env.example"));
  assert.ok(!paths.includes(".env"));
  assert.ok(!paths.includes(".env.local"));
  assert.ok(!paths.includes("certs/server.pem"));
  assert.ok(!paths.includes("credentials.json"));
  assert.ok(!paths.includes("node_modules/pkg/index.js"));
  assert.ok(!paths.includes("vendor/lib/a.php"));
  assert.ok(!paths.includes("../etc/passwd"));
  assert.ok(inv.excludedFilesCount >= 5);
  assert.ok(inv.excludedDirsCount >= 3);
  assert.equal(inv.files.find((f) => f.path === "src/index.test.ts")?.isTest, true);
  assert.equal(inv.files.find((f) => f.path === "README.md")?.isDocumentation, true);
  assert.equal(inv.files.find((f) => f.path === "public/logo.png")?.isAsset, true);
  assert.ok(inv.directoryTree.some((node) => node.name === "src" && node.type === "dir"));
  assert.equal(securityMod.isSensitiveScanFileName("service-account.json"), true);
  assert.equal(securityMod.isSensitiveScanFileName("api-token.txt"), true);
  assert.equal(securityMod.isSensitiveScanFileName(".env.example"), false);
});

test("5-8. binary skipping, language detection, framework detection, and dependency parsing", async () => {
  const files = {
    "package.json": JSON.stringify({
      name: "demo-next",
      packageManager: "pnpm@9.0.0",
      scripts: { dev: "next dev", test: "node --test" },
      dependencies: { next: "15.0.0", react: "19.0.0", prisma: "6.0.0" },
      devDependencies: { typescript: "5.7.0", vitest: "2.0.0", tailwindcss: "4.0.0" },
    }),
    "requirements.txt": "fastapi==0.115.0\nuvicorn>=0.30.0\n# comment\n",
    "Cargo.toml": '[dependencies]\nserde = "1.0"\ntokio = { version = "1.40", features = ["full"] }\n',
    "go.mod": "module example.com/app\n\ngo 1.23\n\nrequire (\n  github.com/gin-gonic/gin v1.10.0\n)\n",
    "next.config.ts": "export default {};\n",
    "prisma/schema.prisma": "model User {\n  id String @id\n}\nmodel Post {\n  id String @id\n}\n",
    "src/app/page.tsx": "export default function Home() { return <main>Hello</main>; }\n",
    "src/app/layout.tsx": "export default function RootLayout({ children }: any) { return children; }\n",
    "src/app/api/health/route.ts": "export async function GET() { return new Response('ok'); }\n",
    "src/lib/binary.dat": "abc\0\0\0def",
    "src/assets/icon.png": "not really png",
  };

  const entries = Object.keys(files).map((p) => ({
    path: p,
    type: "file",
    size: Buffer.byteLength(files[p], "utf8"),
  }));

  const intel = await scannerMod.runCodebaseScan({
    projectId: "proj-1",
    scanId: "scan-1",
    source: "created",
    metadata: {
      projectId: "proj-1",
      name: "Demo Next",
      description: null,
      source: "created",
      storageEnvironment: "database-virtual",
    },
    entries,
    readFileContent: async (p) => ({ path: p, content: files[p] }),
  });

  assert.equal(intel.packageManager, "pnpm");
  assert.ok(intel.technologies.some((t) => t.name === "Next.js" && t.configured));
  assert.ok(intel.technologies.some((t) => t.name === "FastAPI" && t.installedOnly));
  assert.ok(intel.technologies.some((t) => t.name === "Prisma" && t.configured));
  assert.ok(intel.statistics.binaryFilesSkipped >= 1);
  assert.ok(intel.entryPoints.some((e) => e.path === "src/app/page.tsx" && e.kind === "frontend-entry"));
  assert.ok(intel.apiRoutes.some((r) => r.routePath === "/api/health" && r.methods.includes("GET")));
  assert.equal(intel.databaseSchemas[0].models.length, 2);
  assert.equal(summarizerMod.findTestScripts(intel)[0].name, "test");
  assert.ok(intel.dependencies.manifests.some((m) => m.manifestPath === "Cargo.toml"));
  assert.ok(intel.dependencies.manifests.some((m) => m.manifestPath === "go.mod"));
  assert.ok(intel.dependencies.manifests.some((m) => m.manifestPath === "requirements.txt"));
});

test("9-13. AST import parsing, alias resolution, cycle detection, and architecture analysis", async () => {
  const files = {
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        baseUrl: ".",
        paths: { "@/*": ["./src/*"] },
      },
    }),
    "src/lib/a.ts": `import { b } from "@/lib/b";\nimport React from "react";\nexport const a = () => b();\n`,
    "src/lib/b.ts": `import { a } from "./a";\nimport { missing } from "./nope";\nexport const b = () => a();\n`,
    "src/components/Button.tsx": `import * as utils from "@/lib/a";\nexport function Button() { return <button>{String(utils)}</button>; }\n`,
    "src/hooks/useAuth.ts": `export function useAuth() { return { user: null }; }\n`,
    "src/services/userService.ts": `export { b } from "../lib/b";\n`,
    "src/legacy.js": `const fs = require("node:fs");\nmodule.exports = fs;\n`,
    "app.py": `import os\nfrom .helpers import greet\n`,
    "helpers.py": `def greet(): return "hi"\n`,
  };

  const entries = Object.keys(files).map((p) => ({
    path: p,
    type: "file",
    size: Buffer.byteLength(files[p], "utf8"),
  }));

  const intel = await scannerMod.runCodebaseScan({
    projectId: "proj-2",
    scanId: "scan-2",
    source: "created",
    metadata: {
      projectId: "proj-2",
      name: "Graph Test",
      description: null,
      source: "created",
      storageEnvironment: "database-virtual",
    },
    entries,
    readFileContent: async (p) => ({ path: p, content: files[p] }),
  });

  // Alias resolved
  const aToB = intel.relationships.find(
    (r) => r.sourceFile === "src/lib/a.ts" && r.importedModule === "@/lib/b"
  );
  assert.equal(aToB?.status, "resolved-local");
  assert.equal(aToB?.resolvedTarget, "src/lib/b.ts");

  // External package not falsely resolved
  const aToReact = intel.relationships.find(
    (r) => r.sourceFile === "src/lib/a.ts" && r.importedModule === "react"
  );
  assert.equal(aToReact?.status, "external-package");

  // Unresolved local import captured
  assert.ok(
    intel.importGraph.unresolvedLocalImports.some(
      (u) => u.sourceFile === "src/lib/b.ts" && u.importedModule === "./nope"
    )
  );

  // Circular dependency detected (a.ts <-> b.ts)
  assert.ok(intel.importGraph.circularDependencies.length >= 1);

  // Stage 3 query helpers
  const affected = summarizerMod.getAffectedFiles(intel, "src/lib/a.ts");
  assert.ok(affected.includes("src/components/Button.tsx"));
  assert.ok(intel.componentsAndHooks.some((c) => c.name === "Button" && c.kind === "component"));
  assert.ok(intel.componentsAndHooks.some((c) => c.name === "useAuth" && c.kind === "hook"));

  // Architecture layers & explicit separation
  assert.ok(intel.architecture.layers.some((l) => l.id === "components"));
  assert.ok(intel.architecture.layers.some((l) => l.id === "hooks"));
  assert.ok(intel.architecture.layers.some((l) => l.id === "services"));
  assert.ok(intel.architecture.detectedFacts.length > 0);
  assert.ok(intel.architecture.unknowns.length > 0);
});

test("14-23. scan-service: created, github, disconnected github, local metadata-only, duplicate active scan, ownership & auth", async () => {
  const prismaMock = createInMemoryPrismaForScans();
  const githubMock = {
    GitHubApiError: class GitHubApiError extends Error {
      constructor(message, status, code = "GITHUB_API_ERROR") {
        super(message);
        this.status = status;
        this.code = code;
      }
    },
    async getGitHubRepositoryTreeSnapshot() {
      return {
        commitSha: "abc123sha",
        truncated: false,
        entries: [
          { path: "package.json", type: "file", size: 60, sha: "s1" },
          { path: "src/index.ts", type: "file", size: 40, sha: "s2" },
        ],
      };
    },
    async getGitHubFileContent({ path: filePath }) {
      const map = {
        "package.json": '{"name":"gh-app","dependencies":{"express":"5.0.0"}}',
        "src/index.ts": 'import express from "express";\nexport const app = express();\n',
      };
      return {
        path: filePath,
        content: map[filePath] ?? "",
        size: (map[filePath] ?? "").length,
        sha: "s1",
        isBinary: false,
        truncated: false,
      };
    },
  };

  const serviceLoader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: prismaMock },
    "@/lib/github-app": githubMock,
    "@/lib/project-templates": {
      getTemplateFileContent: () => null,
      getProjectTemplate: () => null,
    },
  });

  const scanService = serviceLoader.load("src/lib/codebase/scan-service.ts");

  // Created project scan
  const createdProj = prismaMock.seedProject({
    userId: "user-1",
    source: "CREATED",
    name: "My Starter",
    fileTree: [
      { path: "package.json", name: "package.json", type: "file", size: 50 },
      { path: "src/index.ts", name: "index.ts", type: "file", size: 20 },
    ],
  });
  prismaMock.seedFile(
    createdProj.id,
    "package.json",
    '{"name":"starter","dependencies":{"react":"19.0.0"}}'
  );
  prismaMock.seedFile(
    createdProj.id,
    "src/index.ts",
    'import React from "react";\nexport const root = React;\n'
  );

  const createdRes = await scanService.startProjectScan("user-1", createdProj.id);
  assert.equal(createdRes.scan.status, "completed");
  assert.equal(createdRes.scan.intelligence.source, "created");
  assert.ok(
    createdRes.scan.intelligence.limitations.some((l) =>
      l.toLowerCase().includes("virtual")
    )
  );

  // Ownership check blocks another user
  await assert.rejects(
    () => scanService.getLatestProjectIntelligence("user-2", createdProj.id),
    /not found/i
  );
  await assert.rejects(
    () => scanService.startProjectScan("user-2", createdProj.id),
    /not found/i
  );

  // Local project server scan is honestly metadata-only
  const localProj = prismaMock.seedProject({
    userId: "user-1",
    source: "LOCAL",
    name: "Local Demo",
    localFolderName: "local-demo",
    fileTree: [
      { path: "src/main.ts", name: "main.ts", type: "file", size: 120 },
    ],
  });
  const localRes = await scanService.startProjectScan("user-1", localProj.id);
  assert.equal(localRes.scan.completeness, "metadata-only");
  assert.equal(localRes.scan.intelligence.statistics.filesAnalyzedForContent, 0);

  // GitHub connected project scan + incremental cache reuse on same SHA
  const inst = prismaMock.seedInstallation({ userId: "user-1" });
  const ghProj = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "gh-app",
    repoOwner: "acme",
    repoName: "gh-app",
    selectedBranch: "main",
    githubInstallationId: inst.id,
  });
  const ghRes1 = await scanService.startProjectScan("user-1", ghProj.id);
  assert.equal(ghRes1.scan.status, "completed");
  assert.equal(ghRes1.scan.sourceRevision, "abc123sha");
  assert.equal(ghRes1.reusedCached, false);

  const ghRes2 = await scanService.startProjectScan("user-1", ghProj.id);
  assert.equal(ghRes2.reusedCached, true);
  assert.equal(ghRes2.scan.id, ghRes1.scan.id);

  // Disconnected GitHub project fails honestly
  const disconnectedGh = prismaMock.seedProject({
    userId: "user-1",
    source: "GITHUB",
    name: "lost-repo",
    repoOwner: "acme",
    repoName: "lost-repo",
    selectedBranch: "main",
    githubInstallationId: null,
  });
  await assert.rejects(
    () => scanService.startProjectScan("user-1", disconnectedGh.id),
    /disconnected/i
  );

  // Duplicate active scan reuse
  prismaMock._state.scans.push({
    id: "00000000-0000-4000-9000-000000009999",
    projectId: createdProj.id,
    userId: "user-1",
    status: "SCANNING",
    completeness: "METADATA_ONLY",
    scannerVersion: "2.0.0",
    source: "CREATED",
    stage: "Reading files",
    sourceRevision: null,
    contentHash: null,
    fileCount: 0,
    analyzedFileCount: 0,
    warningCount: 0,
    errorMessage: null,
    intelligence: null,
    startedAt: new Date(),
    completedAt: null,
    createdAt: new Date(Date.now() + 1000),
    updatedAt: new Date(Date.now() + 1000),
  });
  const dupRes = await scanService.startProjectScan("user-1", createdProj.id);
  assert.equal(dupRes.reusedActive, true);
  assert.equal(dupRes.scan.id, "00000000-0000-4000-9000-000000009999");

  // Large repository limit & partial failure resilience
  const manyEntries = Array.from({ length: 120 }, (_, i) => ({
    path: `src/file${i}.ts`,
    type: "file",
    size: 50,
  }));
  const limitIntel = await scannerMod.runCodebaseScan({
    projectId: "proj-large",
    scanId: "scan-large",
    source: "created",
    metadata: {
      projectId: "proj-large",
      name: "Large Repo",
      description: null,
      source: "created",
      storageEnvironment: "database-virtual",
    },
    entries: manyEntries,
    limits: { maxFiles: 50, maxContentFiles: 10 },
    readFileContent: async (p) => {
      if (p.endsWith("file10.ts")) return { path: p, error: "Transient read error" };
      return { path: p, content: "export const x = 1;\n" };
    },
  });
  assert.equal(limitIntel.completeness, "partial");
  assert.equal(limitIntel.statistics.truncated, true);
  assert.equal(limitIntel.statistics.totalFilesIndexed, 50);
  assert.ok(limitIntel.warnings.length >= 2);
});
