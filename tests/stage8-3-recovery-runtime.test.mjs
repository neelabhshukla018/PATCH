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

function createInMemoryHarness({
  verificationStdout,
  verificationStderr = "",
  onExecuteSingleTask,
  initialTaskOverrides = {},
  initialToolCalls = [],
}) {
  const execId = "exec-reg-1";
  const taskId = "task-reg-1";
  const state = {
    execution: {
      id: execId,
      planId: "plan-reg-1",
      status: "RUNNING",
      approvedAt: new Date().toISOString(),
      maxAutoRecoveryAttempts: 1,
      maxTotalAttemptsPerTask: 3,
      maxToolCallsPerTask: 20,
      maxDurationMs: 60000,
      errorCode: null,
      errorMessage: null,
      summary: null,
    },
    tasks: [
      {
        id: taskId,
        executionId: execId,
        taskKey: "TASK-1",
        title: "Create nested test file",
        description: "Create src/explorer-sync-check/nested/test-file.ts",
        objective: "Create nested test file",
        dependencies: [],
        relevantFilePaths: ["src/explorer-sync-check/nested/test-file.ts"],
        status: "READY",
        executionOrder: 1,
        attemptCount: 0,
        recoveryAttempts: 0,
        changesApplied: false,
        verificationStatus: "PENDING",
        startedAt: null,
        completedAt: null,
        errorCode: null,
        errorMessage: null,
        ...initialTaskOverrides,
      },
    ],
    toolCalls: [...initialToolCalls],
    verifications: [],
    events: [],
    createFileCalls: 0,
    recoveryContextsReceived: [],
    executorInvocations: [],
  };

  const prismaMock = {
    $transaction: async (fn) => fn(prismaMock),
    agentExecution: {
      findUnique: async () => ({ ...state.execution }),
      findUniqueOrThrow: async () => ({
        ...state.execution,
        tasks: state.tasks.map((t) => ({ ...t })),
        toolCalls: state.toolCalls.map((c) => ({ ...c })),
        verifications: state.verifications.map((v) => ({ ...v })),
      }),
      update: async ({ data }) => {
        Object.assign(state.execution, data);
        return { ...state.execution };
      },
    },
    agentExecutionTask: {
      findMany: async () => state.tasks.map((t) => ({ ...t })),
      update: async ({ where, data }) => {
        const task = state.tasks.find((t) => t.id === where.id);
        Object.assign(task, data);
        return { ...task };
      },
    },
    agentToolCall: {
      findMany: async ({ where }) =>
        state.toolCalls.filter((c) => {
          if (where.executionId && c.executionId !== where.executionId) return false;
          if (where.taskId && c.taskId !== where.taskId) return false;
          if (where.status && c.status !== where.status) return false;
          if (where.toolName?.in && !where.toolName.in.includes(c.toolName)) return false;
          return true;
        }),
    },
    agentVerification: {
      findMany: async () => state.verifications.map((v) => ({ ...v })),
    },
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: prismaMock },
    "@/lib/projects/project-service": { validateProjectOwnership: async () => ({}) },
    "@/lib/projects/types": { toDbProjectSource: (s) => s.toUpperCase() },
    "@/lib/agent/engine/execution-events": {
      emitExecutionEvent: async (evt) => {
        state.events.push({ seq: state.events.length + 1, ...evt });
        return evt;
      },
    },
    "@/lib/agent/engine/execution-logger": {
      logExecutionError: () => {},
      logExecutionInfo: () => {},
      truncateAndScrubOutput: (v) => ({ value: v }),
    },
    "@/lib/agent/engine/task-executor": {
      executeSingleTask: async (input) => {
        state.executorInvocations.push({
          attempt: input.attempt,
          hasRecoveryContext: Boolean(input.recoveryContext),
          recoveryContext: input.recoveryContext ?? null,
        });
        if (input.recoveryContext) {
          state.recoveryContextsReceived.push(input.recoveryContext);
        }
        return onExecuteSingleTask(input, state);
      },
    },
    "@/lib/agent/engine/verification-engine": {
      runTaskVerification: async () => {
        const verif = {
          id: `verif-${state.verifications.length + 1}`,
          checkType: "test",
          command: "npm test",
          status: "FAILED",
          exitCode: 1,
          stdout: verificationStdout,
          stderr: verificationStderr,
          durationMs: 120,
          errorMessage: "Process exited with code 1.",
        };
        state.verifications.push(verif);
        return {
          overallStatus: "failed",
          verifications: [{ ...verif, status: "failed" }],
        };
      },
    },
  });

  const engine = loader.load("src/lib/agent/engine/execution-engine.ts");
  const manager = loader.load("src/lib/agent/engine/execution-manager.ts");
  const execState = loader.load("src/lib/agent/engine/execution-state.ts");
  const errorIntel = loader.load("src/lib/agent/intelligence/error-intelligence.ts");

  return { state, engine, manager, execState, errorIntel };
}

