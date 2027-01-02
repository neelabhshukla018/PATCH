import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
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

const loader = createTsLoader({ "server-only": {} });
const types = loader.load("src/lib/agent/execution/execution-types.ts");
const policy = loader.load("src/lib/agent/execution/command-policy.ts");
const schemas = loader.load("src/lib/agent/execution/command-schemas.ts");
const progress = loader.load("src/lib/agent/execution/execution-progress.ts");
const depManager = loader.load("src/lib/agent/execution/dependency-manager.ts");
const processManager = loader.load("src/lib/agent/execution/process-manager.ts");
const envDetector = loader.load("src/lib/agent/execution/environment-detector.ts");
const clientBus = loader.load("src/lib/agent/execution/client-execution-bus.ts");
const materializer = loader.load("src/lib/agent/execution/workspace-materializer.ts");

test("install policy uses dedicated 10m default timeout and 30m ceiling without changing generic 30s default", () => {
  assert.equal(types.DEFAULT_COMMAND_TIMEOUT_MS, 30_000);
  assert.equal(types.MAX_COMMAND_TIMEOUT_MS, 120_000);
  assert.equal(types.DEFAULT_INSTALL_TIMEOUT_MS, 600_000);
  assert.equal(types.MAX_INSTALL_TIMEOUT_MS, 1_800_000);

  const genericDecision = policy.evaluateCommandPolicy({
    command: "node",
    args: ["--version"],
  });
  assert.equal(genericDecision.allowed, true);
  assert.equal(genericDecision.timeoutMs, 30_000);

  const installDecision = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install"],
  });
  assert.equal(installDecision.allowed, true);
  assert.equal(installDecision.riskLevel, "mutating");
  assert.equal(installDecision.requiresApproval, true);
  assert.equal(installDecision.timeoutMs, 600_000);

  const ciDecision = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["ci"],
  });
  assert.equal(ciDecision.allowed, true);
  assert.equal(ciDecision.requiresApproval, true);
  assert.equal(ciDecision.timeoutMs, 600_000);

  // Generic command still clamped to 2m max
  const clampedGeneric = policy.evaluateCommandPolicy({
    command: "git",
    args: ["status"],
    timeoutMs: 900_000,
  });
  assert.equal(clampedGeneric.timeoutMs, 120_000);

  // Install command allows explicit long timeout up to 30m ceiling
  const longInstall = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install"],
    timeoutMs: 900_000,
  });
  assert.equal(longInstall.timeoutMs, 900_000);

  const overCapInstall = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install"],
    timeoutMs: 9_999_999,
  });
  assert.equal(overCapInstall.timeoutMs, 1_800_000);
});

test("createExecutionSchema preserves omitted timeoutMs so server policy selects 30s vs 10m", () => {
  const parsed = schemas.createExecutionSchema.parse({
    command: "npm",
    args: ["install"],
  });
  assert.equal(parsed.timeoutMs, undefined);

  const parsedLong = schemas.createExecutionSchema.parse({
    command: "npm",
    args: ["install"],
    timeoutMs: 600_000,
  });
  assert.equal(parsedLong.timeoutMs, 600_000);
});

test("approval security: arbitrary npm install flags and packages remain blocked", () => {
  const arbitraryPkg = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install", "lodash"],
  });
  assert.equal(arbitraryPkg.allowed, false);
  assert.equal(arbitraryPkg.code, "COMMAND_BLOCKED");

  const customFlag = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install", "--force"],
  });
  assert.equal(customFlag.allowed, false);
});

test("getInstallTimeoutLimits honors env vars safely within operational ceiling", () => {
  const custom = types.getInstallTimeoutLimits({
    PATCH_INSTALL_TIMEOUT_MS: "420000",
    PATCH_MAX_INSTALL_TIMEOUT_MS: "900000",
  });
  assert.equal(custom.defaultMs, 420_000);
  assert.equal(custom.maxMs, 900_000);

  const clamped = types.getInstallTimeoutLimits({
    PATCH_INSTALL_TIMEOUT_MS: "99999999",
    PATCH_MAX_INSTALL_TIMEOUT_MS: "99999999",
  });
  assert.equal(clamped.maxMs, types.MAX_INSTALL_TIMEOUT_MS);
  assert.equal(clamped.defaultMs, types.MAX_INSTALL_TIMEOUT_MS);
});

