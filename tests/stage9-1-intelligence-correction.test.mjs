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
  return { load: (relPath) => loadFile(path.resolve(ROOT, relPath)) };
}

const loader = createTsLoader();
const { runCodebaseScan } = loader.load("src/lib/codebase/scanner.ts");
const { createRelationshipGraph } = loader.load("src/lib/codebase/relationship-graph.ts");
const { runImpactAnalysis } = loader.load("src/lib/agent/intelligence/impact-analyzer.ts");

const EXACT_EXPRESS_FIXTURE = `import express from "express";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.get("/", (_req, res) => {
  res.send("<h1>PATCH Express Preview Works!</h1>");
});

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "PATCH Express Verification"
  });
});

app.get('/api/status', (_req, res) => {
  res.status(200).json({ status: 'authenticated' });
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(\`Express server running at http://127.0.0.1:\${PORT}\`);
});`;

function scanVirtualFiles(files, projectId = "proj-91") {
  return runCodebaseScan({
    projectId,
    scanId: `scan-${projectId}`,
    source: "created",
    metadata: {
      projectId,
      name: "Express Verification",
      description: null,
      source: "created",
      storageEnvironment: "database-virtual",
    },
    entries: Object.keys(files).map((p) => ({
      path: p,
      type: "file",
      size: Buffer.byteLength(files[p], "utf8"),
    })),
    readFileContent: async (p) => ({
      path: p,
      content: files[p],
      size: Buffer.byteLength(files[p], "utf8"),
    }),
  });
}

test("Exact Express fixture: routes, symbols, server startup, env vars, framework, external import", async () => {
  const intel = await scanVirtualFiles({
    "package.json": JSON.stringify({
      name: "express-verify",
      dependencies: { express: "^4.21.0" },
    }),
    "src/index.ts": EXACT_EXPRESS_FIXTURE,
  });

  // Express framework detected
  assert.ok(intel.technologies.some((t) => t.name === "Express"));

  // express recognized as an external import, zero fabricated local imports
  assert.equal(intel.importGraph.resolvedLocalCount, 0);
  assert.equal(intel.importGraph.externalPackageCount, 1);
  const expressImport = intel.relationships.find((r) => r.importedModule === "express");
  assert.ok(expressImport);
  assert.equal(expressImport.status, "external-package");
  assert.equal(expressImport.resolvedTarget, null);

  // Three GET routes detected with exact paths and source lines
  assert.equal(intel.apiRoutes.length, 3);
  const routePaths = intel.apiRoutes.map((r) => r.routePath).sort();
  assert.deepEqual(routePaths, ["/", "/api/status", "/health"]);
  for (const r of intel.apiRoutes) {
    assert.equal(r.framework, "Express");
    assert.deepEqual(r.methods, ["GET"]);
    assert.equal(r.path, "src/index.ts");
    assert.equal(r.confidence, "ast");
    assert.ok(typeof r.line === "number" && r.line >= 6);
  }

  // Required symbols extracted with startLine/endLine
  const symbols = intel.symbolIndex.symbols;
  assert.ok(symbols.some((s) => s.kind === "import" && s.name === "express"));
  assert.ok(symbols.some((s) => s.kind === "express-app" && s.name === "app"));
  assert.ok(symbols.some((s) => s.kind === "constant" && s.name === "PORT"));
  const startup = symbols.find((s) => s.kind === "server-startup" && s.name === "app.listen");
  assert.ok(startup);
  assert.ok(startup.startLine >= 20 && startup.endLine >= startup.startLine);

  // PORT env variable reference extracted
  assert.ok(intel.envVariableNames.some((e) => e.name === "PORT"));

  // Package manager inferred with honest confidence when no lockfile exists
  assert.equal(intel.packageManager, "npm");
  assert.equal(intel.packageManagerConfidence, "low");
  assert.equal(intel.packageManagerSource, "manifest-inferred");

  // Entry point & impact analysis for src/index.ts
  const impact = runImpactAnalysis({
    intelligence: intel,
    targetFiles: ["src/index.ts"],
  });
  assert.equal(impact.isEntryPoint, true);
  assert.equal(impact.affectedApiRoutes.length, 3);
  assert.equal(impact.riskLevel, "high");
  assert.ok(impact.riskExplanation.includes("entry point"));
  assert.ok(impact.affectedSymbols.length >= 4);
  assert.equal(impact.apiHandlerRelationships.length, 3);
});

