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
  return (relativePath) => loadFile(path.join(SRC_DIR, relativePath));
}

const load = createTsLoader();
const { runCodebaseScan } = load("lib/codebase/scanner.ts");
const { createRelationshipGraph } = load("lib/codebase/relationship-graph.ts");
const { analyzeProjectWideChange } = load(
  "lib/agent/intelligence/change-understanding-engine.ts"
);

async function scanFixture(filesMap, options = {}) {
  const entries = Object.keys(filesMap).map((filePath) => ({
    path: filePath,
    type: "file",
    size: Buffer.byteLength(filesMap[filePath], "utf8"),
  }));

  return runCodebaseScan({
    projectId: options.projectId ?? "proj-test",
    scanId: options.scanId ?? "scan-1",
    source: options.source ?? "created",
    metadata: {
      projectId: options.projectId ?? "proj-test",
      name: options.name ?? "Test Project",
      description: null,
      source: options.source ?? "created",
      storageEnvironment: "virtual",
    },
    entries,
    readFileContent: async (p) => {
      if (p in filesMap) {
        return {
          path: p,
          content: filesMap[p],
          size: Buffer.byteLength(filesMap[p], "utf8"),
        };
      }
      return { path: p, error: "missing" };
    },
  });
}

test("Stage 10.1: Express /api/status auth middleware request finds entry point, route, tests, and evidence", async () => {
  const files = {
    "package.json": JSON.stringify({
      name: "patch-express-verification",
      dependencies: { express: "^4.19.0" },
      scripts: { test: "node --test" },
    }),
    "src/server.js": `
const express = require("express");
const { getStatus } = require("./services/statusService");
const app = express();
const PORT = process.env.PORT || 3000;
app.get("/api/status", (req, res) => {
  res.json(getStatus());
});
app.listen(PORT, () => console.log("listening"));
`,
    "src/services/statusService.js": `
function getStatus() {
  return { ok: true, uptime: process.uptime() };
}
module.exports = { getStatus };
`,
    "tests/status.test.js": `
const { getStatus } = require("../src/services/statusService");
console.assert(getStatus().ok === true);
`,
    "README.md": "# PATCH-Express-Verification\nStatus API server.\n",
  };

  const intel = await scanFixture(files, {
    name: "PATCH-Express-Verification",
  });
  const result = analyzeProjectWideChange({
    projectId: "proj-express",
    projectSource: "created",
    request: "Analyze the impact of adding authentication middleware to /api/status.",
    intelligence: intel,
  });

  assert.equal(result.readOnly, true);
  assert.equal(result.freshness.status, "current");
  assert.equal(result.requestSummary.actionType, "secure");
  assert.ok(result.requestSummary.mentionedRoutes.includes("/api/status"));

  const allPaths = [
    ...result.directlyAffectedFiles,
    ...result.indirectlyAffectedFiles,
    ...result.relatedTests,
  ].map((f) => f.filePath);

  assert.ok(allPaths.includes("src/server.js"), "should identify src/server.js");
  assert.ok(
    allPaths.includes("src/services/statusService.js"),
    "should trace dependency src/services/statusService.js"
  );
  assert.ok(
    result.relatedTests.some((t) => t.filePath === "tests/status.test.js"),
    "should identify tests/status.test.js"
  );
  assert.ok(
    result.relatedRoutes.some((r) => r.routePath.includes("/api/status")),
    "should include /api/status route"
  );
  assert.ok(result.entryPoints.some((e) => e.path === "src/server.js"));
  assert.ok(["medium", "high", "critical"].includes(result.riskSummary.overallRisk));
  assert.ok(result.impactGraph.nodes.length > 0);
  assert.ok(result.impactGraph.edges.length > 0);

  // Repeated analysis produces no duplicate graph nodes or edges
  const result2 = analyzeProjectWideChange({
    projectId: "proj-express",
    projectSource: "created",
    request: "Analyze the impact of adding authentication middleware to /api/status.",
    intelligence: intel,
  });
  const nodeIds = result2.impactGraph.nodes.map((n) => n.id);
  const edgeIds = result2.impactGraph.edges.map((e) => e.id);
  assert.equal(new Set(nodeIds).size, nodeIds.length, "no duplicate nodes");
  assert.equal(new Set(edgeIds).size, edgeIds.length, "no duplicate edges");
});

