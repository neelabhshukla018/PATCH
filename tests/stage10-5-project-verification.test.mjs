import assert from "node:assert/strict";
import { spawn } from "node:child_process";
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
  return { loadFile };
}

const loader = createTsLoader({ "server-only": {} });
const planner = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-planner.ts")
);
const lifecycle = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-lifecycle.ts")
);
const analyzer = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-failure-analyzer.ts")
);
const scheduler = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-scheduler.ts")
);
const reporter = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-report.ts")
);
const schema = loader.loadFile(
  path.join(SRC_DIR, "lib/agent/verification/verification-schema.ts")
);

function execRealNode(cwd, args, timeoutMs = 5000, signal) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(process.execPath, args, { cwd, shell: false });
    let stdout = "";
    let stderr = "";
    let finished = false;
    let timedOut = false;
    let cancelled = false;

    const done = (status, exitCode) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({
        status,
        exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - start,
      });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      done("timed_out", null);
    }, timeoutMs);

    const onAbort = () => {
      cancelled = true;
      child.kill("SIGKILL");
      done("cancelled", null);
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (d) => (stdout += d.toString()));
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("close", (code) => {
      if (timedOut || cancelled) return;
      done(code === 0 ? "completed" : "failed", code);
    });
    child.on("error", (err) => {
      if (timedOut || cancelled) return;
      stderr += err.message;
      done("not_available", null);
    });
  });
}

// ---------------------------------------------------------------------------
// 1. Selection Engine
// ---------------------------------------------------------------------------

test("Selection engine selects TS, ESLint, test, and build for high-risk auth change", () => {
  const plan = planner.buildVerificationPlan({
    runId: "run-1",
    projectId: "proj-1",
    source: "CREATED",
    primaryLanguage: "TypeScript",
    packageManager: "npm",
    scripts: {
      typecheck: "tsc --noEmit",
      lint: "eslint .",
      test: "node --test",
      "test:integration": "node --test tests/int.test.mjs",
      build: "next build",
    },
    files: ["package.json", "tsconfig.json", "src/auth/jwt.ts", "tests/auth.test.ts"],
    hasTsConfig: true,
    hasEslintConfig: true,
    changedFiles: ["src/auth/jwt.ts", "src/middleware/auth.ts", "tests/auth.test.ts"],
  });

  const keys = plan.checks.map((c) => c.checkKey);
  assert.equal(plan.riskLevel, "high");
  assert.ok(keys.includes("typecheck"));
  assert.ok(keys.includes("lint"));
  assert.ok(keys.includes("unit_test"));
  assert.ok(keys.includes("integration_test"));
  assert.ok(keys.includes("build"));

  const buildCheck = plan.checks.find((c) => c.checkKey === "build");
  assert.ok(buildCheck.dependsOn.includes("typecheck"));
  assert.ok(buildCheck.dependsOn.includes("lint"));
  assert.ok(buildCheck.dependsOn.includes("unit_test"));
  for (const c of plan.checks) {
    assert.ok(c.selectionReason.length > 5);
  }
});

test("Selection engine supports pnpm and yarn and never invents missing scripts", () => {
  const pnpmPlan = planner.buildVerificationPlan({
    runId: "run-pnpm",
    projectId: "proj-1",
    source: "CREATED",
    primaryLanguage: "JavaScript",
    files: ["pnpm-lock.yaml", "package.json", "src/index.js"],
    scripts: {
      lint: "eslint .",
      test: 'echo "Error: no test specified" && exit 1',
    },
    changedFiles: ["src/index.js"],
  });

  assert.equal(pnpmPlan.packageManager, "pnpm");
  assert.equal(pnpmPlan.checks.length, 1);
  assert.equal(pnpmPlan.checks[0].command, "pnpm");
  assert.equal(pnpmPlan.checks[0].displayCommand, "pnpm run lint");
  assert.ok(
    pnpmPlan.skippedDiscoveryNotes.some((n) => /placeholder/i.test(n)),
    "Should note placeholder test script"
  );

  const yarnPlan = planner.buildVerificationPlan({
    runId: "run-yarn",
    projectId: "proj-1",
    source: "CREATED",
    primaryLanguage: "JavaScript",
    packageManager: "yarn",
    files: ["yarn.lock", "package.json", "src/app.js"],
    scripts: { test: "jest" },
    changedFiles: ["src/app.js"],
  });
  assert.equal(yarnPlan.packageManager, "yarn");
  assert.equal(yarnPlan.checks[0].command, "yarn");
  assert.equal(yarnPlan.checks[0].displayCommand, "yarn test");
});

