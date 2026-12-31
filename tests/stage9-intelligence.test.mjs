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
    const fn = new Function("require", "module", "exports", "__filename", "__dirname", transpiled.outputText);
    fn(req, mod, mod.exports, filePath, path.dirname(filePath));
    return mod.exports;
  }
  return { load: (relPath) => loadFile(path.resolve(ROOT, relPath)) };
}

const loader = createTsLoader();
const { createRelationshipGraph } = loader.load("src/lib/codebase/relationship-graph.ts");
const { runCodebaseScan } = loader.load("src/lib/codebase/scanner.ts");
const {
  buildMultiLayerContextBundle,
  detectContextFreshness,
  redactSecretsFromContext,
} = loader.load("src/lib/agent/intelligence/context-engine.ts");
const {
  formatImpactSummaryForPrompt,
  runImpactAnalysis,
} = loader.load("src/lib/agent/intelligence/impact-analyzer.ts");
const {
  diagnoseExecutionErrors,
  formatDiagnosisForRecovery,
} = loader.load("src/lib/agent/intelligence/error-intelligence.ts");
const {
  buildChangeAwareTestPlan,
  classifyCompletionStatus,
} = loader.load("src/lib/agent/intelligence/change-aware-verifier.ts");
const { buildRecoveryBrief } = loader.load("src/lib/agent/intelligence/execution-checkpoints.ts");
const { buildStage9DevelopmentReport } = loader.load("src/lib/agent/intelligence/final-report.ts");

function createSampleRepo() {
  const files = {
    "package.json": JSON.stringify({
      name: "sample-app",
      dependencies: { next: "16.0.0", react: "19.0.0", "@prisma/client": "7.0.0" },
      devDependencies: { typescript: "5.7.0", vitest: "2.0.0", eslint: "9.0.0" },
      scripts: {
        dev: "next dev",
        build: "next build",
        typecheck: "tsc --noEmit",
        lint: "eslint",
        test: "vitest run",
      },
    }),
    "tsconfig.json": JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } },
    }),
    "src/lib/auth.ts": `
export interface AuthSession { userId: string; }
export type Role = "USER" | "ADMIN";
export const SESSION_COOKIE_NAME = "patch_session";
export async function getSession(token: string): Promise<AuthSession | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret || !token) return null;
  return await prisma.session.findUnique({ where: { token } });
}
`,
    "src/lib/service.ts": `
import { getSession } from "@/lib/auth";
export class UserService {
  async load(token: string) {
    return getSession(token);
  }
}
`,
    "src/app/api/users/route.ts": `
import { UserService } from "@/lib/service";
export async function GET(req: Request) {
  const svc = new UserService();
  return Response.json(await svc.load("tok"));
}
`,
    "src/hooks/useAuth.ts": `
import { useState } from "react";
export function useAuth() {
  return useState(null);
}
`,
    "src/components/LoginForm.tsx": `
import { useAuth } from "@/hooks/useAuth";
export function LoginForm() {
  useAuth();
  return null;
}
`,
    "src/lib/python_helper.py": `
import os
API_KEY = os.getenv("PYTHON_SERVICE_KEY")
class Worker:
    pass
def run_job(x):
    return x
`,
    "tests/auth.test.ts": `
import { getSession } from "../src/lib/auth";
export function check() { return getSession; }
`,
    "prisma/schema.prisma": `
model User { id String @id }
model Session { id String @id }
`,
  };

  return files;
}

