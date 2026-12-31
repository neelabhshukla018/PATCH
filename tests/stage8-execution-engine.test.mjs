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
    return { kind: "external", specifier };
  }

  function load(filePath) {
    const absPath = path.resolve(filePath);
    if (cache.has(absPath)) return cache.get(absPath).exports;

    const source = fs.readFileSync(absPath, "utf8");
    const transpiled = ts.transpileModule(source, {
      fileName: absPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        strict: true,
      },
    });

    const mod = { exports: {} };
    cache.set(absPath, mod);

    const req = (specifier) => {
      const target = resolveTarget(specifier, path.dirname(absPath));
      if (target.kind === "mock") return target.value;
      if (target.kind === "file") return load(target.filePath);
      return Module.createRequire(absPath)(target.specifier);
    };

    const fn = new Function("require", "module", "exports", "__filename", "__dirname", transpiled.outputText);
    fn(req, mod, mod.exports, absPath, path.dirname(absPath));
    return mod.exports;
  }

  return { load };
}

const { load } = createTsLoader({
  "server-only": {},
  "@/lib/prisma": { prisma: {} },
});

const state = load("src/lib/agent/engine/execution-state.ts");
const scheduler = load("src/lib/agent/engine/task-scheduler.ts");
const policy = load("src/lib/agent/engine/execution-policy.ts");
const recovery = load("src/lib/agent/engine/execution-recovery.ts");
const verification = load("src/lib/agent/engine/verification-engine.ts");
const logger = load("src/lib/agent/engine/execution-logger.ts");

test("Execution state machine allows valid transitions and rejects invalid ones", () => {
  assert.equal(state.canTransitionExecutionState("pending", "awaiting_approval"), true);
  assert.equal(state.canTransitionExecutionState("awaiting_approval", "approved"), true);
  assert.equal(state.canTransitionExecutionState("approved", "running"), true);
  assert.equal(state.canTransitionExecutionState("running", "paused"), true);
  assert.equal(state.canTransitionExecutionState("paused", "running"), true);
  assert.equal(state.canTransitionExecutionState("running", "recovering"), true);
  assert.equal(state.canTransitionExecutionState("running", "completed"), true);
  assert.equal(state.canTransitionExecutionState("running", "cancelled"), true);

  assert.equal(state.canTransitionExecutionState("awaiting_approval", "completed"), false);
  assert.equal(state.canTransitionExecutionState("completed", "running"), false);
  assert.equal(state.canTransitionExecutionState("cancelled", "completed"), false);
  assert.equal(state.canTransitionExecutionState("cancelled", "running"), false);

  assert.throws(
    () => state.assertExecutionStateTransition("completed", "running"),
    /Invalid execution state transition/
  );
});

test("Task state machine validates legal task transitions", () => {
  assert.equal(state.canTransitionTaskState("pending", "ready"), true);
  assert.equal(state.canTransitionTaskState("ready", "running"), true);
  assert.equal(state.canTransitionTaskState("running", "completed"), true);
  assert.equal(state.canTransitionTaskState("running", "failed"), true);
  assert.equal(state.canTransitionTaskState("failed", "ready"), true);
  assert.equal(state.canTransitionTaskState("completed", "failed"), false);
  assert.equal(state.canTransitionTaskState("skipped", "running"), false);
});

test("Execution outcome never reports cancelled as completed", () => {
  assert.equal(state.deriveExecutionOutcome(["completed", "completed"], true), "cancelled");
  assert.equal(state.deriveExecutionOutcome(["completed", "skipped"], false), "completed");
  assert.equal(state.deriveExecutionOutcome(["completed", "failed", "blocked"], false), "partially_completed");
  assert.equal(state.deriveExecutionOutcome(["failed", "blocked"], false), "failed");
});