test("Selection engine detects Python projects and targets changed pytest files", () => {
  const plan = planner.buildVerificationPlan({
    runId: "run-py",
    projectId: "proj-py",
    source: "CREATED",
    primaryLanguage: "Python",
    hasPyproject: true,
    files: ["pyproject.toml", "app/auth.py", "tests/test_auth.py"],
    changedFiles: ["app/auth.py", "tests/test_auth.py"],
  });

  const pytest = plan.checks.find((c) => c.checkKey === "pytest");
  assert.ok(pytest);
  assert.equal(pytest.command, "python");
  assert.deepEqual(pytest.args, ["-m", "pytest", "tests/test_auth.py"]);
  assert.equal(pytest.required, true);
});

test("Selection engine handles unknown project configuration and blocks unsafe custom checks", () => {
  const plan = planner.buildVerificationPlan({
    runId: "run-unknown",
    projectId: "proj-u",
    source: "CREATED",
    files: ["data.csv"],
    changedFiles: ["data.csv"],
    projectVerificationConfig: {
      customChecks: [
        {
          name: "Unsafe shell",
          command: "bash",
          args: ["-c", "echo pwned"],
        },
      ],
    },
  });

  assert.equal(plan.checks.length, 0);
  assert.ok(plan.skippedDiscoveryNotes.some((n) => /security policy/i.test(n)));
});

test("Adapter capabilities accurately reflect CREATED, LOCAL, and GITHUB boundaries", () => {
  const created = planner.getAdapterCapability("CREATED");
  assert.equal(created.canExecuteServerSide, true);
  assert.equal(created.isReadOnly, false);

  const local = planner.getAdapterCapability("LOCAL");
  assert.equal(local.canExecuteServerSide, false);
  assert.equal(local.requiresLocalBridge, true);
  assert.ok(local.limitations.length > 0);

  const github = planner.getAdapterCapability("GITHUB");
  assert.equal(github.canExecuteServerSide, false);
  assert.equal(github.isReadOnly, true);
  assert.ok(github.limitations.some((l) => /read-only/i.test(l)));
});

// ---------------------------------------------------------------------------
// 2. Lifecycle & Honest Overall Status
// ---------------------------------------------------------------------------

test("Overall status never reports passed when required checks are skipped or missing", () => {
  assert.equal(
    lifecycle.computeOverallVerificationStatus({
      checks: [
        { status: "passed", required: true, timedOut: false, cancelled: false },
        { status: "skipped", required: true, timedOut: false, cancelled: false },
      ],
    }),
    "partially_passed"
  );

  assert.equal(
    lifecycle.computeOverallVerificationStatus({
      checks: [
        { status: "not_available", required: true, timedOut: false, cancelled: false },
      ],
    }),
    "blocked"
  );

  assert.equal(
    lifecycle.computeOverallVerificationStatus({ checks: [] }),
    "blocked"
  );

  assert.equal(
    lifecycle.computeOverallVerificationStatus({
      checks: [
        { status: "passed", required: true, timedOut: false, cancelled: false },
        { status: "failed", required: true, timedOut: false, cancelled: false },
      ],
    }),
    "failed"
  );

  assert.equal(
    lifecycle.computeOverallVerificationStatus({
      checks: [
        { status: "passed", required: true, timedOut: false, cancelled: false },
        { status: "timed_out", required: true, timedOut: true, cancelled: false },
      ],
    }),
    "timed_out"
  );

  assert.equal(
    lifecycle.computeOverallVerificationStatus({
      checks: [
        { status: "passed", required: true, timedOut: false, cancelled: false },
        { status: "skipped", required: false, timedOut: false, cancelled: false },
      ],
    }),
    "passed"
  );
});

