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

const loader = createTsLoader({ "server-only": {} });
const errorIntel = loader.load("src/lib/agent/intelligence/error-intelligence.ts");
const execTypes = loader.load("src/lib/agent/execution/execution-types.ts");
const commandPolicy = loader.load("src/lib/agent/execution/command-policy.ts");
const statusPres = loader.load("src/lib/agent/engine/status-presentation.ts");

test("Priority 1 (positive): test-only JWT assertion failure is NOT escalated when change scope is non-sensitive", () => {
  const jwtTestOutput = `
✖ JWT invalid formats (2.1ms)
test at tests/jwt.test.mjs:58:1
✖ JWT invalid formats (2.1ms)
  AssertionError [ERR_ASSERTION]: Expected /Invalid JWT signature/, got Error: Invalid JWT structure
    expected: /Invalid JWT signature/
    actual: Error: Invalid JWT structure
`;

  const diag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Verification failed after applying changes.",
    stdout: jwtTestOutput,
    recentlyModifiedFiles: ["src/explorer-sync-check/nested/test-file.ts"],
    operationType: "verification",
  });

  assert.equal(diag.primaryCategory, "test");
  assert.equal(diag.errors[0].file, "tests/jwt.test.mjs");
  assert.equal(diag.errors[0].line, 58);
  assert.equal(diag.errors[0].code, "ERR_ASSERTION");
  assert.equal(diag.errors[0].affectsSensitiveArea, false);
  assert.equal(diag.shouldEscalate, false);
  assert.equal(diag.escalationReason, null);
});

test("Priority 1 (negative): genuine security-sensitive failures ALWAYS escalate", () => {
  // 1. Auth implementation file TypeScript failure
  const authDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Typecheck failed",
    stderr: "src/lib/auth/session.ts(42,10): error TS2322: Type 'string' is not assignable to type 'number'.",
    recentlyModifiedFiles: ["src/lib/auth/session.ts"],
  });
  assert.equal(authDiag.shouldEscalate, true);
  assert.ok(authDiag.escalationReason.includes("src/lib/auth/session.ts"));

  // 2. Test-only JWT assertion failure when change scope ACTUALLY modified crypto/jwt implementation
  const jwtImplScopeDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Verification failed",
    stdout: "test at tests/jwt.test.mjs:58:1\n✖ JWT invalid formats (2ms)\n  AssertionError [ERR_ASSERTION]: mismatch",
    recentlyModifiedFiles: ["src/crypto/jwt.ts"],
  });
  assert.equal(jwtImplScopeDiag.shouldEscalate, true);
  assert.ok(jwtImplScopeDiag.escalationReason.includes("src/crypto/jwt.ts"));

  // 3. Middleware file failure
  const middlewareDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Typecheck failed",
    stderr: "src/middleware/rbac.ts(10,5): error TS2345: Argument mismatch",
    recentlyModifiedFiles: [],
  });
  assert.equal(middlewareDiag.errors[0].affectsSensitiveArea, true);
  assert.equal(middlewareDiag.shouldEscalate, true);

  // 4. Schema / migration / .env file targeting via toolArgs
  const envArgDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Edit failed",
    toolArgs: { path: ".env.local" },
  });
  assert.equal(envArgDiag.shouldEscalate, true);

  const schemaDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Migration failed",
    recentlyModifiedFiles: ["prisma/migrations/20261231_init/migration.sql"],
  });
  assert.equal(schemaDiag.shouldEscalate, true);

  // 5. Unstructured non-test security failure
  const unstructuredDiag = errorIntel.diagnoseExecutionErrors({
    errorMessage: "Unauthorized: invalid session token",
  });
  assert.equal(unstructuredDiag.shouldEscalate, true);
});