test("Task scheduler detects cycles and rejects invalid DAGs", () => {
  const cyclic = [
    { id: "1", taskKey: "T1", dependencies: ["T2"], relevantFilePaths: [], status: "pending", executionOrder: 1 },
    { id: "2", taskKey: "T2", dependencies: ["T1"], relevantFilePaths: [], status: "pending", executionOrder: 2 },
  ];
  assert.throws(() => scheduler.validateExecutionDag(cyclic), /Circular dependency|cycle/i);

  const missing = [
    { id: "1", taskKey: "T1", dependencies: ["T99"], relevantFilePaths: [], status: "pending", executionOrder: 1 },
  ];
  assert.throws(() => scheduler.validateExecutionDag(missing), /unknown task/i);
});

test("Task scheduler respects DAG dependencies, sequential default, and parallel file safety", () => {
  const tasks = [
    { id: "1", taskKey: "T1", dependencies: [], relevantFilePaths: ["a.ts"], status: "ready", executionOrder: 1 },
    { id: "2", taskKey: "T2", dependencies: [], relevantFilePaths: ["a.ts"], status: "ready", executionOrder: 2 },
    { id: "3", taskKey: "T3", dependencies: [], relevantFilePaths: ["b.ts"], status: "ready", executionOrder: 3 },
    { id: "4", taskKey: "T4", dependencies: ["T1"], relevantFilePaths: ["c.ts"], status: "pending", executionOrder: 4 },
  ];

  // Sequential default returns only 1 task
  const seq = scheduler.selectNextRunnableTasks(tasks, 1);
  assert.equal(seq.length, 1);
  assert.equal(seq[0].taskKey, "T1");

  // Parallel skips T2 (overlaps a.ts with T1) and picks T3 (disjoint b.ts), never T4 (blocked on T1)
  const par = scheduler.selectNextRunnableTasks(tasks, 2);
  assert.deepEqual(par.map((t) => t.taskKey), ["T1", "T3"]);

  // Duplicate execution guard: when T1 is running, maxConcurrency=1 returns empty
  const runningTasks = tasks.map((t) => (t.taskKey === "T1" ? { ...t, status: "running" } : t));
  assert.deepEqual(scheduler.selectNextRunnableTasks(runningTasks, 1), []);
});

test("Failure blocks transitive dependents and preserves independent tasks", () => {
  const tasks = [
    { id: "1", taskKey: "T1", dependencies: [], relevantFilePaths: [], status: "failed", executionOrder: 1 },
    { id: "2", taskKey: "T2", dependencies: ["T1"], relevantFilePaths: [], status: "pending", executionOrder: 2 },
    { id: "3", taskKey: "T3", dependencies: ["T2"], relevantFilePaths: [], status: "pending", executionOrder: 3 },
    { id: "4", taskKey: "T4", dependencies: [], relevantFilePaths: [], status: "completed", executionOrder: 4 },
  ];

  const blocked = scheduler.findTransitiveDependents(tasks, "T1");
  assert.deepEqual(blocked.map((t) => t.taskKey), ["T2", "T3"]);
});

test("Tool execution policy enforces risk categories, GitHub read-only, and approval boundaries", () => {
  const readEval = policy.evaluateToolExecutionPolicy("read_file", { path: "src/index.ts" });
  assert.equal(readEval.allowed, true);
  assert.equal(readEval.riskCategory, "read_only");
  assert.equal(readEval.requiresApproval, false);

  const editApproved = policy.evaluateToolExecutionPolicy("edit_file", { path: "src/index.ts" }, { source: "created", planApproved: true });
  assert.equal(editApproved.allowed, true);
  assert.equal(editApproved.requiresApproval, false);

  const editUnapproved = policy.evaluateToolExecutionPolicy("edit_file", { path: "src/index.ts" }, { source: "created", planApproved: false });
  assert.equal(editUnapproved.requiresApproval, true);

  const githubEdit = policy.evaluateToolExecutionPolicy("edit_file", { path: "src/index.ts" }, { source: "github", planApproved: true });
  assert.equal(githubEdit.allowed, false);

  const deleteEval = policy.evaluateToolExecutionPolicy("delete_file", { path: "src/old.ts" }, { source: "created", planApproved: true });
  assert.equal(deleteEval.allowed, true);
  assert.equal(deleteEval.riskCategory, "destructive_operation");
  assert.equal(deleteEval.requiresApproval, true);

  const installEval = policy.evaluateToolExecutionPolicy("run_command", { command: "npm", args: ["install"] });
  assert.equal(installEval.allowed, true);
  assert.equal(installEval.riskCategory, "dependency_install");
  assert.equal(installEval.requiresApproval, true);

  const dangerousEval = policy.evaluateToolExecutionPolicy("run_command", { command: "rm", args: ["-rf", "/"] });
  assert.equal(dangerousEval.allowed, false);
  assert.equal(dangerousEval.riskCategory, "dangerous_operation");
});