// ---------------------------------------------------------------------------
// 3. Scheduler + Real Executable Fixtures (Parallel, Sequential, Timeout, Cancel)
// ---------------------------------------------------------------------------

test("Scheduler runs independent checks in parallel and dependent checks sequentially", async () => {
  const timeline = [];
  const checks = planner.assignDependencyLayers([
    {
      checkKey: "a",
      category: "typecheck",
      name: "Check A",
      command: "node",
      args: ["-e", ""],
      displayCommand: "node a",
      workingDirectory: ".",
      required: true,
      dependsOn: [],
      selectionReason: "test",
      expectedOutput: "exit 0",
      timeoutMs: 5000,
      requiresApproval: false,
      targetFiles: [],
    },
    {
      checkKey: "b",
      category: "lint",
      name: "Check B",
      command: "node",
      args: ["-e", ""],
      displayCommand: "node b",
      workingDirectory: ".",
      required: true,
      dependsOn: [],
      selectionReason: "test",
      expectedOutput: "exit 0",
      timeoutMs: 5000,
      requiresApproval: false,
      targetFiles: [],
    },
    {
      checkKey: "c",
      category: "build",
      name: "Check C",
      command: "node",
      args: ["-e", ""],
      displayCommand: "node c",
      workingDirectory: ".",
      required: true,
      dependsOn: ["a", "b"],
      selectionReason: "test",
      expectedOutput: "exit 0",
      timeoutMs: 5000,
      requiresApproval: false,
      targetFiles: [],
    },
  ]);

  let concurrentNow = 0;
  let maxConcurrent = 0;
  const outcomes = await scheduler.executeVerificationSchedule({
    checks,
    maxConcurrency: 2,
    executeCheck: async (check) => {
      concurrentNow += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrentNow);
      timeline.push(`start:${check.checkKey}`);
      await new Promise((r) => setTimeout(r, 40));
      timeline.push(`end:${check.checkKey}`);
      concurrentNow -= 1;
      return {
        status: "completed",
        exitCode: 0,
        stdout: `${check.checkKey} ok`,
        stderr: "",
        durationMs: 40,
      };
    },
  });

  assert.equal(maxConcurrent, 2);
  assert.ok(timeline.indexOf("start:c") > timeline.indexOf("end:a"));
  assert.ok(timeline.indexOf("start:c") > timeline.indexOf("end:b"));
  assert.equal(outcomes.length, 3);
  assert.ok(outcomes.every((o) => o.status === "passed"));
});

