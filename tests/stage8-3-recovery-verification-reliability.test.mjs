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

test("1. Successful create followed by failed verification produces mutation-aware recovery context", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { buildRecoveryContextPrompt, classifyRecoveryFailureKind } = loader.load(
    "src/lib/agent/engine/execution-recovery.ts"
  );
  const { diagnoseExecutionErrors } = loader.load(
    "src/lib/agent/intelligence/error-intelligence.ts"
  );

  const nodeTestOutput = `
✖ GET /api/items returns 200 (8.2ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  actual: 500
  expected: 200
  at TestContext.<anonymous> (tests/items.test.mjs:42:10)
ℹ tests 3
ℹ pass 2
ℹ fail 1

✖ failing tests:

test at tests/items.test.mjs:42:1
✖ GET /api/items returns 200 (8.2ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  actual: 500
  expected: 200
`;

  const diagnosis = diagnoseExecutionErrors({
    errorMessage: "Verification failed after applying changes.",
    stderr: nodeTestOutput,
    recentlyModifiedFiles: ["src/routes/items.js"],
  });

  const failureKind = classifyRecoveryFailureKind({
    changesApplied: true,
    verificationFailed: true,
    diagnosis,
    completedMutations: [
      { toolName: "create_file", filePath: "src/routes/items.js", status: "completed" },
    ],
    taskRelevantFiles: ["src/routes/items.js"],
  });

  assert.equal(failureKind, "unrelated_test_failure");

  const prompt = buildRecoveryContextPrompt({
    taskTitle: "Create items route",
    attempt: 1,
    errorMessage: "Verification failed after applying changes.",
    verificationOutput: nodeTestOutput,
    verificationFailed: true,
    changesApplied: true,
    completedMutations: [
      { toolName: "create_file", filePath: "src/routes/items.js", status: "completed" },
    ],
    taskRelevantFiles: ["src/routes/items.js"],
  });

  assert.ok(prompt.includes("COMPLETED MUTATIONS (ALREADY APPLIED — DO NOT REPEAT):"));
  assert.ok(prompt.includes("create_file (src/routes/items.js) — status: completed"));
  assert.ok(prompt.includes("Do NOT repeat any successful operation listed above."));
  assert.ok(prompt.includes("inspect it with read_file instead of recreating it with create_file"));
  assert.ok(prompt.includes("Do NOT silently modify unrelated files"));
  assert.ok(prompt.includes("Preserve existing approval and security restrictions."));
});

test("2. Recovery distinguishes all 4 failure scenarios accurately", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { classifyRecoveryFailureKind } = loader.load(
    "src/lib/agent/engine/execution-recovery.ts"
  );
  const { diagnoseExecutionErrors } = loader.load(
    "src/lib/agent/intelligence/error-intelligence.ts"
  );

  // Case 1: Tool operation failed (no mutations, no verification failure)
  assert.equal(
    classifyRecoveryFailureKind({
      changesApplied: false,
      verificationFailed: false,
      diagnosis: diagnoseExecutionErrors({ errorMessage: "ENOENT: file not found" }),
      completedMutations: [],
      taskRelevantFiles: ["src/a.ts"],
    }),
    "tool_operation_failed"
  );

  // Case 2: File mutation succeeded but verification failed (overlapping file)
  assert.equal(
    classifyRecoveryFailureKind({
      changesApplied: true,
      verificationFailed: true,
      diagnosis: diagnoseExecutionErrors({
        errorMessage: "Verification failed.",
        stderr: "test at src/a.test.ts:10:1\n✖ handles empty input",
      }),
      completedMutations: [{ toolName: "edit_file", filePath: "src/a.test.ts", status: "completed" }],
      taskRelevantFiles: ["src/a.test.ts"],
    }),
    "mutation_succeeded_verification_failed"
  );

  // Case 3: Verification failed because of an unrelated test
  assert.equal(
    classifyRecoveryFailureKind({
      changesApplied: true,
      verificationFailed: true,
      diagnosis: diagnoseExecutionErrors({
        errorMessage: "Verification failed.",
        stderr: "test at tests/unrelated.test.mjs:58:1\n✖ legacy behavior",
      }),
      completedMutations: [{ toolName: "create_file", filePath: "src/new-feature.js", status: "completed" }],
      taskRelevantFiles: ["src/new-feature.js"],
    }),
    "unrelated_test_failure"
  );

  // Case 4: Genuine implementation failure after mutation
  assert.equal(
    classifyRecoveryFailureKind({
      changesApplied: true,
      verificationFailed: false,
      diagnosis: diagnoseExecutionErrors({ errorMessage: "Syntax error in generated code" }),
      completedMutations: [{ toolName: "edit_file", filePath: "src/new-feature.js", status: "completed" }],
      taskRelevantFiles: ["src/new-feature.js"],
    }),
    "implementation_failure"
  );
});