test("Priority 2: command-specific timeouts are configured and clamped to safe upper bounds", () => {
  const tscLimits = execTypes.getCommandTimeoutLimits("npx", ["tsc", "--noEmit"], {});
  assert.equal(tscLimits.category, "typecheck");
  assert.equal(tscLimits.defaultMs, 90_000);
  assert.equal(tscLimits.maxMs, 180_000);

  const testLimits = execTypes.getCommandTimeoutLimits("npm", ["test"], {});
  assert.equal(testLimits.category, "test");
  assert.equal(testLimits.defaultMs, 90_000);
  assert.equal(testLimits.maxMs, 300_000);

  const lintLimits = execTypes.getCommandTimeoutLimits("npm", ["run", "lint"], {});
  assert.equal(lintLimits.category, "lint");
  assert.equal(lintLimits.defaultMs, 60_000);
  assert.equal(lintLimits.maxMs, 180_000);

  const buildLimits = execTypes.getCommandTimeoutLimits("npm", ["run", "build"], {});
  assert.equal(buildLimits.category, "build");
  assert.equal(buildLimits.defaultMs, 180_000);
  assert.equal(buildLimits.maxMs, 420_000);

  // Env override is clamped to ceiling (never unlimited)
  const clamped = execTypes.getCommandTimeoutLimits("npx", ["tsc", "--noEmit"], {
    PATCH_TYPECHECK_TIMEOUT_MS: "999999999",
  });
  assert.equal(clamped.defaultMs, 180_000);

  // command-policy applies command-specific timeout by default
  const decision = commandPolicy.evaluateCommandPolicy({
    command: "npx",
    args: ["tsc", "--noEmit"],
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.timeoutMs, 90_000);
});

test("Priority 4: elapsed-time helpers, display status, recovery count, and SSE event dedupe", () => {
  // Already-started execution without startedAt falls back to createdAt (never shows Elapsed —)
  const runningNoStart = {
    status: "running",
    startedAt: null,
    completedAt: null,
    createdAt: "2026-12-31T10:00:00.000Z",
    updatedAt: "2026-12-31T10:00:05.000Z",
  };
  const ms = statusPres.computeExecutionElapsedMs(
    runningNoStart,
    new Date("2026-12-31T10:00:12.000Z").getTime()
  );
  assert.equal(ms, 12_000);
  assert.equal(statusPres.formatElapsedDuration(ms), "12s");

  // Pending execution before start legitimately returns null -> "—"
  const pendingExec = {
    status: "awaiting_approval",
    startedAt: null,
    completedAt: null,
    createdAt: "2026-12-31T10:00:00.000Z",
  };
  assert.equal(statusPres.computeExecutionElapsedMs(pendingExec), null);
  assert.equal(statusPres.formatElapsedDuration(null), "—");

  // Terminal execution freezes elapsed time at completedAt/cancelledAt/updatedAt
  const failedExec = {
    status: "partially_completed",
    startedAt: "2026-12-31T10:00:00.000Z",
    completedAt: "2026-12-31T10:01:05.000Z",
  };
  assert.equal(
    statusPres.formatElapsedDuration(
      statusPres.computeExecutionElapsedMs(failedExec, new Date("2026-12-31T10:59:00.000Z").getTime())
    ),
    "1m 5s"
  );

  // Never show completed while verification is still running
  assert.equal(
    statusPres.getDisplayExecutionStatus({
      status: "completed",
      verifications: [{ status: "running" }],
    }),
    "running"
  );
  assert.equal(
    statusPres.getDisplayExecutionStatus({
      status: "completed",
      verifications: [{ status: "passed" }],
    }),
    "completed"
  );

  // Recovery count strictly reflects persisted task/event data (never fabricated)
  assert.equal(
    statusPres.computeRecoveryAttemptCount({
      tasks: [{ recoveryAttempts: 0 }],
      events: [{ type: "task.started" }, { type: "task.failed" }],
    }),
    0
  );
  assert.equal(
    statusPres.computeRecoveryAttemptCount({
      tasks: [{ recoveryAttempts: 1 }],
      events: [{ type: "recovery.started" }],
    }),
    1
  );

  // SSE replay/reconnect deduplication preserves ascending sequence order
  const merged = statusPres.mergeUniqueExecutionEvents(
    [
      { id: "1", seq: 1, type: "execution.started", executionId: "e", taskId: null, payload: {}, createdAt: "" },
      { id: "2", seq: 2, type: "task.started", executionId: "e", taskId: "t", payload: {}, createdAt: "" },
    ],
    [
      { id: "2-dup", seq: 2, type: "task.started", executionId: "e", taskId: "t", payload: {}, createdAt: "" },
      { id: "3", seq: 3, type: "recovery.started", executionId: "e", taskId: "t", payload: {}, createdAt: "" },
    ]
  );
  assert.deepEqual(
    merged.map((e) => e.seq),
    [1, 2, 3]
  );
  assert.equal(merged[1].id, "2");
});