test("npm output progress parser detects only reliable real signals and deduplicates stages", () => {
  const emitted = [];
  const parser = progress.createNpmOutputProgressParser((sig) =>
    emitted.push(sig)
  );

  parser.push("npm verb idealTree building...\n");
  parser.push("npm verb idealTree second line\n");
  parser.push("npm http fetch GET 200 https://registry.npmjs.org/react\n");
  parser.push("npm http fetch GET 200 https://registry.npmjs.org/next\n");
  parser.push("npm verb reify:unpacking packages\n");
  parser.push("added 42 packages in 12s\n");
  parser.flush();

  assert.deepEqual(
    emitted.map((e) => e.stage),
    ["resolving", "downloading", "installing", "verifying"]
  );
  assert.match(emitted[3].label, /42 packages/);
});

test("verifyWorkspaceDependencies verifies real installed directories and detects missing packages", async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-verify-"));
  try {
    const manifest = {
      dependencies: { react: "^19.0.0", "@scope/pkg": "^1.0.0" },
      devDependencies: { typescript: "^5.0.0" },
    };

    const missingAll = await depManager.verifyWorkspaceDependencies(tmpDir, manifest);
    assert.equal(missingAll.ok, false);
    assert.equal(missingAll.totalRequired, 3);
    assert.equal(missingAll.verifiedCount, 0);

    await fsp.mkdir(path.join(tmpDir, "node_modules", "react"), { recursive: true });
    await fsp.mkdir(path.join(tmpDir, "node_modules", "@scope", "pkg"), { recursive: true });
    const partial = await depManager.verifyWorkspaceDependencies(tmpDir, manifest);
    assert.equal(partial.ok, false);
    assert.deepEqual(partial.missingPackages, ["typescript"]);
    assert.equal(partial.verifiedCount, 2);

    await fsp.mkdir(path.join(tmpDir, "node_modules", "typescript"), { recursive: true });
    const complete = await depManager.verifyWorkspaceDependencies(tmpDir, manifest);
    assert.equal(complete.ok, true);
    assert.equal(complete.verifiedCount, 3);
    assert.deepEqual(complete.missingPackages, []);
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test("dependency cache saves atomically under lock, rejects mismatched metadata, and survives concurrent writes", async () => {
  const pkgJson = JSON.stringify({
    name: "concurrent-cache-test",
    dependencies: { "test-dep": "1.0.0" },
  });
  const cacheKey = depManager.computeDependencyCacheKey([
    { path: "package.json", content: pkgJson },
  ]);
  assert.ok(cacheKey);

  const ws1 = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-ws1-"));
  const ws2 = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-ws2-"));

  try {
    await fsp.mkdir(path.join(ws1, "node_modules", "test-dep"), { recursive: true });
    await fsp.writeFile(path.join(ws1, "node_modules", "test-dep", "index.js"), "module.exports = 1;");
    await fsp.mkdir(path.join(ws2, "node_modules", "test-dep"), { recursive: true });
    await fsp.writeFile(path.join(ws2, "node_modules", "test-dep", "index.js"), "module.exports = 2;");

    const [ok1, ok2] = await Promise.all([
      depManager.saveWorkspaceNodeModulesToCache(ws1, cacheKey, { verifiedCount: 1 }),
      depManager.saveWorkspaceNodeModulesToCache(ws2, cacheKey, { verifiedCount: 1 }),
    ]);
    assert.equal(ok1, true);
    assert.equal(ok2, true);

    const ready = await depManager.isDependencyCacheReady(cacheKey);
    assert.equal(ready, true);

    // Ensure no leftover lock or staging directories
    const { cacheDir, metaPath } = await depManager.getDependencyCachePaths(cacheKey);
    const entries = await fsp.readdir(cacheDir);
    assert.ok(!entries.includes(".patch-cache.lock"));
    assert.ok(!entries.some((e) => e.startsWith(".staging-") || e.startsWith(".backup-")));

    // Corrupt platform metadata -> cache must be treated as invalid
    const meta = JSON.parse(await fsp.readFile(metaPath, "utf8"));
    await fsp.writeFile(
      metaPath,
      JSON.stringify({ ...meta, platform: "nonexistent-os" })
    );
    assert.equal(await depManager.isDependencyCacheReady(cacheKey), false);

    // Clean up test cache entry
    await fsp.rm(cacheDir, { recursive: true, force: true });
  } finally {
    await fsp.rm(ws1, { recursive: true, force: true });
    await fsp.rm(ws2, { recursive: true, force: true });
  }
});

test("workspace cleanup unlinks node_modules junction without deleting shared cache", async () => {
  const pkgJson = JSON.stringify({
    name: "junction-cleanup-test",
    dependencies: { "dummy-pkg": "1.0.0" },
  });
  const cacheKey = depManager.computeDependencyCacheKey([
    { path: "package.json", content: pkgJson },
  ]);
  const seedWs = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-seed-"));
  try {
    await fsp.mkdir(path.join(seedWs, "node_modules", "dummy-pkg"), { recursive: true });
    await fsp.writeFile(path.join(seedWs, "node_modules", "dummy-pkg", "a.txt"), "ok");
    const saved = await depManager.saveWorkspaceNodeModulesToCache(seedWs, cacheKey);
    assert.equal(saved, true);

    const ws = await materializer.materializeIsolatedWorkspace(
      [{ path: "package.json", content: pkgJson }],
      { linkCachedDependencies: true }
    );
    assert.equal(ws.hasNodeModules, true);
    await ws.cleanup();

    // Shared cache must still be intact after workspace cleanup
    assert.equal(await depManager.isDependencyCacheReady(cacheKey), true);
    const { cacheDir } = await depManager.getDependencyCachePaths(cacheKey);
    await fsp.rm(cacheDir, { recursive: true, force: true });
  } finally {
    await fsp.rm(seedWs, { recursive: true, force: true });
  }
});

test("client execution bus deduplicates replayed SSE events by seq number", () => {
  const execution = {
    id: "11111111-1111-4111-8111-111111111111",
    projectId: "22222222-2222-4222-8222-222222222222",
    userId: "33333333-3333-4333-8333-333333333333",
    conversationId: null,
    planId: null,
    taskId: null,
    provider: "created-isolated",
    source: "created",
    command: "npm",
    arguments: ["install"],
    displayCommand: "npm install",
    workingDirectory: ".",
    riskLevel: "mutating",
    status: "running",
    requiresApproval: true,
    approvedAt: new Date().toISOString(),
    cancelledAt: null,
    exitCode: null,
    signal: null,
    stdout: "",
    stderr: "",
    stdoutPreview: "",
    stderrPreview: "",
    stdoutTruncated: false,
    stderrTruncated: false,
    durationMs: null,
    timeoutMs: 600_000,
    errorCode: null,
    errorMessage: null,
    approvedByUserId: null,
    cancelledByUserId: null,
    metadata: null,
    createdAt: new Date().toISOString(),
    startedAt: new Date().toISOString(),
    completedAt: null,
  };

  let snap = clientBus.applyStreamEventToSnapshot(
    undefined,
    { type: "meta", execution, seq: 1 },
    execution.projectId
  );
  snap = clientBus.applyStreamEventToSnapshot(
    snap,
    {
      type: "progress",
      executionId: execution.id,
      stage: "installing",
      label: "Installing npm dependencies…",
      timestamp: new Date().toISOString(),
      seq: 2,
    },
    execution.projectId
  );
  snap = clientBus.applyStreamEventToSnapshot(
    snap,
    {
      type: "stdout",
      executionId: execution.id,
      chunk: "line 1\n",
      seq: 3,
    },
    execution.projectId
  );
  // Replay duplicate seq 2 & 3 -> must NOT duplicate
  snap = clientBus.applyStreamEventToSnapshot(
    snap,
    {
      type: "progress",
      executionId: execution.id,
      stage: "installing",
      label: "Installing npm dependencies…",
      timestamp: new Date().toISOString(),
      seq: 2,
    },
    execution.projectId
  );
  snap = clientBus.applyStreamEventToSnapshot(
    snap,
    {
      type: "stdout",
      executionId: execution.id,
      chunk: "line 1\n",
      seq: 3,
    },
    execution.projectId
  );
  assert.equal(snap.progress.length, 1);
  assert.equal(snap.stdout, "line 1\n");
});

test("process-manager enforces genuine timeout, cancellation, and live stdout/stderr streaming", async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-proc-"));
  const stdoutChunks = [];
  const stderrChunks = [];

  try {
    // 1. Live stdout & stderr streaming using controlled node script (via --check is blocked in policy,
    // so runManagedProcess directly spawns the controlled script for unit testing process lifecycle).
    const scriptPath = path.join(tmpDir, "slow.js");
    await fsp.writeFile(
      scriptPath,
      [
        "process.stdout.write('hello-out\\n');",
        "process.stderr.write('hello-err\\n');",
        "setTimeout(() => { process.stdout.write('done\\n'); process.exit(0); }, 250);",
      ].join("\n")
    );

    const okResult = await processManager.runManagedProcess({
      executionId: "test-stream-ok",
      userId: "u1",
      command: "node",
      args: [scriptPath],
      cwd: tmpDir,
      workspaceRoot: tmpDir,
      timeoutMs: 5_000,
      onStdout: (chunk) => stdoutChunks.push(chunk),
      onStderr: (chunk) => stderrChunks.push(chunk),
    });
    assert.equal(okResult.status, "completed");
    assert.equal(okResult.exitCode, 0);
    assert.match(stdoutChunks.join(""), /hello-out/);
    assert.match(stdoutChunks.join(""), /done/);
    assert.match(stderrChunks.join(""), /hello-err/);

    // 2. Genuine timeout enforcement
    const hangScript = path.join(tmpDir, "hang.js");
    await fsp.writeFile(hangScript, "setInterval(() => {}, 1000);");
    const timedOut = await processManager.runManagedProcess({
      executionId: "test-timeout",
      userId: "u1",
      command: "node",
      args: [hangScript],
      cwd: tmpDir,
      workspaceRoot: tmpDir,
      timeoutMs: 350,
    });
    assert.equal(timedOut.status, "timed_out");
    assert.equal(timedOut.errorCode, "TIMEOUT");

    // 3. Explicit cancellation
    const cancelPromise = processManager.runManagedProcess({
      executionId: "test-cancel",
      userId: "u1",
      command: "node",
      args: [hangScript],
      cwd: tmpDir,
      workspaceRoot: tmpDir,
      timeoutMs: 10_000,
    });
    await new Promise((r) => setTimeout(r, 150));
    const cancelledFlag = processManager.cancelActiveExecution("test-cancel", "u1");
    assert.equal(cancelledFlag, true);
    const cancelledResult = await cancelPromise;
    assert.equal(cancelledResult.status, "cancelled");
    assert.equal(cancelledResult.errorCode, "CANCELLED");
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test("Windows shell-free npm invocation resolves npm-cli.js safely", () => {
  const result = envDetector.resolveShellFreeInvocation("npm", ["install"], {
    platform: "win32",
    execPath: "C:\\Program Files\\nodejs\\node.exe",
    env: { PATH: "C:\\Program Files\\nodejs" },
    existsSync: (p) =>
      p === "C:\\Program Files\\nodejs\\node.exe" ||
      p === "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
  });
  assert.equal(result.exists, true);
  assert.equal(result.executable, "C:\\Program Files\\nodejs\\node.exe");
  assert.deepEqual(result.args, [
    "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js",
    "install",
  ]);
});

  