test("Stage 9.1: full scan extracts AST symbols, Python heuristics, env var names ONLY, and testing setup", async () => {
  const repo = createSampleRepo();
  const intel = await runCodebaseScan({
    projectId: "proj-1",
    scanId: "scan-1",
    source: "created",
    metadata: {
      projectId: "proj-1",
      name: "Sample App",
      description: null,
      source: "created",
      storageEnvironment: "neon",
    },
    entries: Object.keys(repo).map((p) => ({
      path: p,
      type: "file",
      size: repo[p].length,
    })),
    readFileContent: async (p) => ({ path: p, content: repo[p], size: repo[p].length }),
  });

  assert.equal(intel.scannerVersion, "3.0.0");
  assert.ok(intel.symbolIndex);
  assert.ok(intel.symbolIndex.astParsedFiles >= 5);
  assert.equal(intel.symbolIndex.heuristicParsedFiles, 1);

  const symNames = new Set(intel.symbolIndex.symbols.map((s) => `${s.kind}:${s.name}`));
  assert.ok(symNames.has("interface:AuthSession"));
  assert.ok(symNames.has("type:Role"));
  assert.ok(symNames.has("constant:SESSION_COOKIE_NAME"));
  assert.ok(symNames.has("function:getSession"));
  assert.ok(symNames.has("class:UserService"));
  assert.ok(symNames.has("api-handler:GET"));
  assert.ok(symNames.has("hook:useAuth"));
  assert.ok(symNames.has("component:LoginForm"));
  assert.ok(symNames.has("db-operation:prisma.session.findUnique"));
  assert.ok(symNames.has("class:Worker"));
  assert.ok(symNames.has("function:run_job"));

  // Env variable NAMES only (never secret values)
  const envNames = (intel.envVariableNames ?? []).map((e) => e.name);
  assert.ok(envNames.includes("AUTH_SECRET"));
  assert.ok(envNames.includes("PYTHON_SERVICE_KEY"));

  // Testing infrastructure
  assert.ok(intel.testingInfrastructure);
  assert.ok(intel.testingInfrastructure.frameworks.includes("Vitest"));
  assert.ok(intel.testingInfrastructure.testFiles.includes("tests/auth.test.ts"));
  assert.equal(intel.testingInfrastructure.hasUnitTests, true);
});

test("Stage 9.1 & 9.3: Relationship graph queries importers, transitive dependents, tests, and impact", async () => {
  const repo = createSampleRepo();
  const intel = await runCodebaseScan({
    projectId: "proj-1",
    scanId: "scan-1",
    source: "created",
    metadata: {
      projectId: "proj-1",
      name: "Sample App",
      description: null,
      source: "created",
      storageEnvironment: "neon",
    },
    entries: Object.keys(repo).map((p) => ({
      path: p,
      type: "file",
      size: repo[p].length,
    })),
    readFileContent: async (p) => ({ path: p, content: repo[p], size: repo[p].length }),
  });

  const graph = createRelationshipGraph(intel);
  const authImporters = graph.getImportersOf("src/lib/auth.ts");
  assert.ok(authImporters.includes("src/lib/service.ts"));
  assert.ok(authImporters.includes("tests/auth.test.ts"));

  const transitive = graph.getTransitiveDependents("src/lib/auth.ts");
  assert.ok(transitive.some((t) => t.path === "src/app/api/users/route.ts" && t.depth === 2));

  const symbolMatches = graph.searchSymbols("UserService");
  assert.ok(symbolMatches.some((s) => s.path === "src/lib/service.ts"));

  const impact = runImpactAnalysis({
    intelligence: intel,
    targetFiles: ["src/lib/auth.ts"],
  });
  assert.equal(impact.riskLevel, "high"); // auth layer + exported interface
  assert.ok(impact.affectedTests.includes("tests/auth.test.ts"));
  assert.ok(impact.affectedApiRoutes.some((r) => r.routePath === "/api/users"));
  assert.ok(impact.potentialBreakingChanges.length >= 1);

  const formatted = formatImpactSummaryForPrompt(impact);
  assert.ok(formatted.includes("risk=HIGH"));
  assert.ok(formatted.includes("src/lib/auth.ts"));
});

test("Stage 9.2: Context engine detects stale scans, redacts secrets, and combines layers", () => {
  const redacted = redactSecretsFromContext("API_KEY=supersecretvalue12345\nnormal=ok");
  assert.ok(!redacted.includes("supersecretvalue12345"));
  assert.ok(redacted.includes("[REDACTED]"));
  assert.ok(redacted.includes("normal=ok"));

  const stale = detectContextFreshness({
    intelligence: {
      scanId: "s1",
      scannedAt: "2026-01-01T00:00:00.000Z",
    },
    recentFileOperations: [
      { path: "src/lib/auth.ts", createdAt: "2026-01-02T00:00:00.000Z", status: "APPLIED" },
    ],
  });
  assert.equal(stale.isStale, true);
  assert.deepEqual(stale.filesModifiedSinceScan, ["src/lib/auth.ts"]);

  const bundle = buildMultiLayerContextBundle({
    query: "fix auth session",
    intelligence: null,
    conversationDecisions: [
      {
        id: "d1",
        title: "Choose session strategy",
        status: "submitted",
        selectedOptionLabel: "HTTP-only cookies",
        userResponse: null,
      },
    ],
    activeTask: {
      planId: "p1",
      title: "Harden auth",
      status: "approved",
      completedTasks: ["T1"],
      failedTasks: [],
      pendingTasks: ["T2"],
      modifiedFiles: ["src/lib/auth.ts"],
      lastVerificationSummary: "typecheck passed",
    },
    activeExecution: {
      executionId: "ex1",
      status: "running",
      currentTaskTitle: "Update middleware",
      recentErrors: [],
      recoveryAttempts: 1,
    },
  });
  assert.ok(bundle.formattedSection.includes("HTTP-only cookies"));
  assert.ok(bundle.formattedSection.includes("Harden auth"));
  assert.ok(bundle.formattedSection.includes("recoveryAttempts=1"));
});

