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

test("Timeout pipeline: command-specific defaults and maxes flow cleanly through policy and history persistence", async () => {
  const capturedRows = [];
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": {
      prisma: {
        commandExecution: {
          create: async ({ data }) => {
            const row = {
              id: `cmd-${capturedRows.length + 1}`,
              ...data,
              stdout: "",
              stderr: "",
              stdoutTruncated: false,
              stderrTruncated: false,
              exitCode: null,
              signal: null,
              durationMs: null,
              approvedAt: null,
              approvedByUserId: null,
              cancelledAt: null,
              cancelledByUserId: null,
              createdAt: new Date(),
              startedAt: null,
              completedAt: null,
              updatedAt: new Date(),
            };
            capturedRows.push(row);
            return row;
          },
        },
      },
    },
  });

  const types = loader.load("src/lib/agent/execution/execution-types.ts");
  const policy = loader.load("src/lib/agent/execution/command-policy.ts");
  const history = loader.load("src/lib/agent/execution/execution-history.ts");

  const cases = [
    { command: "npx", args: ["tsc", "--noEmit"], expectedCat: "typecheck", defaultMs: 90_000, maxMs: 180_000 },
    { command: "npm", args: ["test"], expectedCat: "test", defaultMs: 90_000, maxMs: 300_000 },
    { command: "npm", args: ["run", "lint"], expectedCat: "lint", defaultMs: 60_000, maxMs: 180_000 },
    { command: "npm", args: ["run", "build"], expectedCat: "build", defaultMs: 180_000, maxMs: 420_000 },
    { command: "node", args: ["--version"], expectedCat: "generic", defaultMs: 30_000, maxMs: 120_000 },
    { command: "npm", args: ["install"], expectedCat: "install", defaultMs: 600_000, maxMs: 1_800_000 },
  ];

  for (const tc of cases) {
    const limits = types.getCommandTimeoutLimits(tc.command, tc.args, {});
    assert.equal(limits.category, tc.expectedCat);
    assert.equal(limits.defaultMs, tc.defaultMs);
    assert.equal(limits.maxMs, tc.maxMs);

    // Policy applies configured default
    const defaultDecision = policy.evaluateCommandPolicy({
      command: tc.command,
      args: tc.args,
    });
    assert.equal(defaultDecision.allowed, true);
    assert.equal(defaultDecision.timeoutMs, tc.defaultMs, `default mismatch for ${tc.expectedCat}`);

    // Policy clamps excessive timeout to category max
    const maxDecision = policy.evaluateCommandPolicy({
      command: tc.command,
      args: tc.args,
      timeoutMs: 9_999_999,
    });
    assert.equal(maxDecision.timeoutMs, tc.maxMs, `max mismatch for ${tc.expectedCat}`);

    // History persistence MUST preserve category default AND category max (not clamp to 120s!)
    const persistedDefault = await history.createExecutionRecord({
      projectId: "proj-1",
      userId: "user-1",
      source: "CREATED",
      provider: "created-isolated",
      command: tc.command,
      args: tc.args,
      displayCommand: `${tc.command} ${tc.args.join(" ")}`,
      workingDirectory: ".",
      riskLevel: "read_only",
      status: "queued",
      requiresApproval: false,
      timeoutMs: defaultDecision.timeoutMs,
    });
    assert.equal(persistedDefault.timeoutMs, tc.defaultMs, `history default clamp bug for ${tc.expectedCat}`);

    const persistedMax = await history.createExecutionRecord({
      projectId: "proj-1",
      userId: "user-1",
      source: "CREATED",
      provider: "created-isolated",
      command: tc.command,
      args: tc.args,
      displayCommand: `${tc.command} ${tc.args.join(" ")}`,
      workingDirectory: ".",
      riskLevel: "read_only",
      status: "queued",
      requiresApproval: false,
      timeoutMs: maxDecision.timeoutMs,
    });
    assert.equal(persistedMax.timeoutMs, tc.maxMs, `history max clamp bug for ${tc.expectedCat}`);

    // Invalid timeout values are safely clamped to MIN_COMMAND_TIMEOUT_MS
    const minDecision = policy.evaluateCommandPolicy({
      command: tc.command,
      args: tc.args,
      timeoutMs: -500,
    });
    assert.equal(minDecision.timeoutMs, types.MIN_COMMAND_TIMEOUT_MS);
  }
});