test("Real fixture execution: passing, failing, timeout, cancellation, and secret redaction", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "patch-stage105-"));
  try {
    fs.writeFileSync(
      path.join(tmpDir, "pass.mjs"),
      'console.log("OK GEMINI_API_KEY=AIzaSySecret12345678901234567890"); process.exit(0);\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, "fail.mjs"),
      'console.error("src/app.ts(10,2): error TS2322: Type string is not assignable to number."); process.exit(1);\n'
    );
    fs.writeFileSync(
      path.join(tmpDir, "slow.mjs"),
      "setTimeout(() => console.log('done'), 5000);\n"
    );

    const checks = planner.assignDependencyLayers([
      {
        checkKey: "pass_check",
        category: "unit_test",
        name: "Pass Check",
        command: "node",
        args: ["pass.mjs"],
        displayCommand: "node pass.mjs",
        workingDirectory: ".",
        required: true,
        dependsOn: [],
        selectionReason: "fixture",
        expectedOutput: "exit 0",
        timeoutMs: 3000,
        requiresApproval: false,
        targetFiles: [],
      },
      {
        checkKey: "fail_check",
        category: "typecheck",
        name: "Fail Check",
        command: "node",
        args: ["fail.mjs"],
        displayCommand: "node fail.mjs",
        workingDirectory: ".",
        required: true,
        dependsOn: [],
        selectionReason: "fixture",
        expectedOutput: "exit 0",
        timeoutMs: 3000,
        requiresApproval: false,
        targetFiles: [],
      },
      {
        checkKey: "dependent_check",
        category: "build",
        name: "Dependent Check",
        command: "node",
        args: ["pass.mjs"],
        displayCommand: "node pass.mjs",
        workingDirectory: ".",
        required: true,
        dependsOn: ["fail_check"],
        selectionReason: "fixture",
        expectedOutput: "exit 0",
        timeoutMs: 3000,
        requiresApproval: false,
        targetFiles: [],
      },
    ]);

    const outcomes = await scheduler.executeVerificationSchedule({
      checks,
      maxConcurrency: 2,
      changedFiles: ["src/app.ts"],
      executeCheck: (check, signal) =>
        execRealNode(tmpDir, check.args, check.timeoutMs, signal),
    });

    const passOut = outcomes.find((o) => o.checkKey === "pass_check");
    const failOut = outcomes.find((o) => o.checkKey === "fail_check");
    const depOut = outcomes.find((o) => o.checkKey === "dependent_check");

    assert.equal(passOut.status, "passed");
    assert.ok(!passOut.stdout.includes("AIzaSySecret12345678901234567890"));
    assert.equal(failOut.status, "failed");
    assert.equal(failOut.failureAnalysis.errorCategory, "typescript");
    assert.deepEqual(failOut.failureAnalysis.relevantFiles, ["src/app.ts"]);
    assert.deepEqual(failOut.failureAnalysis.relatedChangedFiles, ["src/app.ts"]);
    assert.equal(depOut.status, "skipped");

    // Timeout test
    const timeoutOutcome = await scheduler.executeVerificationSchedule({
      checks: [
        {
          checkKey: "timeout_check",
          category: "custom",
          name: "Slow Check",
          command: "node",
          args: ["slow.mjs"],
          displayCommand: "node slow.mjs",
          workingDirectory: ".",
          required: true,
          executionOrder: 0,
          parallelGroup: 0,
          dependsOn: [],
          selectionReason: "timeout fixture",
          expectedOutput: "exit 0",
          timeoutMs: 120,
          requiresApproval: false,
          targetFiles: [],
        },
      ],
      executeCheck: (check, signal) =>
        execRealNode(tmpDir, check.args, check.timeoutMs, signal),
    });
    assert.equal(timeoutOutcome[0].status, "timed_out");
    assert.equal(timeoutOutcome[0].timedOut, true);

    // Cancellation test
    const abortController = new AbortController();
    setTimeout(() => abortController.abort(), 80);
    const cancelOutcome = await scheduler.executeVerificationSchedule({
      checks: [
        {
          checkKey: "cancel_check",
          category: "custom",
          name: "Cancel Check",
          command: "node",
          args: ["slow.mjs"],
          displayCommand: "node slow.mjs",
          workingDirectory: ".",
          required: true,
          executionOrder: 0,
          parallelGroup: 0,
          dependsOn: [],
          selectionReason: "cancel fixture",
          expectedOutput: "exit 0",
          timeoutMs: 5000,
          requiresApproval: false,
          targetFiles: [],
        },
      ],
      signal: abortController.signal,
      executeCheck: (check, signal) =>
        execRealNode(tmpDir, check.args, check.timeoutMs, signal),
    });
    assert.equal(cancelOutcome[0].status, "cancelled");
    assert.equal(cancelOutcome[0].cancelled, true);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Ignore transient Windows handle release delay on killed fixture process
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Failure Intelligence & Baseline Regression Attribution
// ---------------------------------------------------------------------------

test("Regression detection distinguishes new, pre-existing, possible regression, and unknown origin", () => {
  const errStdout = "src/auth/jwt.ts(42,10): error TS2345: Argument of type null is not assignable.";

  // Missing baseline -> unknown_origin (never claim pre-existing)
  const missing = analyzer.analyzeVerificationFailure({
    checkKey: "typecheck",
    command: "npm run typecheck",
    exitCode: 2,
    stdout: errStdout,
    stderr: "",
    changedFiles: ["src/auth/jwt.ts"],
    baseline: {
      status: "missing",
      baselineRunId: null,
      source: null,
      recordedAt: null,
      checks: [],
    },
  });
  assert.equal(missing.classification, "unknown_origin");
  assert.ok(missing.limitations.length > 0);

  // Incomplete baseline -> unknown_origin
  const incomplete = analyzer.analyzeVerificationFailure({
    checkKey: "typecheck",
    command: "npm run typecheck",
    exitCode: 2,
    stdout: errStdout,
    stderr: "",
    changedFiles: ["src/auth/jwt.ts"],
    baseline: {
      status: "incomplete",
      baselineRunId: "base-inc",
      source: "verification_run",
      recordedAt: "2027-01-01T00:00:00Z",
      checks: [{ checkKey: "typecheck", status: "passed" }],
    },
  });
  assert.equal(incomplete.classification, "unknown_origin");

  // Passed baseline -> new_failure
  const newFail = analyzer.analyzeVerificationFailure({
    checkKey: "typecheck",
    command: "npm run typecheck",
    exitCode: 2,
    stdout: errStdout,
    stderr: "",
    changedFiles: ["src/auth/jwt.ts"],
    baseline: {
      status: "available",
      baselineRunId: "base-pass",
      source: "verification_run",
      recordedAt: "2027-01-01T00:00:00Z",
      checks: [{ checkKey: "typecheck", status: "passed" }],
    },
  });
  assert.equal(newFail.classification, "new_failure");
  assert.equal(newFail.baselineEvidence.verified, true);

  // Matching failed baseline signature -> pre_existing_failure
  const preExisting = analyzer.analyzeVerificationFailure({
    checkKey: "typecheck",
    command: "npm run typecheck",
    exitCode: 2,
    stdout: errStdout,
    stderr: "",
    changedFiles: ["src/auth/jwt.ts"],
    baseline: {
      status: "available",
      baselineRunId: "base-fail",
      source: "verification_run",
      recordedAt: "2027-01-01T00:00:00Z",
      checks: [
        {
          checkKey: "typecheck",
          status: "failed",
          failureSignature: newFail.failureSignature,
        },
      ],
    },
  });
  assert.equal(preExisting.classification, "pre_existing_failure");
  assert.equal(preExisting.baselineEvidence.matchedSignature, true);

  // Non-matching failed baseline signature -> possibly_related_regression
  const misleading = analyzer.analyzeVerificationFailure({
    checkKey: "typecheck",
    command: "npm run typecheck",
    exitCode: 2,
    stdout: errStdout,
    stderr: "",
    changedFiles: ["src/auth/jwt.ts"],
    baseline: {
      status: "available",
      baselineRunId: "base-other",
      source: "verification_run",
      recordedAt: "2027-01-01T00:00:00Z",
      checks: [
        {
          checkKey: "typecheck",
          status: "failed",
          failureSignature: "typescript:src/other.ts:TS1005:different error",
        },
      ],
    },
  });
  assert.equal(misleading.classification, "possibly_related_regression");
});

// ---------------------------------------------------------------------------
// 5. Final Report Builder & Schema Validation
// ---------------------------------------------------------------------------

test("Final report accurately separates executed vs unexecuted checks and failure origins", () => {
  const report = reporter.buildVerificationReport({
    runId: "run-report",
    projectId: "proj-1",
    changeSetId: "cs-1",
    affectedFiles: ["src/auth/jwt.ts"],
    affectedModules: ["src/auth"],
    baselineStatus: "missing",
    baselineRunId: null,
    baselineSource: null,
    baselineRecordedAt: null,
    capability: planner.getAdapterCapability("CREATED"),
    checks: [
      {
        id: "1",
        runId: "run-report",
        checkKey: "typecheck",
        commandExecutionId: null,
        category: "typecheck",
        name: "TypeScript",
        command: "npm",
        args: ["run", "typecheck"],
        displayCommand: "npm run typecheck",
        workingDirectory: ".",
        required: true,
        executionOrder: 0,
        parallelGroup: 0,
        dependsOn: [],
        selectionReason: "ts",
        expectedOutput: "exit 0",
        timeoutMs: 30000,
        status: "passed",
        exitCode: 0,
        stdout: "",
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
        durationMs: 1200,
        timedOut: false,
        cancelled: false,
        failureAnalysis: null,
        summary: "passed",
        errorMessage: null,
        startedAt: null,
        completedAt: null,
      },
      {
        id: "2",
        runId: "run-report",
        checkKey: "unit_test",
        commandExecutionId: null,
        category: "unit_test",
        name: "Tests",
        command: "npm",
        args: ["test"],
        displayCommand: "npm test",
        workingDirectory: ".",
        required: true,
        executionOrder: 1,
        parallelGroup: 1,
        dependsOn: ["typecheck"],
        selectionReason: "tests",
        expectedOutput: "exit 0",
        timeoutMs: 30000,
        status: "skipped",
        exitCode: null,
        stdout: "",
        stderr: "",
        stdoutTruncated: false,
        stderrTruncated: false,
        durationMs: 0,
        timedOut: false,
        cancelled: false,
        failureAnalysis: null,
        summary: "skipped",
        errorMessage: null,
        startedAt: null,
        completedAt: null,
      },
    ],
  });

  assert.equal(report.overallStatus, "partially_passed");
  assert.equal(report.checksExecuted.length, 1);
  assert.equal(report.checksNotExecuted.length, 1);
  assert.equal(report.baseline.regressionAttributionLimited, true);
  assert.ok(report.recommendations.some((r) => /required check/i.test(r)));
});

test("Validation schemas enforce safe payloads and bounded concurrency", () => {
  const valid = schema.createVerificationRunSchema.safeParse({
    title: "Verify auth refactor",
    maxConcurrency: 2,
    autoStart: true,
  });
  assert.equal(valid.success, true);

  const tooHighConcurrency = schema.createVerificationRunSchema.safeParse({
    maxConcurrency: 99,
  });
  assert.equal(tooHighConcurrency.success, false);

  const badId = schema.createVerificationRunSchema.safeParse({
    changeSetId: "not-a-uuid",
  });
  assert.equal(badId.success, false);
});

// ---------------------------------------------------------------------------
// 6. Integration Wiring Checks
// ---------------------------------------------------------------------------

test("Stage 10.5 API routes, migration, and workspace UI integration exist", () => {
  const requiredFiles = [
    "prisma/migrations/20270102170000_stage10_5_project_verification/migration.sql",
    "src/app/api/projects/[projectId]/verification/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/start/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/cancel/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/report/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/events/route.ts",
    "src/components/workspace/verification-panel.tsx",
  ];
  for (const rel of requiredFiles) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Missing file: ${rel}`);
  }

  const shell = fs.readFileSync(
    path.join(ROOT, "src/components/workspace/project-workspace-shell.tsx"),
    "utf8"
  );
  assert.ok(shell.includes("VerificationPanel"));
  assert.ok(shell.includes("__verification__"));
});