test("Stage 10.1: non-auth request (user API response) works without hardcoded JWT bias", async () => {
  const files = {
    "package.json": JSON.stringify({
      name: "user-api",
      dependencies: { typescript: "^5.0.0" },
    }),
    "src/types/user.ts": `
export interface UserResponse {
  id: string;
  displayName: string;
}
`,
    "src/services/userService.ts": `
import type { UserResponse } from "../types/user";
export function fetchUser(id: string): UserResponse {
  return { id, displayName: "Ada" };
}
`,
    "src/components/UserCard.tsx": `
import { fetchUser } from "../services/userService";
export function UserCard() {
  const user = fetchUser("1");
  return <div>{user.displayName}</div>;
}
`,
    "src/services/billingService.ts": `
export function computeInvoice(total: number) {
  return total * 1.1;
}
`,
    "tests/userService.test.ts": `
import { fetchUser } from "../src/services/userService";
console.assert(fetchUser("1").id === "1");
`,
  };

  const intel = await scanFixture(files);
  const result = analyzeProjectWideChange({
    projectId: "proj-user",
    projectSource: "created",
    request: "Change the response structure of UserResponse in userService.",
    intelligence: intel,
  });

  const directPaths = result.directlyAffectedFiles.map((f) => f.filePath);
  const indirectPaths = result.indirectlyAffectedFiles.map((f) => f.filePath);

  assert.ok(directPaths.includes("src/types/user.ts"));
  assert.ok(directPaths.includes("src/services/userService.ts"));
  assert.ok(indirectPaths.includes("src/components/UserCard.tsx"));
  assert.ok(
    !directPaths.includes("src/services/billingService.ts") &&
      !indirectPaths.includes("src/services/billingService.ts"),
    "unrelated billingService should not be affected"
  );
  assert.ok(
    result.relatedTests.some((t) => t.filePath === "tests/userService.test.ts")
  );
  assert.ok(
    !result.requestSummary.matchedDomains.includes("auth"),
    "non-auth request must not be misclassified as auth"
  );
});

test("Stage 10.1: transitive dependencies, circular dependencies, and graph limits", async () => {
  const files = {
    "package.json": JSON.stringify({ name: "cycle-test" }),
    "src/a.ts": `import { b } from "./b"; export const a = () => b() + 1;`,
    "src/b.ts": `import { c } from "./c"; export const b = () => c() + 1;`,
    "src/c.ts": `import { a } from "./a"; export const c = () => a() + 1;`,
    "src/leaf.ts": `import { a } from "./a"; export const run = () => a();`,
  };

  const intel = await scanFixture(files);
  const result = analyzeProjectWideChange({
    projectId: "proj-cycle",
    projectSource: "local",
    request: "Refactor src/c.ts",
    intelligence: intel,
    limits: { maxDepth: 4, maxNodes: 12, maxEdges: 12 },
  });

  assert.equal(result.projectSource, "local");
  assert.ok(result.impactGraph.cycleCount >= 1);
  assert.ok(
    result.unresolvedRelationships.some((u) => u.kind === "ambiguous-relationship"),
    "should report circular dependency"
  );
  assert.ok(result.impactGraph.nodes.length <= 12, "respects maxNodes");
  assert.ok(result.impactGraph.edges.length <= 12, "respects maxEdges");
  assert.equal(result.impactGraph.truncated, true, "reports truncation when capped");
});