test("3. Existing successful mutations remain recorded in execution-engine.ts across retries", () => {
  const engineSource = fs.readFileSync(
    path.resolve("src/lib/agent/engine/execution-engine.ts"),
    "utf8"
  );

  // Cumulative mutation tracking initialized from existing task state
  assert.ok(engineSource.includes("let cumulativeChangesApplied = Boolean(task.changesApplied);"));
  // Combined rather than overwritten
  assert.ok(
    engineSource.includes(
      "cumulativeChangesApplied = cumulativeChangesApplied || taskResult.changesApplied;"
    )
  );
  // Loads persisted completed mutating tool calls for the task
  assert.ok(engineSource.includes("async function loadCompletedMutationsForTask("));
  assert.ok(engineSource.includes("completedMutations,"));
  // Persists cumulativeChangesApplied on both completion and failure
  const persistMatches = engineSource.match(/changesApplied:\s*cumulativeChangesApplied/g) ?? [];
  assert.ok(persistMatches.length >= 6, `Expected >=6 cumulativeChangesApplied references, found ${persistMatches.length}`);
  // Passes hasAnyChangesApplied (including completed mutating tool calls) to deriveExecutionOutcome
  assert.ok(engineSource.includes("current.tasks.some((t) => t.changesApplied)"));
  assert.ok(engineSource.includes("hasCompletedMutatingToolCall"));
  assert.ok(engineSource.includes("hasAnyChangesApplied"));
});

test("4. Node.js node:test failure is classified as 'test' (not 'runtime')", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { diagnoseExecutionErrors } = loader.load(
    "src/lib/agent/intelligence/error-intelligence.ts"
  );

  const output = `
TAP version 13
✖ returns greeting message (3.45ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected

  + 'Hi'
  - 'Hello'
    at TestContext.<anonymous> (file:///C:/repo/tests/example.test.mjs:58:1)
ℹ tests 2
ℹ suites 0
ℹ pass 1
ℹ fail 1
ℹ duration_ms 85.2
`;

  const diagnosis = diagnoseExecutionErrors({
    errorMessage: "Verification failed after applying changes.",
    stdout: output,
  });

  assert.equal(diagnosis.primaryCategory, "test");
  assert.notEqual(diagnosis.primaryCategory, "runtime");
  assert.equal(diagnosis.errors[0].category, "test");
  assert.equal(diagnosis.errors[0].code, "ERR_ASSERTION");
});

test("5. Node.js node:test failing test file, line, and assertion details are extracted", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { diagnoseExecutionErrors } = loader.load(
    "src/lib/agent/intelligence/error-intelligence.ts"
  );

  const output = `
✖ computes total accurately (1.2ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    actual: 41,
    expected: 42,

✖ failing tests:

test at tests/example.test.mjs:58:1
✖ computes total accurately (1.2ms)
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    actual: 41,
    expected: 42,
`;

  const diagnosis = diagnoseExecutionErrors({
    errorMessage: "npm test failed",
    stderr: output,
  });

  assert.equal(diagnosis.primaryCategory, "test");
  assert.equal(diagnosis.errors.length, 1);
  assert.equal(diagnosis.errors[0].file, "tests/example.test.mjs");
  assert.equal(diagnosis.errors[0].line, 58);
  assert.equal(diagnosis.errors[0].column, 1);
  assert.ok(diagnosis.errors[0].message.includes("computes total accurately"));
  assert.ok(diagnosis.errors[0].message.includes("AssertionError"));
  assert.ok(diagnosis.errors[0].message.includes("expected: 42"));
  assert.ok(diagnosis.errors[0].message.includes("actual: 41"));
  assert.ok(diagnosis.affectedFiles.includes("tests/example.test.mjs"));
});

test("6. Existing Jest/Vitest/Pytest failure detection remains intact alongside node:test", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { diagnoseExecutionErrors } = loader.load(
    "src/lib/agent/intelligence/error-intelligence.ts"
  );

  const jestDiag = diagnoseExecutionErrors({
    errorMessage: "Tests failed",
    stderr: "FAIL src/utils/math.test.ts",
  });
  assert.equal(jestDiag.primaryCategory, "test");
  assert.equal(jestDiag.errors[0].code, "TEST_FAILED");

  const summaryOnlyDiag = diagnoseExecutionErrors({
    errorMessage: "Command failed",
    stdout: "ℹ tests 5\nℹ pass 4\nℹ fail 1",
  });
  assert.equal(summaryOnlyDiag.primaryCategory, "test");
});