test("Stage 9.5: Error intelligence parses TS/ESLint/module errors and escalates on sensitive areas or repeated signatures", () => {
  const tscDiag = diagnoseExecutionErrors({
    errorMessage: "Typecheck failed",
    stderr: "src/components/Foo.tsx(42,10): error TS2322: Type 'string' is not assignable to type 'number'.",
  });
  assert.equal(tscDiag.primaryCategory, "typescript");
  assert.equal(tscDiag.errors[0].file, "src/components/Foo.tsx");
  assert.equal(tscDiag.errors[0].line, 42);
  assert.equal(tscDiag.errors[0].code, "TS2322");
  assert.equal(tscDiag.shouldEscalate, false);

  const authDiag = diagnoseExecutionErrors({
    errorMessage: "Typecheck failed",
    stderr: "src/lib/auth.ts(10,5): error TS2345: Argument mismatch.",
  });
  assert.equal(authDiag.shouldEscalate, true);
  assert.ok(authDiag.escalationReason?.includes("authentication"));

  const repeatDiag = diagnoseExecutionErrors({
    errorMessage: "Typecheck failed",
    stderr: "src/components/Foo.tsx(42,10): error TS2322: Type 'string' is not assignable to type 'number'.",
    previousFailureSignatures: [tscDiag.failureSignature],
  });
  assert.equal(repeatDiag.shouldEscalate, true);
  assert.ok(repeatDiag.escalationReason?.includes("repeated"));

  const prompt = formatDiagnosisForRecovery(tscDiag);
  assert.ok(prompt.includes("TS2322"));
  assert.ok(prompt.includes("src/components/Foo.tsx:42"));
});