test("AST symbol extraction: JS/TS declarations, React components/hooks, middleware, exports, syntax tolerance", async () => {
  const intel = await scanVirtualFiles({
    "package.json": JSON.stringify({ name: "ast-test" }),
    "src/types.ts": `
export interface User { id: string; }
export type UserId = string;
export enum Role { Admin, Guest }
export class UserStore { list() { return []; } }
let counter = 0;
export { counter };
`,
    "src/middleware.js": `
export function authGuard(req, res, next) {
  next();
}
export const helper = (a, b) => a + b;
`,
    "src/Widget.jsx": `
export function useWidgetState() { return 1; }
export const Widget = () => <div>Hi</div>;
`,
    "src/broken.js": `
export const ok = 42;
function incomplete(
`,
  });

  const syms = new Set(intel.symbolIndex.symbols.map((s) => `${s.kind}:${s.name}`));
  assert.ok(syms.has("interface:User"));
  assert.ok(syms.has("type:UserId"));
  assert.ok(syms.has("enum:Role"));
  assert.ok(syms.has("class:UserStore"));
  assert.ok(syms.has("variable:counter"));
  assert.ok(syms.has("export:counter"));
  assert.ok(syms.has("middleware:authGuard"));
  assert.ok(syms.has("function:helper"));
  assert.ok(syms.has("hook:useWidgetState"));
  assert.ok(syms.has("component:Widget"));
  assert.ok(syms.has("constant:ok"));
});

test("Express route detection: all HTTP methods, named handlers, middleware, mounted routers, false-positive prevention", async () => {
  const intel = await scanVirtualFiles({
    "package.json": JSON.stringify({ name: "express-full", dependencies: { express: "^4.21.0" } }),
    "src/routes/items.ts": `
import { Router } from "express";
export const itemsRouter = Router();
function getItem(req, res) { res.json({}); }
function requireAuth(req, res, next) { next(); }
itemsRouter.get("/:id", requireAuth, getItem);
itemsRouter.delete("/:id", getItem);
`,
    "src/server.ts": `
import express from "express";
import { itemsRouter } from "./routes/items";
const app = express();
const map = new Map();
map.get("not-a-route");
const client = { post: () => {} };
client.post("/not-a-route", () => {});

app.use("/api/items", itemsRouter);
app.post("/submit", (req, res) => res.send("ok"));
app.put(
  "/multiline",
  (req, res) => {
    res.send("ok");
  }
);
app.patch("/p", () => {});
app.options("/o", () => {});
app.head("/h", () => {});
app.all("/a", () => {});
const dyn = "/dyn";
app.get(dyn, () => {});
app.listen(3000);
`,
  });

  const keys = intel.apiRoutes.map((r) => `${r.methods.join(",")} ${r.routePath}`);
  assert.ok(keys.includes("GET /api/items/:id"));
  assert.ok(keys.includes("DELETE /api/items/:id"));
  assert.ok(keys.includes("POST /submit"));
  assert.ok(keys.includes("PUT /multiline"));
  assert.ok(keys.includes("PATCH /p"));
  assert.ok(keys.includes("OPTIONS /o"));
  assert.ok(keys.includes("HEAD /h"));
  assert.ok(keys.includes("ALL /a"));
  assert.ok(keys.includes("GET <dyn>"));

  // False positives MUST NOT appear
  assert.ok(!keys.some((k) => k.includes("not-a-route")));

  // Named handler and middleware captured
  const itemGet = intel.apiRoutes.find((r) => r.routePath === "/api/items/:id" && r.methods[0] === "GET");
  assert.equal(itemGet.handlerType, "named");
  assert.equal(itemGet.handlerName, "getItem");
  assert.deepEqual(itemGet.middleware, ["requireAuth"]);

  // Dynamic route marked heuristic with explanatory note
  const dynRoute = intel.apiRoutes.find((r) => r.routePath === "<dyn>");
  assert.equal(dynRoute.confidence, "heuristic");
  assert.ok(dynRoute.note);
});

test("Import resolution: relative, parent, extensionless, index, ESM .js->.ts, JSONC TS aliases, external & missing", async () => {
  const intel = await scanVirtualFiles({
    "package.json": JSON.stringify({ name: "imports-test", dependencies: { zod: "^3.0.0" } }),
    "tsconfig.json": `{
      // line comment
      "compilerOptions": {
        "baseUrl": ".",
        "paths": { "@/*": ["src/*"], },
      }
    }`,
    "src/utils/index.ts": `export const util = 1;`,
    "src/lib/math.ts": `export const add = (a: number, b: number) => a + b;`,
    "src/features/calc/run.ts": `
import { z } from "zod";
import { util } from "../../utils";
import { add } from "@/lib/math";
import { add as add2 } from "../../lib/math.js";
import { missing } from "./does-not-exist";
export const run = () => ({ z, util, add, add2, missing });
`,
  });

  const rels = intel.relationships.filter((r) => r.sourceFile === "src/features/calc/run.ts");
  const byMod = new Map(rels.map((r) => [r.importedModule, r]));

  assert.equal(byMod.get("zod").status, "external-package");
  assert.equal(byMod.get("../../utils").resolvedTarget, "src/utils/index.ts");
  assert.equal(byMod.get("@/lib/math").resolvedTarget, "src/lib/math.ts");
  assert.equal(byMod.get("../../lib/math.js").resolvedTarget, "src/lib/math.ts");
  assert.equal(byMod.get("./does-not-exist").status, "unresolved-local");
  assert.equal(byMod.get("./does-not-exist").resolvedTarget, null);
});