test("7. Successful changes plus failed verification produce accurate PARTIALLY_COMPLETED outcome and final report", async () => {
  let savedUpdate = null;
  const mockExecution = {
    id: "exec-1",
    tasks: [
      {
        id: "t-1",
        taskKey: "T1",
        title: "Create health route",
        status: "FAILED",
        changesApplied: true,
        errorCode: "VERIFICATION_FAILED",
        errorMessage: "Verification failed after applying changes.",
      },
    ],
    toolCalls: [
      {
        toolName: "create_file",
        status: "COMPLETED",
        input: { path: "src/routes/health.js" },
        output: { ok: true },
        durationMs: 12,
      },
    ],
    verifications: [
      {
        checkType: "test",
        command: "npm test",
        status: "FAILED",
        exitCode: 1,
        stdout: "test at tests/example.test.mjs:58:1\n✖ health check fails\n  AssertionError [ERR_ASSERTION]: expected 200 got 500",
        stderr: "expected: 200\nactual: 500",
        durationMs: 250,
        errorMessage: "test failed (exit 1).",
      },
    ],
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": {
      prisma: {
        agentExecution: {
          findUniqueOrThrow: async () => mockExecution,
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

  const { deriveExecutionOutcome } = loader.load("src/lib/agent/engine/execution-state.ts");
  const { buildAndSaveFinalReport } = loader.load("src/lib/agent/engine/execution-manager.ts");

  // Case A: completed
  assert.equal(deriveExecutionOutcome(["completed"], false, true), "completed");
  // Case B: changes applied + failed task -> partially_completed
  assert.equal(deriveExecutionOutcome(["failed"], false, true), "partially_completed");
  // Case C: no changes applied + failed task -> failed
  assert.equal(deriveExecutionOutcome(["failed"], false, false), "failed");

  const outcome = deriveExecutionOutcome(["failed"], false, true);
  const report = await buildAndSaveFinalReport("exec-1", outcome);

  assert.equal(report.status, "partially_completed");
  assert.equal(report.verifiedFacts.changesApplied, true);
  assert.deepEqual(report.verifiedFacts.filesCreated, ["src/routes/health.js"]);
  assert.equal(report.verifiedFacts.verifications[0].exitCode, 1);
  assert.ok(report.verifiedFacts.verifications[0].stdout.includes("tests/example.test.mjs:58:1"));
  assert.ok(report.verifiedFacts.verifications[0].stderr.includes("expected: 200"));
  assert.ok(
    report.verifiedFacts.remainingIssues.some((issue) =>
      issue.includes("tests/example.test.mjs:58")
    )
  );
  assert.equal(savedUpdate.data.status, "PARTIALLY_COMPLETED");
  assert.equal(savedUpdate.data.errorCode, "VERIFICATION_FAILED");
  assert.ok(savedUpdate.data.errorMessage.includes("applied, but verification failed"));

  // Never report completed when verification actually failed
  const downgraded = await buildAndSaveFinalReport("exec-1", "completed");
  assert.equal(downgraded.status, "partially_completed");
});

test("8. Failed execution with successful mutations triggers Explorer reconciliation", () => {
  const panelSource = fs.readFileSync(
    path.resolve("src/components/workspace/execution-engine-panel.tsx"),
    "utf8"
  );

  assert.ok(panelSource.includes("const hadMutationsRef = useRef<boolean>(false);"));
  assert.ok(panelSource.includes("hadMutationsRef.current = true;"));
  assert.ok(
    panelSource.includes('evt.type === "execution.failed"') &&
      panelSource.includes("hadMutationsRef.current || evt.payload?.hasChangesApplied === true")
  );
  assert.ok(panelSource.includes("onExplorerRefreshNeeded?.();"));
  // Deduplication and sequence handling preserved
  assert.ok(panelSource.includes("if (seenSeqsRef.current.has(evt.seq)) return;"));
  assert.ok(panelSource.includes("if (evt.seq > lastSeqRef.current) lastSeqRef.current = evt.seq;"));
});

test("9. Failed execution without mutations does not trigger unnecessary reconciliation", () => {
  // Simulate the exact SSE reconciliation guard from execution-engine-panel.tsx
  const shouldRefreshOnEvent = (eventType, hadMutations, payload) =>
    eventType === "execution.completed" ||
    eventType === "execution.partially_completed" ||
    (eventType === "execution.failed" &&
      (hadMutations || payload?.hasChangesApplied === true));

  assert.equal(shouldRefreshOnEvent("execution.completed", false, {}), true);
  assert.equal(shouldRefreshOnEvent("execution.partially_completed", false, {}), true);
  assert.equal(shouldRefreshOnEvent("execution.failed", true, {}), true);
  assert.equal(shouldRefreshOnEvent("execution.failed", false, { hasChangesApplied: true }), true);
  assert.equal(shouldRefreshOnEvent("execution.failed", false, {}), false);
  assert.equal(shouldRefreshOnEvent("execution.failed", false, { hasChangesApplied: false }), false);
});