test("Process manager: distinguishes completed, exit_code, timed_out, and cancelled with real timeout enforcement", async () => {
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");

  const spawnCalls = [];
  const spawnMock = (cmd, args, opts) => {
    spawnCalls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.pid = 10000 + spawnCalls.length;
    child.exitCode = null;
    child.killed = false;
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      child.killed = true;
      child.exitCode = 1;
      setTimeout(() => {
        child.emit("exit", 1, "SIGTERM");
        child.emit("close", 1, "SIGTERM");
      }, 10);
      return true;
    };

    const mode = args[0];
    if (mode === "slow-pass") {
      setTimeout(() => {
        child.stdout.write("done-after-wait");
        child.stdout.end();
        child.exitCode = 0;
        child.emit("exit", 0, null);
        child.emit("close", 0, null);
      }, 180);
    } else if (mode === "exit-fail") {
      setTimeout(() => {
        child.stderr.write("assertion failed");
        child.stderr.end();
        child.exitCode = 2;
        child.emit("exit", 2, null);
        child.emit("close", 2, null);
      }, 30);
    }
    // "hang" and "cancel-me" stay alive until killed by timeout or AbortSignal
    return child;
  };

  const loader = createTsLoader({
    "server-only": {},
    "node:child_process": { spawn: spawnMock },
    "@/lib/agent/execution/environment-detector": {
      resolveShellFreeInvocation: (command, args) => ({
        executable: command,
        args,
        exists: true,
      }),
    },
  });

  const { runManagedProcess } = loader.load("src/lib/agent/execution/process-manager.ts");

  // 1. Completed after waiting (not prematurely terminated)
  const completed = await runManagedProcess({
    executionId: "pm-1",
    userId: "user-1",
    command: "npx",
    args: ["slow-pass"],
    cwd: ROOT,
    workspaceRoot: ROOT,
    timeoutMs: 2_000,
  });
  assert.equal(completed.status, "completed");
  assert.equal(completed.exitCode, 0);
  assert.equal(completed.stdout, "done-after-wait");

  // 2. Non-zero exit code
  const exited = await runManagedProcess({
    executionId: "pm-2",
    userId: "user-1",
    command: "npm",
    args: ["exit-fail"],
    cwd: ROOT,
    workspaceRoot: ROOT,
    timeoutMs: 2_000,
  });
  assert.equal(exited.status, "failed");
  assert.equal(exited.exitCode, 2);
  assert.equal(exited.errorCode, "NON_ZERO_EXIT");

  // 3. Timed out when exceeding configured timeoutMs
  const timedOut = await runManagedProcess({
    executionId: "pm-3",
    userId: "user-1",
    command: "npx",
    args: ["hang"],
    cwd: ROOT,
    workspaceRoot: ROOT,
    timeoutMs: 80,
  });
  assert.equal(timedOut.status, "timed_out");
  assert.equal(timedOut.errorCode, "TIMEOUT");

  // 4. Cancelled independently of timeout
  const ac = new AbortController();
  const cancelPromise = runManagedProcess({
    executionId: "pm-4",
    userId: "user-1",
    command: "npx",
    args: ["cancel-me"],
    cwd: ROOT,
    workspaceRoot: ROOT,
    timeoutMs: 90_000,
    signal: ac.signal,
  });
  setTimeout(() => ac.abort(), 50);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.errorCode, "CANCELLED");
});