test("Package manager detection: lockfiles, manifest field, missing lockfile, and entry-point classifications", async () => {
  const cases = [
    { lockfile: "package-lock.json", expected: "npm" },
    { lockfile: "yarn.lock", expected: "yarn" },
    { lockfile: "pnpm-lock.yaml", expected: "pnpm" },
    { lockfile: "bun.lock", expected: "bun" },
    { lockfile: "bun.lockb", expected: "bun" },
  ];

  for (const c of cases) {
    const intel = await scanVirtualFiles({
      "package.json": JSON.stringify({ name: "pm-test" }),
      [c.lockfile]: "",
    });
    assert.equal(intel.packageManager, c.expected, `lockfile ${c.lockfile}`);
    assert.equal(intel.packageManagerConfidence, "high");
    assert.equal(intel.packageManagerSource, "lockfile");
  }

  // Entry-point classifications
  const classified = await scanVirtualFiles({
    "package.json": JSON.stringify({ name: "ep-test" }),
    "vite.config.ts": `export default {};`,
    "vitest.config.ts": `export default {};`,
    "src/index.ts": EXACT_EXPRESS_FIXTURE,
  });

  const byPath = new Map(classified.entryPoints.map((e) => [e.path, e]));
  assert.equal(byPath.get("package.json").classification, "configuration");
  assert.equal(byPath.get("vite.config.ts").classification, "build");
  assert.equal(byPath.get("vitest.config.ts").classification, "test");
  assert.equal(byPath.get("src/index.ts").classification, "application");
});

test("Integration: scan-service persists and returns Express intelligence from DB-backed ProjectFile storage", async () => {
  const storedFiles = [
    {
      path: "package.json",
      content: JSON.stringify({ name: "db-express", dependencies: { express: "^4.21.0" } }),
      size: 62,
    },
    {
      path: "src/index.ts",
      content: EXACT_EXPRESS_FIXTURE,
      size: Buffer.byteLength(EXACT_EXPRESS_FIXTURE, "utf8"),
    },
  ];
  const savedScans = [];

  const testProjectId = "11111111-1111-4111-8111-111111111111";
  const mockPrisma = {
    project: {
      findFirst: async () => ({
        id: testProjectId,
        userId: "user-1",
        name: "DB Express",
        description: null,
        source: "CREATED",
        template: "express",
        fileTree: storedFiles.map((f) => ({ path: f.path, name: path.basename(f.path), type: "file", size: f.size })),
        configFiles: ["package.json"],
        localFolderName: null,
        githubInstallation: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    },
    projectFile: {
      findMany: async () => storedFiles,
    },
    projectScan: {
      findFirst: async () => savedScans[savedScans.length - 1] ?? null,
      create: async ({ data }) => {
        const row = {
          id: `scan-${savedScans.length + 1}`,
          ...data,
          errorMessage: null,
          completedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        savedScans.push(row);
        return row;
      },
      update: async ({ where, data }) => {
        const row = savedScans.find((s) => s.id === where.id);
        Object.assign(row, data, { updatedAt: new Date() });
        return row;
      },
    },
  };

  const svcLoader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: mockPrisma },
    "@/lib/github-app": {},
    "@/lib/project-templates": { getTemplateFileContent: () => null },
  });
  const { startProjectScan, getLatestProjectIntelligence } = svcLoader.load(
    "src/lib/codebase/scan-service.ts"
  );

  // Override validateProjectOwnership through registry? It calls prisma.project.findFirst so works directly.
  const started = await startProjectScan("user-1", testProjectId, { force: true });
  assert.equal(started.scan.intelligence.apiRoutes.length, 3);
  assert.ok(started.scan.intelligence.symbolIndex.symbols.some((s) => s.kind === "express-app"));

  const latest = await getLatestProjectIntelligence("user-1", testProjectId);
  assert.ok(latest?.intelligence);
  assert.equal(latest.intelligence.apiRoutes.length, 3);
  assert.deepEqual(
    latest.intelligence.apiRoutes.map((r) => r.routePath).sort(),
    ["/", "/api/status", "/health"]
  );
  const graph = createRelationshipGraph(latest.intelligence);
  const impact = graph.traceImpact(["src/index.ts"]);
  assert.equal(impact.riskLevel, "high");
  assert.equal(impact.affectedApiRoutes.length, 3);
});