test("Stage 10.1: unresolved local imports, dynamic imports, and external packages surfaced honestly", async () => {
  const files = {
    "package.json": JSON.stringify({
      name: "uncertainty-test",
      dependencies: { lodash: "^4.17.21" },
    }),
    "src/feature.ts": `
import debounce from "lodash/debounce";
import { missing } from "./does-not-exist";
export async function loadPlugin(name: string) {
  return import("./plugins/" + name);
}
export { debounce, missing };
`,
  };

  const intel = await scanFixture(files);
  const result = analyzeProjectWideChange({
    projectId: "proj-uncertain",
    projectSource: "github",
    request: "Modify src/feature.ts",
    intelligence: intel,
  });

  assert.equal(result.projectSource, "github");
  assert.equal(result.readOnly, true);

  const kinds = new Set(result.unresolvedRelationships.map((u) => u.kind));
  assert.ok(kinds.has("unresolved-import"), "should flag missing local import");
  assert.ok(kinds.has("external-service"), "should flag external package dependency");

  // Ensure no invented line numbers on edges without line evidence
  const importEvidence = result.impactGraph.edges.find(
    (e) => e.type === "module_depends_on_package"
  )?.evidence;
  if (importEvidence) {
    assert.equal(importEvidence.lineEvidenceAvailable, false);
    assert.equal(importEvidence.startLine, null);
  }
});

test("Stage 10.1: stale scan, incomplete scan, missing scan, and empty project handling", async () => {
  // Missing scan
  const missing = analyzeProjectWideChange({
    projectId: "proj-missing",
    projectSource: "created",
    request: "Update user service",
    intelligence: null,
  });
  assert.equal(missing.freshness.status, "missing");
  assert.equal(missing.completeness, "missing");
  assert.equal(missing.freshness.needsRefresh, true);

  // Stale scan
  const intel = await scanFixture({
    "package.json": JSON.stringify({ name: "stale-test" }),
    "src/index.ts": `export const hello = "world";`,
  });
  const futureOp = new Date(Date.now() + 60_000).toISOString();
  const stale = analyzeProjectWideChange({
    projectId: "proj-stale",
    projectSource: "created",
    request: "Update src/index.ts",
    intelligence: intel,
    recentFileOperations: [
      { path: "src/index.ts", createdAt: futureOp, status: "APPLIED" },
    ],
  });
  assert.equal(stale.freshness.status, "stale");
  assert.equal(stale.freshness.needsRefresh, true);
  assert.deepEqual(stale.freshness.filesModifiedSinceScan, ["src/index.ts"]);

  // Incomplete scan
  const partialIntel = { ...intel, completeness: "partial" };
  const incomplete = analyzeProjectWideChange({
    projectId: "proj-partial",
    projectSource: "github",
    request: "Update src/index.ts",
    intelligence: partialIntel,
  });
  assert.equal(incomplete.freshness.status, "incomplete");
  assert.ok(
    incomplete.unresolvedRelationships.some((u) => u.kind === "incomplete-scan")
  );

  // Empty project
  const emptyIntel = await scanFixture({});
  const empty = analyzeProjectWideChange({
    projectId: "proj-empty",
    projectSource: "created",
    request: "Update dashboard layout",
    intelligence: emptyIntel,
  });
  assert.equal(empty.directlyAffectedFiles.length, 0);
  assert.equal(empty.riskSummary.overallRisk, "low");
});

test("Stage 10.1: ambiguous request triggers clarifying questions", async () => {
  const intel = await scanFixture({
    "package.json": JSON.stringify({ name: "ambig-test" }),
    "src/index.ts": `export const value = 42;`,
  });

  const result = analyzeProjectWideChange({
    projectId: "proj-ambig",
    projectSource: "created",
    request: "make it better",
    intelligence: intel,
  });

  assert.equal(result.ambiguity.isAmbiguous, true);
  assert.ok(result.ambiguity.clarifyingQuestions.length > 0);
});