test("Stage 9.6, 9.7 & 9.8: Verification classification, recovery brief, and final report honesty", () => {
  assert.equal(
    classifyCompletionStatus({
      executionStatus: "completed",
      tasksFailed: 0,
      tasksBlocked: 0,
      verifications: [{ status: "passed" }],
    }),
    "verified"
  );
  assert.equal(
    classifyCompletionStatus({
      executionStatus: "completed",
      tasksFailed: 0,
      tasksBlocked: 0,
      verifications: [{ status: "passed" }, { status: "skipped" }],
    }),
    "partially_verified"
  );
  assert.equal(
    classifyCompletionStatus({
      executionStatus: "completed",
      tasksFailed: 0,
      tasksBlocked: 0,
      verifications: [{ status: "not_available" }],
    }),
    "completed_unverified"
  );
  assert.equal(
    classifyCompletionStatus({
      executionStatus: "completed",
      tasksFailed: 0,
      tasksBlocked: 0,
      verifications: [{ status: "failed" }],
    }),
    "failed"
  );

  const testPlan = buildChangeAwareTestPlan({
    intelligence: null,
    changedFiles: ["src/lib/a.ts"],
  });
  assert.deepEqual(testPlan.recommendedTestFiles, []);

  const brief = buildRecoveryBrief(
    {
      id: "ex-1",
      userId: "u-1",
      projectId: "p-1",
      conversationId: null,
      planId: null,
      planVersion: null,
      idempotencyKey: null,
      isRerun: false,
      rerunOfExecutionId: null,
      request: "Update auth",
      title: "Update auth",
      objective: "",
      status: "failed",
      source: "created",
      maxConcurrency: 1,
      currentTaskId: null,
      lastEventSeq: 3,
      taskCounts: {
        total: 2,
        pending: 0,
        ready: 0,
        running: 0,
        completed: 1,
        failed: 1,
        skipped: 0,
        blocked: 0,
        awaitingApproval: 0,
      },
      pendingApprovalCount: 0,
      errorCode: "TASK_FAILED",
      errorMessage: "Typecheck failed",
      approvedAt: null,
      startedAt: null,
      pausedAt: null,
      cancelledAt: null,
      completedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      maxAutoRecoveryAttempts: 2,
      maxTotalAttemptsPerTask: 3,
      maxToolCallsPerTask: 20,
      maxDurationMs: 900000,
      summary: null,
      tasks: [
        {
          id: "t1",
          executionId: "ex-1",
          planTaskId: null,
          taskKey: "TASK-1",
          title: "Edit helper",
          description: "",
          objective: "",
          dependencies: [],
          requiredTools: [],
          relevantFilePaths: [],
          riskLevel: "low",
          executionOrder: 1,
          status: "completed",
          attemptCount: 1,
          recoveryAttempts: 0,
          output: null,
          errorCode: null,
          errorMessage: null,
          verificationStatus: "passed",
          changesApplied: true,
          startedAt: null,
          completedAt: null,
          createdAt: "",
          updatedAt: "",
        },
        {
          id: "t2",
          executionId: "ex-1",
          planTaskId: null,
          taskKey: "TASK-2",
          title: "Run check",
          description: "",
          objective: "",
          dependencies: ["TASK-1"],
          requiredTools: [],
          relevantFilePaths: [],
          riskLevel: "high",
          executionOrder: 2,
          status: "failed",
          attemptCount: 2,
          recoveryAttempts: 1,
          output: null,
          errorCode: "VERIFICATION_FAILED",
          errorMessage: "tsc failed",
          verificationStatus: "failed",
          changesApplied: false,
          startedAt: null,
          completedAt: null,
          createdAt: "",
          updatedAt: "",
        },
      ],
      toolCalls: [
        {
          id: "tc1",
          executionId: "ex-1",
          taskId: "t1",
          toolName: "edit_file",
          riskCategory: "reversible_modification",
          status: "completed",
          input: { path: "src/lib/helper.ts" },
          output: null,
          errorCode: null,
          errorMessage: null,
          durationMs: 10,
          attempt: 1,
          requiresApproval: false,
          approvedAt: null,
          approvedByUserId: null,
          startedAt: null,
          completedAt: null,
          createdAt: "",
        },
      ],
      verifications: [],
      approvals: [],
      events: [
        {
          id: "e1",
          executionId: "ex-1",
          seq: 3,
          type: "task.failed",
          taskId: "t2",
          payload: {},
          createdAt: "2026-01-01T00:05:00.000Z",
        },
      ],
    },
    { rollbackAvailable: true }
  );

  assert.equal(brief.completedTasks.length, 1);
  assert.equal(brief.failedTasks.length, 1);
  assert.deepEqual(brief.modifiedFiles, ["src/lib/helper.ts"]);
  assert.equal(brief.rollbackAvailable, true);
  assert.equal(brief.lastCheckpoint?.seq, 3);

  const report = buildStage9DevelopmentReport({
    request: "Update auth",
    executionStatus: "completed",
    tasks: [
      {
        taskKey: "TASK-1",
        title: "Edit helper",
        status: "completed",
        recoveryAttempts: 1,
        riskLevel: "high",
        errorMessage: null,
      },
    ],
    filesCreated: [],
    filesModified: ["src/lib/helper.ts"],
    filesDeleted: [],
    verifications: [{ status: "passed", command: "npm run typecheck" }],
    remainingIssues: [],
  });
  assert.equal(report.completionClassification, "verified");
  assert.equal(report.filesChanged.total, 1);
  assert.equal(report.recoveryHistory.totalRecoveryAttempts, 1);
  assert.ok(report.riskSummary.length >= 2);
});

test("Stage 9 Security: new API routes enforce authentication and ownership checks", () => {
  const routes = [
    "src/app/api/projects/[projectId]/intelligence/query/route.ts",
    "src/app/api/projects/[projectId]/intelligence/impact/route.ts",
    "src/app/api/projects/[projectId]/agent/executions/[executionId]/report/route.ts",
  ];
  for (const rel of routes) {
    const src = fs.readFileSync(path.resolve(rel), "utf8");
    const hasAuth =
      src.includes("getServerSession") || src.includes("requireAuthorizedEngineRequest");
    assert.ok(hasAuth, `${rel} must enforce authentication`);
    const hasOwnership =
      src.includes("getLatestProjectIntelligence") ||
      src.includes("getOwnedAgentExecution");
    assert.ok(hasOwnership, `${rel} must enforce project ownership`);
  }
});