test("Runtime regression: mutation survives verification failure and recovery without duplicate create_file", async () => {
  const targetPath = "src/explorer-sync-check/nested/test-file.ts";
  const nonSensitiveTestFailure = `
✖ GET /api/items returns 200 (3.2ms)
ℹ tests 2
ℹ pass 1
ℹ fail 1

✖ failing tests:

test at tests/items.test.mjs:42:1
✖ GET /api/items returns 200 (3.2ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    expected: 200
    actual: 500
`;

  const { state, engine, manager, execState } = createInMemoryHarness({
    verificationStdout: nonSensitiveTestFailure,
    onExecuteSingleTask: async (input, st) => {
      if (input.attempt === 1) {
        // Attempt 1 succeeds in creating the file
        st.createFileCalls += 1;
        st.toolCalls.push({
          id: "tc-1",
          executionId: st.execution.id,
          taskId: st.tasks[0].id,
          toolName: "create_file",
          status: "COMPLETED",
          input: { path: targetPath, content: "export const ok = true;\n" },
          output: { ok: true },
          durationMs: 25,
          createdAt: new Date("2026-12-31T09:29:52Z"),
        });
        return {
          status: "completed",
          summary: "Created nested test file.",
          changesApplied: true,
          toolCallsExecuted: 1,
        };
      }

      // Attempt 2 (recovery): verify completed mutation history was passed
      assert.ok(input.recoveryContext, "Recovery attempt must receive recoveryContext");
      assert.ok(
        input.recoveryContext.includes("COMPLETED MUTATIONS (ALREADY APPLIED — DO NOT REPEAT):"),
        "Recovery context must include completed mutation header"
      );
      assert.ok(
        input.recoveryContext.includes(`create_file (${targetPath}) — status: completed`),
        "Recovery context must list the completed create_file mutation"
      );
      assert.ok(
        input.recoveryContext.includes("Do NOT repeat any successful operation listed above."),
        "Recovery context must forbid repeating successful mutations"
      );

      // Recovery inspects instead of recreating the file, and returns failed with changesApplied=false
      // (simulating a second attempt that did NOT apply new changes)
      return {
        status: "failed",
        summary: "",
        changesApplied: false,
        toolCallsExecuted: 1,
        errorCode: "TASK_DECLARED_FAILED",
        errorMessage: "Unrelated test failure in tests/items.test.mjs:42; did not recreate file or modify unrelated test.",
      };
    },
  });

  await engine.runTaskWithVerificationAndRecovery({
    userId: "user-1",
    projectId: "proj-1",
    execution: {
      ...state.execution,
      status: "running",
      approvedAt: new Date().toISOString(),
    },
    task: {
      ...state.tasks[0],
      status: "ready",
      verificationStatus: "pending",
    },
    signal: new AbortController().signal,
    approvedToolCallId: null,
  });

  // Assert recovery actually started on the same execution & task
  const recoveryEvents = state.events.filter((e) => e.type === "recovery.started");
  assert.equal(recoveryEvents.length, 1);
  assert.equal(recoveryEvents[0].executionId, state.execution.id);
  assert.equal(recoveryEvents[0].taskId, state.tasks[0].id);
  assert.equal(recoveryEvents[0].payload.failureKind, "unrelated_test_failure");
  assert.equal(recoveryEvents[0].payload.changesApplied, true);
  assert.equal(recoveryEvents[0].payload.completedMutationCount, 1);

  // Assert create_file was only called ONCE
  assert.equal(state.createFileCalls, 1);
  assert.equal(state.tasks[0].attemptCount, 2);
  assert.equal(state.tasks[0].recoveryAttempts, 1);

  // Assert cumulative changesApplied was NOT overwritten by attempt 2's false
  assert.equal(state.tasks[0].changesApplied, true);

  // Assert final outcome and report
  const hasAnyChangesApplied = state.tasks.some((t) => t.changesApplied);
  const outcome = execState.deriveExecutionOutcome(
    state.tasks.map((t) => t.status.toLowerCase()),
    false,
    hasAnyChangesApplied
  );
  assert.equal(outcome, "partially_completed");

  const report = await manager.buildAndSaveFinalReport(state.execution.id, outcome);
  assert.equal(report.status, "partially_completed");
  assert.equal(report.verifiedFacts.changesApplied, true);
  assert.deepEqual(report.verifiedFacts.filesCreated, [targetPath]);
  assert.ok(
    report.verifiedFacts.remainingIssues.some((issue) =>
      issue.includes("tests/items.test.mjs:42")
    )
  );
  assert.equal(state.execution.status, "PARTIALLY_COMPLETED");
});