test("Secret scrubbing redacts tokens and sensitive keys", () => {
  const scrubbed = policy.scrubSecretsFromValue({
    apiKey: "super-secret",
    output: "Connecting to postgres://user:mypassword@host/db with ghp_1234567890abcdefghij",
  });
  assert.equal(scrubbed.apiKey, "[REDACTED]");
  assert.equal(scrubbed.output.includes("mypassword"), false);
  assert.equal(scrubbed.output.includes("ghp_1234567890abcdefghij"), false);

  const truncated = logger.truncateAndScrubOutput("x".repeat(500), 100);
  assert.equal(truncated.truncated, true);
});

test("Verification discovery detects Node, TypeScript, and Python checks honestly", () => {
  const nodeChecks = verification.discoverVerificationChecks({
    primaryLanguage: "TypeScript",
    scripts: { typecheck: "tsc --noEmit", lint: "eslint .", test: "node --test" },
    hasTsConfig: true,
  });
  assert.deepEqual(
    nodeChecks.map((c) => c.checkType),
    ["typecheck", "lint", "test"]
  );

  const pyChecks = verification.discoverVerificationChecks({
    primaryLanguage: "Python",
    hasPyproject: true,
  });
  assert.deepEqual(pyChecks.map((c) => c.checkType), ["pytest"]);

  const emptyChecks = verification.discoverVerificationChecks({
    primaryLanguage: "Markdown",
    scripts: { test: 'echo "Error: no test specified" && exit 1' },
  });
  assert.equal(emptyChecks.length, 0);
});

test("Recovery policy bounds retries and blocks auto-retry of destructive or cancelled tasks", () => {
  const ok = recovery.evaluateTaskRecoveryPolicy({
    attemptCount: 1,
    recoveryAttempts: 0,
    maxAutoRecoveryAttempts: 2,
    maxTotalAttemptsPerTask: 3,
    wasCancelled: false,
  });
  assert.equal(ok.shouldAutoRetry, true);

  const exhausted = recovery.evaluateTaskRecoveryPolicy({
    attemptCount: 3,
    recoveryAttempts: 2,
    maxAutoRecoveryAttempts: 2,
    maxTotalAttemptsPerTask: 3,
    wasCancelled: false,
  });
  assert.equal(exhausted.shouldAutoRetry, false);

  const cancelled = recovery.evaluateTaskRecoveryPolicy({
    attemptCount: 1,
    recoveryAttempts: 0,
    maxAutoRecoveryAttempts: 2,
    maxTotalAttemptsPerTask: 3,
    wasCancelled: true,
  });
  assert.equal(cancelled.shouldAutoRetry, false);

  const destructive = recovery.evaluateTaskRecoveryPolicy({
    attemptCount: 1,
    recoveryAttempts: 0,
    maxAutoRecoveryAttempts: 2,
    maxTotalAttemptsPerTask: 3,
    wasCancelled: false,
    lastRiskCategory: "destructive_operation",
  });
  assert.equal(destructive.shouldAutoRetry, false);
  assert.equal(destructive.requiresRenewedApproval, true);
});