test("Final report records both rename paths and create_directory while preserving partial completion", async () => {
  let savedUpdate = null;
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": {
      prisma: {
        agentExecution: {
          findUniqueOrThrow: async () => ({
            id: "exec-rename-1",
            tasks: [
              {
                id: "t-1",
                taskKey: "TASK-1",
                title: "Rename and scaffold",
                status: "FAILED",
                changesApplied: true,
                errorCode: "VERIFICATION_FAILED",
                errorMessage: "Verification failed after applying changes.",
              },
            ],
            toolCalls: [
              {
                toolName: "create_directory",
                status: "COMPLETED",
                input: { path: "src/features/reports" },
                output: { success: true },
                durationMs: 12,
              },
              {
                toolName: "rename_file",
                status: "COMPLETED",
                input: { oldPath: "src/old.ts", newPath: "src/features/reports/new.ts" },
                output: { success: true },
                durationMs: 18,
              },
              {
                toolName: "delete_file",
                status: "COMPLETED",
                input: { path: "src/obsolete.ts" },
                output: { success: true },
                durationMs: 9,
              },
            ],
            verifications: [
              {
                checkType: "test",
                command: "npm test",
                status: "FAILED",
                exitCode: 1,
                stdout: "✖ test failed",
                stderr: "",
                durationMs: 500,
                errorMessage: "exit 1",
              },
            ],
          }),
          update: async (args) => {
            savedUpdate = args;
            return args;
          },
        },
      },
    },
    "@/lib/projects/project-service": { validateProjectOwnership: async () => ({}) },
    "@/lib/projects/types": { toDbProjectSource: (s) => s.toUpperCase() },
    "@/lib/agent/engine/execution-events": { emitExecutionEvent: async () => ({}) },
  });

  const { buildAndSaveFinalReport } = loader.load("src/lib/agent/engine/execution-manager.ts");
  const report = await buildAndSaveFinalReport("exec-rename-1", "failed");

  assert.equal(report.status, "partially_completed");
  assert.equal(report.verifiedFacts.changesApplied, true);
  assert.deepEqual(report.verifiedFacts.filesCreated, ["src/features/reports"]);
  assert.deepEqual(report.verifiedFacts.filesModified, ["src/old.ts", "src/features/reports/new.ts"]);
  assert.deepEqual(report.verifiedFacts.filesDeleted, ["src/obsolete.ts"]);
  assert.equal(savedUpdate.data.status, "PARTIALLY_COMPLETED");
});

test("Sensitive-area escalation: positive security cases escalate while test-only JWT assertion does not", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { diagnoseExecutionErrors } = loader.load("src/lib/agent/intelligence/error-intelligence.ts");

  // Negative case: test-only JWT assertion mismatch
  const testOnly = diagnoseExecutionErrors({
    errorMessage: "Verification failed after applying changes.",
    stdout: `
test at tests/jwt.test.mjs:58:1
✖ JWT invalid formats (1.0ms)
  AssertionError [ERR_ASSERTION]: expected /Invalid JWT signature/, actual: Error: Invalid JWT structure
`,
    recentlyModifiedFiles: ["src/explorer-sync-check/safe-file.ts"],
  });
  assert.equal(testOnly.shouldEscalate, false);

  // Positive cases: actual security-sensitive implementation changes / paths
  const sensitiveCases = [
    ["src/jwt.ts"],
    ["src/lib/auth/session.ts"],
    ["src/middleware/rbac.ts"],
    [".env.local"],
    ["prisma/schema.prisma"],
    ["prisma/migrations/20261231_auth/migration.sql"],
  ];

  for (const files of sensitiveCases) {
    const diag = diagnoseExecutionErrors({
      errorMessage: "Verification failed after applying changes.",
      recentlyModifiedFiles: files,
    });
    assert.equal(diag.shouldEscalate, true, `Expected escalation for ${files.join(",")}`);
    assert.ok(diag.escalationReason);
  }
});

test("Shared status-presentation: elapsed time fallback, freezing, running verification guard, and deduplication", () => {
  const loader = createTsLoader({ "server-only": {} });
  const sp = loader.load("src/lib/agent/engine/status-presentation.ts");

  // Fallback to createdAt when startedAt is null (like 6a633a9c)
  const elapsedFallback = sp.computeExecutionElapsedMs(
    {
      status: "partially_completed",
      startedAt: null,
      completedAt: "2026-12-31T09:57:34.132Z",
      createdAt: "2026-12-31T09:56:28.755Z",
    },
    new Date("2026-12-31T12:00:00.000Z").getTime()
  );
  assert.equal(elapsedFallback, 65377);
  assert.equal(sp.formatElapsedDuration(elapsedFallback), "1m 5s");

  // Frozen at completedAt (does not tick)
  const t1 = sp.computeExecutionElapsedMs(
    {
      status: "completed",
      startedAt: "2026-12-31T09:00:00.000Z",
      completedAt: "2026-12-31T09:00:45.000Z",
    },
    new Date("2026-12-31T09:05:00.000Z").getTime()
  );
  assert.equal(t1, 45000);

  // Never display completed while verification is running
  assert.equal(
    sp.getDisplayExecutionStatus({
      status: "completed",
      verifications: [{ status: "running" }],
    }),
    "running"
  );

  // Deduplication preserves unique ascending seq
  const merged = sp.mergeUniqueExecutionEvents(
    [{ seq: 1, type: "task.started" }, { seq: 2, type: "tool.started" }],
    [{ seq: 2, type: "tool.started" }, { seq: 3, type: "tool.completed" }]
  );
  assert.deepEqual(
    merged.map((e) => e.seq),
    [1, 2, 3]
  );
});