test("Stage 10.1: risk classification escalates for schema and auth-with-routes", async () => {
  const files = {
    "package.json": JSON.stringify({ name: "risk-test" }),
    "prisma/schema.prisma": `
model User {
  id String @id
  email String @unique
}
`,
    "src/auth/guard.ts": `
export function requireAuth() {
  return true;
}
`,
    "src/api/secret.ts": `
import { requireAuth } from "../auth/guard";
export function GET() {
  requireAuth();
  return { ok: true };
}
`,
    "src/utils/format.ts": `
export function formatLabel(x: string) {
  return x.trim();
}
`,
  };

  const intel = await scanFixture(files);
  const schemaResult = analyzeProjectWideChange({
    projectId: "proj-risk",
    projectSource: "created",
    request: "Modify prisma/schema.prisma User model",
    intelligence: intel,
  });
  const schemaFile = schemaResult.directlyAffectedFiles.find(
    (f) => f.filePath === "prisma/schema.prisma"
  );
  assert.ok(schemaFile);
  assert.equal(schemaFile.riskLevel, "critical");

  const utilResult = analyzeProjectWideChange({
    projectId: "proj-risk",
    projectSource: "created",
    request: "Modify src/utils/format.ts",
    intelligence: intel,
  });
  const utilFile = utilResult.directlyAffectedFiles.find(
    (f) => f.filePath === "src/utils/format.ts"
  );
  assert.ok(utilFile);
  assert.equal(utilFile.riskLevel, "low");
});

test("Stage 10.1: impact API route enforces auth and supports Stage 10.1 request mode", async () => {
  let mockSession = null;
  const routeLoader = createTsLoader({
    "next/server": {
      NextResponse: {
        json: (body, init) => ({ body, status: init?.status ?? 200 }),
      },
    },
    "@/lib/session": {
      getServerSession: async () => mockSession,
    },
    "@/lib/prisma": {
      prisma: {
        fileOperationRecord: {
          findMany: async () => [],
        },
      },
    },
    "@/lib/projects/project-service": {
      validateProjectOwnership: async () => ({
        id: "proj-1",
        source: "CREATED",
      }),
    },
    "@/lib/codebase/scan-service": {
      getLatestProjectIntelligence: async () => null,
    },
  });

  const { POST } = routeLoader(
    "app/api/projects/[projectId]/intelligence/impact/route.ts"
  );

  // Unauthenticated
  const unauthRes = await POST(
    new Request("http://localhost/api/projects/proj-1/intelligence/impact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: "Analyze /api/status" }),
    }),
    { params: Promise.resolve({ projectId: "proj-1" }) }
  );
  assert.equal(unauthRes.status, 401);

  // Authenticated with missing scan returns structured missing analysis
  mockSession = { user: { id: "user-1" } };
  const okRes = await POST(
    new Request("http://localhost/api/projects/proj-1/intelligence/impact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ request: "Analyze /api/status" }),
    }),
    { params: Promise.resolve({ projectId: "proj-1" }) }
  );
  assert.equal(okRes.status, 200);
  assert.equal(okRes.body.analysis.readOnly, true);
  assert.equal(okRes.body.analysis.freshness.status, "missing");
});

test("Stage 10.1: ProjectRelationshipGraph buildImpactGraph helper is cycle-safe", async () => {
  const intel = await scanFixture({
    "package.json": JSON.stringify({ name: "graph-helper" }),
    "src/a.ts": `import { b } from "./b"; export const a = b;`,
    "src/b.ts": `import { a } from "./a"; export const b = a;`,
  });
  const graph = createRelationshipGraph(intel);
  const snap = graph.buildImpactGraph({
    seedFiles: ["src/a.ts"],
    maxDepth: 3,
  });
  assert.ok(snap.nodes.length >= 2);
  assert.ok(snap.edges.length >= 2);
  assert.ok(snap.cycleCount >= 1);
});