test("Runtime regression: exact tests/jwt.test.mjs:58 failure is classified as test-only (non-sensitive), runs 1 bounded recovery attempt, and keeps changesApplied=true", async () => {
  const targetPath = "src/explorer-sync-check/nested/test-file.ts";
  const jwtTestOutput = `
> patch-express-verification@1.0.0 test
> node --test

✔ src\\explorer-sync-check\\nested\\test-file.ts (284.9449ms)
✖ JWT invalid formats (3.2414ms)
ℹ tests 7
ℹ pass 6
ℹ fail 1

✖ failing tests:

test at tests\\jwt.test.mjs:58:1
✖ JWT invalid formats (3.2414ms)
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /Invalid JWT signature/. Input:
  
  'Error: Invalid JWT structure'
    expected: /Invalid JWT signature/,
    actual: Error: Invalid JWT structure
`;

  const { state, engine, manager, errorIntel } = createInMemoryHarness({
    verificationStdout: jwtTestOutput,
    onExecuteSingleTask: async (input, st) => {
      if (input.attempt === 1) {
        st.createFileCalls += 1;
        st.toolCalls.push({
          id: "tc-jwt-1",
          executionId: st.execution.id,
          taskId: st.tasks[0].id,
          toolName: "create_file",
          status: "COMPLETED",
          input: { path: targetPath, content: 'export const explorerSyncCheck = "CREATED";\n' },
          output: { ok: true },
          durationMs: 20,
          createdAt: new Date("2026-12-31T09:29:52Z"),
        });
        return {
          status: "completed",
          summary: "Created nested test file.",
          changesApplied: true,
          toolCallsExecuted: 1,
        };
      }

      // Bounded recovery attempt runs with completed mutation history
      assert.ok(input.recoveryContext);
      assert.ok(input.recoveryContext.includes("COMPLETED MUTATIONS (ALREADY APPLIED — DO NOT REPEAT):"));
      assert.ok(input.recoveryContext.includes(targetPath));
      return {
        status: "failed",
        summary: "",
        changesApplied: false,
        toolCallsExecuted: 1,
        errorCode: "UNRELATED_TEST_FAILURE",
        errorMessage: "Unrelated JWT assertion mismatch in tests/jwt.test.mjs:58; left test untouched.",
      };
    },
  });

  // Verify classification directly: test-only assertion failure mentioning JWT MUST NOT escalate
  const diagnosis = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Verification failed after applying changes.",
    stdout: jwtTestOutput,
    recentlyModifiedFiles: [targetPath],
  });
  assert.equal(diagnosis.primaryCategory, "test");
  assert.equal(diagnosis.errors[0].file, "tests/jwt.test.mjs");
  assert.equal(diagnosis.errors[0].line, 58);
  assert.equal(diagnosis.errors[0].code, "ERR_ASSERTION");
  assert.equal(diagnosis.errors[0].affectsSensitiveArea, false);
  assert.equal(diagnosis.shouldEscalate, false);

  await engine.runTaskWithVerificationAndRecovery({
    userId: "user-1",
    projectId: "proj-1",
    execution: {
      ...state.execution,
      status: "running",
      approvedAt: new Date().toISOString(),
    },
    task: {
      ...state.tasks[0],
      status: "ready",
      verificationStatus: "pending",
    },
    signal: new AbortController().signal,
    approvedToolCallId: null,
  });

  // Because tests/jwt.test.mjs:58 is a test-only assertion failure on a non-sensitive change scope,
  // 1 bounded recovery attempt runs WITHOUT repeating create_file.
  const recoveryEvents = state.events.filter((e) => e.type === "recovery.started");
  assert.equal(recoveryEvents.length, 1);
  assert.equal(recoveryEvents[0].payload.failureKind, "unrelated_test_failure");
  assert.equal(state.createFileCalls, 1);
  assert.equal(state.tasks[0].attemptCount, 2);
  assert.equal(state.tasks[0].recoveryAttempts, 1);
  assert.equal(state.tasks[0].changesApplied, true);

  const taskFailedEvt = state.events.find((e) => e.type === "task.failed");
  assert.ok(taskFailedEvt);
  assert.equal(taskFailedEvt.payload.changesApplied, true);
  assert.equal(taskFailedEvt.payload.failureKind, "implementation_failure");

  // Even if caller mistakenly passes "failed" to buildAndSaveFinalReport,
  // completed create_file toolCall forces PARTIALLY_COMPLETED so report never contradicts itself
  const report = await manager.buildAndSaveFinalReport(state.execution.id, "failed");
  assert.equal(report.status, "partially_completed");
  assert.equal(report.verifiedFacts.changesApplied, true);
  assert.deepEqual(report.verifiedFacts.filesCreated, [targetPath]);
  assert.ok(
    report.verifiedFacts.remainingIssues.some((issue) =>
      issue.includes("tests/jwt.test.mjs:58")
    )
  );
  assert.equal(state.execution.status, "PARTIALLY_COMPLETED");
});

test("Negative regression: duplicate create_file failure preserves prior completed mutation and failure without mutations stays FAILED", async () => {
  const targetPath = "src/explorer-sync-check/nested/test-file.ts";
  // Case 1: task.changesApplied was corrupted to false in DB, but completed create_file exists in agentToolCalls
  const corruptedHarness = createInMemoryHarness({
    verificationStdout: "",
    initialTaskOverrides: { changesApplied: false, attemptCount: 1 },
    initialToolCalls: [
      {
        id: "tc-prev",
        executionId: "exec-reg-1",
        taskId: "task-reg-1",
        toolName: "create_file",
        status: "COMPLETED",
        input: { path: targetPath },
        output: { ok: true },
        durationMs: 10,
        createdAt: new Date("2026-12-31T09:29:52Z"),
      },
    ],
    onExecuteSingleTask: async () => ({
      status: "failed",
      summary: "",
      changesApplied: false,
      toolCallsExecuted: 1,
      errorCode: "TOOL_ERROR",
      errorMessage: `File "${targetPath}" already exists.`,
    }),
  });

  await corruptedHarness.engine.runTaskWithVerificationAndRecovery({
    userId: "user-1",
    projectId: "proj-1",
    execution: {
      ...corruptedHarness.state.execution,
      status: "running",
      approvedAt: new Date().toISOString(),
    },
    task: {
      ...corruptedHarness.state.tasks[0],
      status: "ready",
      verificationStatus: "pending",
    },
    signal: new AbortController().signal,
    approvedToolCallId: null,
  });

  assert.equal(corruptedHarness.state.tasks[0].changesApplied, true);

  // Case 2: failure with NO applied changes anywhere remains FAILED
  const cleanFailHarness = createInMemoryHarness({
    verificationStdout: "",
    onExecuteSingleTask: async () => ({
      status: "failed",
      summary: "",
      changesApplied: false,
      toolCallsExecuted: 1,
      errorCode: "POLICY_BLOCKED",
      errorMessage: "Command blocked by security policy.",
    }),
  });

  await cleanFailHarness.engine.runTaskWithVerificationAndRecovery({
    userId: "user-1",
    projectId: "proj-1",
    execution: {
      ...cleanFailHarness.state.execution,
      status: "running",
      approvedAt: new Date().toISOString(),
    },
    task: {
      ...cleanFailHarness.state.tasks[0],
      status: "ready",
      verificationStatus: "pending",
    },
    signal: new AbortController().signal,
    approvedToolCallId: null,
  });

  assert.equal(cleanFailHarness.state.tasks[0].changesApplied, false);
  const failOutcome = cleanFailHarness.execState.deriveExecutionOutcome(["failed"], false, false);
  assert.equal(failOutcome, "failed");
  const failReport = await cleanFailHarness.manager.buildAndSaveFinalReport(
    cleanFailHarness.state.execution.id,
    failOutcome
  );
  assert.equal(failReport.status, "failed");
  assert.equal(failReport.verifiedFacts.changesApplied, false);
  assert.equal(cleanFailHarness.state.execution.status, "FAILED");
});
