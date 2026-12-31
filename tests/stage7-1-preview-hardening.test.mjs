import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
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

  function loadFile(filePath) {
    const abs = path.resolve(filePath);
    if (cache.has(abs)) return cache.get(abs).exports;
    const mod = { exports: {} };
    cache.set(abs, mod);
    const source = fs.readFileSync(abs, "utf8");
    const { outputText } = ts.transpileModule(source, {
      fileName: abs,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const dir = path.dirname(abs);
    const nativeRequire = Module.createRequire(abs);
    const customRequire = (specifier) => {
      const target = resolveTarget(specifier, dir);
      if (target.kind === "mock") return target.value;
      if (target.kind === "file") return loadFile(target.filePath);
      return nativeRequire(target.specifier);
    };
    const fn = new Function("require", "module", "exports", "__filename", "__dirname", outputText);
    fn(customRequire, mod, mod.exports, abs, dir);
    return mod.exports;
  }

  return (relPath) => loadFile(path.join(SRC_DIR, relPath));
}

function createFakeChild(pid = 1000) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.exitCode = null;
  child.killCalls = [];
  let exited = false;
  let resolveExit;
  const exitPromise = new Promise((r) => {
    resolveExit = r;
  });
  child.emitClose = (code = 0, sig = null) => {
    if (exited) return;
    exited = true;
    child.exitCode = code;
    child.emit("close", code, sig);
    resolveExit();
  };
  child.isExited = () => exited;
  child.exitPromise = exitPromise;
  child.kill = (sig) => {
    child.killCalls.push(sig ?? "SIGTERM");
    child.killed = true;
    return true;
  };
  return child;
}

function createInMemoryPersistence() {
  const map = new Map();
  return {
    map,
    async findByProjectId(projectId) {
      return map.get(projectId) ?? null;
    },
    async upsert(data) {
      const record = {
        id: map.get(data.projectId)?.id ?? `prev-${data.projectId}`,
        ...data,
        updatedAt: new Date(),
      };
      map.set(data.projectId, record);
      return record;
    },
  };
}

const load = createTsLoader({
  "server-only": {},
  "@/lib/prisma": { prisma: {} },
  "@/lib/projects/project-service": { validateProjectOwnership: async () => { throw new Error("not mocked"); } },
  "@/lib/session": { getServerSession: async () => null },
});

const { detectPreviewFramework } = load("lib/agent/preview/framework-detector.ts");
const {
  collectDescendants,
  terminateProcessTree,
  isWindowsForceRequiredMessage,
} = load("lib/agent/preview/process-lifecycle.ts");
const { PreviewServerManager } = load("lib/agent/preview/preview-server-manager.ts");
const { probePreviewHttp } = load("lib/agent/preview/readiness-checker.ts");

const READY_READINESS = {
  status: "ready",
  runtime: "node",
  initialized: true,
  persistedFileCount: 2,
  treeFileCount: 2,
  hasPackageJson: true,
  packageJsonValid: true,
  packageManager: "npm",
  packageManagerSupported: true,
  hasLockfile: false,
  lockfileName: null,
  dependenciesDeclared: 1,
  dependenciesInstalled: true,
  dependencyCacheKey: "key123",
  unsupportedPackageManagerReason: null,
  writesPersisted: false,
  message: "Ready",
};

const NODE_RUNTIMES = [
  { name: "node", available: true, version: "v22.0.0" },
  { name: "npm", available: true, version: "10.0.0" },
];

// ============================================================
// 1. Node.js HTTP Server Detection Tests
// ============================================================

test("detection: Express application is supported", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        scripts: { dev: "tsx watch src/server.ts" },
        dependencies: { express: "^4.21.0" },
      }),
    },
    {
      path: "src/server.ts",
      content: `import express from "express";\nconst app = express();\napp.get("/", (_req, res) => res.send("hi"));\napp.listen(3000);\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.equal(res.displayName, "Express");
  assert.equal(res.confidence, "high");
});

test("detection: Fastify application is supported", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        scripts: { dev: "tsx watch src/index.ts" },
        dependencies: { fastify: "^5.0.0" },
      }),
    },
    {
      path: "src/index.ts",
      content: `import Fastify from "fastify";\nconst fastify = Fastify();\nfastify.listen({ port: 3000 });\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.equal(res.displayName, "Fastify");
});

test("detection: Native Node.js HTTP server is supported without framework deps", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        type: "module",
        scripts: { dev: "tsx watch src/index.ts" },
        devDependencies: { tsx: "^4.0.0" },
      }),
    },
    {
      path: "src/index.ts",
      content: `import http from "node:http";\nconst server = http.createServer((_req, res) => res.end("hello"));\nserver.listen(3000, "127.0.0.1");\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.equal(res.displayName, "Node.js HTTP");
});

test("detection: Hono application with @hono/node-server is supported", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        scripts: { dev: "tsx watch src/index.ts" },
        dependencies: { hono: "^4.6.0", "@hono/node-server": "^1.13.0" },
      }),
    },
    {
      path: "src/index.ts",
      content: `import { Hono } from "hono";\nimport { serve } from "@hono/node-server";\nconst app = new Hono();\nserve({ fetch: app.fetch, port: 3000 });\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.match(res.displayName, /Hono/);
});

test("detection: Koa application is supported", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        scripts: { start: "node src/app.js" },
        dependencies: { koa: "^2.15.0" },
      }),
    },
    {
      path: "src/app.js",
      content: `import Koa from "koa";\nconst app = new Koa();\napp.listen(3000);\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.equal(res.displayName, "Koa");
});

test("detection: PATCH-Node-Verification CLI-only script is rejected with exact message", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        name: "patch-node-verification",
        type: "module",
        scripts: {
          dev: "tsx watch src/index.ts",
          build: "tsc",
          start: "node dist/index.js",
          test: "node --test",
        },
        devDependencies: {
          "@types/node": "^22",
          tsx: "^4",
          typescript: "^5",
        },
      }),
    },
    {
      path: "src/index.ts",
      content: `export function getGreeting(): string {\n  return "PATCH-Node-Verification is running.";\n}\nconsole.log(getGreeting());\n`,
    },
  ]);
  assert.equal(res.supported, false);
  assert.equal(res.framework, "node");
  assert.equal(res.shortReason, "No HTTP server detected");
  assert.equal(
    res.reason,
    "This Node.js project has a development script, but no recognizable HTTP server was detected. Live preview requires an HTTP application."
  );
});

test("detection: missing startup script is rejected clearly", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({ name: "utils", scripts: { build: "tsc", test: "node --test" } }),
    },
  ]);
  assert.equal(res.supported, false);
  assert.equal(res.shortReason, "No startup script found");
});

test("detection: misleading dev script without server code is rejected", () => {
  const echoScript = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { dev: "echo starting fake server" } }),
    },
  ]);
  assert.equal(echoScript.supported, false);
  assert.equal(echoScript.shortReason, "No HTTP server detected");

  const commentedServer = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { dev: "tsx watch src/index.ts" } }),
    },
    {
      path: "src/index.ts",
      content: `// import http from "node:http";\n// http.createServer().listen(3000);\nconsole.log("just a cli");\n`,
    },
  ]);
  assert.equal(commentedServer.supported, false);
  assert.equal(commentedServer.shortReason, "No HTTP server detected");
});

test("detection: uncertain structure (bare listen or missing entrypoint) is NOT auto-launched", () => {
  const bareListen = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { dev: "node worker.js" } }),
    },
    {
      path: "worker.js",
      content: `const emitter = makeCustomBus();\nemitter.listen(1234);\n`,
    },
  ]);
  assert.equal(bareListen.supported, false);
  assert.equal(bareListen.confidence, "uncertain");
  assert.equal(bareListen.shortReason, "No HTTP server detected");

  const barePackageOnly = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({ scripts: { start: "node server.js" } }),
    },
  ]);
  assert.equal(barePackageOnly.supported, false);
  assert.equal(barePackageOnly.confidence, "uncertain");
  assert.equal(barePackageOnly.shortReason, "No HTTP server detected");
});

test("detection: custom but valid web-server entrypoint is supported", () => {
  const res = detectPreviewFramework([
    {
      path: "package.json",
      content: JSON.stringify({
        scripts: { dev: "tsx watch src/bootstrap/api-entry.ts" },
        devDependencies: { tsx: "^4" },
      }),
    },
    {
      path: "src/bootstrap/api-entry.ts",
      content: `import { createServer } from "node:http";\nconst s = createServer((_req, res) => res.end("custom"));\ns.listen(4000);\n`,
    },
  ]);
  assert.equal(res.supported, true);
  assert.equal(res.framework, "node");
  assert.equal(res.displayName, "Node.js HTTP");
});

// ============================================================
// 2. Process-Tree Discovery & Lifecycle Termination Tests
// ============================================================

test("process-tree: collectDescendants finds children and grandchildren only", () => {
  const snapshot = [
    { pid: 100, ppid: 1, name: "unrelated.exe" },
    { pid: 200, ppid: 1, name: "node.exe" }, // npm root
    { pid: 201, ppid: 200, name: "cmd.exe" }, // child
    { pid: 202, ppid: 201, name: "node.exe" }, // grandchild (vite)
    { pid: 203, ppid: 202, name: "esbuild.exe" }, // great-grandchild
    { pid: 999, ppid: 100, name: "other-child.exe" }, // unrelated
  ];
  const desc = collectDescendants(200, snapshot);
  assert.deepEqual(
    desc.map((d) => d.pid),
    [201, 202, 203]
  );
});

test("windows: graceful process-tree shutdown succeeds without force", async () => {
  const child = createFakeChild(2000);
  const alive = new Set([2000, 2001]);
  const taskkillCalls = [];
  const logs = [];

  const result = await terminateProcessTree(child, child.isExited, child.exitPromise, {
    platform: "win32",
    listProcessTree: async () => [{ pid: 2001, ppid: 2000, name: "node.exe" }],
    isPidAlive: (pid) => alive.has(pid),
    gracefulTimeoutMs: 500,
    verifyTimeoutMs: 300,
    verifyPollIntervalMs: 10,
    log: (m) => logs.push(m),
    runTaskkill: async (args) => {
      taskkillCalls.push(args);
      alive.delete(2000);
      alive.delete(2001);
      child.emitClose(0, null);
      return { exitCode: 0, stdout: "SUCCESS", stderr: "" };
    },
  });

  assert.equal(result.method, "graceful");
  assert.equal(result.verifiedDead, true);
  assert.equal(result.forceEscalated, false);
  assert.equal(result.gracefulTimedOut, false);
  assert.deepEqual(taskkillCalls, [["/pid", "2000", "/T"]]);
  assert.ok(logs.some((l) => l.includes("Graceful stop requested")));
  assert.ok(logs.some((l) => l.includes("Termination verified")));
});

test("windows: headless console process escalates immediately without 4s stall", async () => {
  const child = createFakeChild(3000);
  const alive = new Set([3000, 3001, 3002]);
  const taskkillCalls = [];
  const logs = [];

  const startedAt = Date.now();
  const result = await terminateProcessTree(child, child.isExited, child.exitPromise, {
    platform: "win32",
    listProcessTree: async () => [
      { pid: 3001, ppid: 3000, name: "cmd.exe" },
      { pid: 3002, ppid: 3001, name: "node.exe" },
    ],
    isPidAlive: (pid) => alive.has(pid),
    gracefulTimeoutMs: 4_000,
    verifyTimeoutMs: 300,
    verifyPollIntervalMs: 10,
    log: (m) => logs.push(m),
    runTaskkill: async (args) => {
      taskkillCalls.push(args);
      if (!args.includes("/F")) {
        return {
          exitCode: 1,
          stdout: "",
          stderr: "ERROR: The process with PID 3000 could not be terminated. Reason: This process can only be terminated forcefully (with /F option).",
        };
      }
      alive.delete(3000);
      alive.delete(3001);
      alive.delete(3002);
      child.emitClose(1, null);
      return { exitCode: 0, stdout: "SUCCESS", stderr: "" };
    },
  });
  const elapsed = Date.now() - startedAt;

  assert.equal(isWindowsForceRequiredMessage("This process can only be terminated forcefully (with /F option)."), true);
  assert.ok(elapsed < 1_000, `Expected fast escalation, took ${elapsed}ms`);
  assert.equal(result.method, "forced_tree");
  assert.equal(result.gracefulUnavailable, true);
  assert.equal(result.forceEscalated, true);
  assert.equal(result.verifiedDead, true);
  assert.deepEqual(taskkillCalls, [
    ["/pid", "3000", "/T"],
    ["/pid", "3000", "/T", "/F"],
  ]);
  assert.ok(logs.some((l) => l.includes("Forced process-tree termination initiated")));
  assert.ok(logs.some((l) => l.includes("Termination verified")));
});

test("windows: fallback terminates grandchildren leaf-first when tree taskkill fails", async () => {
  const child = createFakeChild(4000);
  const alive = new Set([4000, 4001, 4002]);
  const taskkillCalls = [];

  const result = await terminateProcessTree(child, child.isExited, child.exitPromise, {
    platform: "win32",
    listProcessTree: async () => [
      { pid: 4001, ppid: 4000, name: "cmd.exe" },
      { pid: 4002, ppid: 4001, name: "node.exe" },
    ],
    isPidAlive: (pid) => alive.has(pid),
    gracefulTimeoutMs: 100,
    verifyTimeoutMs: 200,
    verifyPollIntervalMs: 10,
    runTaskkill: async (args) => {
      taskkillCalls.push(args);
      if (args.includes("/T")) {
        return { exitCode: 1, stdout: "", stderr: "ERROR: tree kill failed" };
      }
      const targetPid = Number(args[1]);
      alive.delete(targetPid);
      if (alive.size === 1 && alive.has(4000)) {
        // simulate root exiting on SIGKILL fallback
      }
      return { exitCode: 0, stdout: "SUCCESS", stderr: "" };
    },
  });

  // Override kill to simulate SIGKILL finishing root
  assert.equal(child.killCalls[0], "SIGKILL");
  assert.deepEqual(taskkillCalls.slice(2), [
    ["/pid", "4002", "/F"],
    ["/pid", "4001", "/F"],
  ]);
  assert.equal(result.method, "unverified");
  assert.equal(result.verifiedDead, false);
  assert.deepEqual(result.remainingPids, [4000]);
});

test("windows: unverified termination does NOT mark server stopped or release port", async () => {
  const persistence = createInMemoryPersistence();
  let wsCleaned = false;
  const fakeChild = createFakeChild(5555);

  const manager = new PreviewServerManager({
    loadProject: async (userId, projectId) => ({
      id: projectId,
      userId,
      source: "created",
      name: "Express App",
      framework: null,
      primaryLanguage: null,
      packageManager: "npm",
      treeFileCount: 2,
      loadFiles: async () => [
        { path: "package.json", content: JSON.stringify({ dependencies: { express: "^4" }, scripts: { dev: "node server.js" } }) },
        { path: "server.js", content: "import express from 'express';\nconst app = express();\napp.listen(3000);\n" },
      ],
    }),
    persistence,
    materializeWorkspace: async () => ({
      rootDir: "C:\\tmp\\patch-fake",
      fileCount: 2,
      totalBytes: 100,
      skippedSensitiveCount: 0,
      skippedLargeCount: 0,
      pythonVenvDir: null,
      cleanup: async () => { wsCleaned = true; },
    }),
    detectRuntimes: async () => NODE_RUNTIMES,
    evaluateReadiness: async () => READY_READINESS,
    resolveInvocation: (cmd, args) => ({ executable: cmd, args, exists: true }),
    spawnProcess: () => fakeChild,
    isPortAvailable: async () => true,
    probeHttp: async () => ({ reachable: true, statusCode: 200 }),
    healthCheckIntervalMs: 10,
    isDisabled: () => false,
    processLifecycle: {
      platform: "win32",
      listProcessTree: async () => [{ pid: 5556, ppid: 5555, name: "node.exe" }],
      isPidAlive: () => true,
      gracefulTimeoutMs: 50,
      verifyTimeoutMs: 50,
      verifyPollIntervalMs: 10,
      runTaskkill: async () => ({ exitCode: 1, stdout: "", stderr: "access denied" }),
    },
  });

  await manager.start("user-1", "proj-stuck", { awaitReady: true });
  await assert.rejects(
    () => manager.stop("user-1", "proj-stuck"),
    (err) => err.code === "SERVER_STOP_FAILED"
  );

  // Must remain failed, NOT stopped, and workspace must NOT be cleaned up while alive
  const persisted = await persistence.findByProjectId("proj-stuck");
  assert.equal(persisted.status, "failed");
  assert.equal(wsCleaned, false);
});

test("POSIX regression: SIGTERM graceful stop and SIGKILL timeout fallback", async () => {
  // 1. Graceful SIGTERM succeeds
  const gracefulChild = createFakeChild(6000);
  const gracefulKill = gracefulChild.kill.bind(gracefulChild);
  gracefulChild.kill = (sig) => {
    gracefulKill(sig);
    if (sig === "SIGTERM") {
      setTimeout(() => gracefulChild.emitClose(0, "SIGTERM"), 10);
    }
    return true;
  };
  const gracefulResult = await terminateProcessTree(
    gracefulChild,
    gracefulChild.isExited,
    gracefulChild.exitPromise,
    {
      platform: "linux",
      gracefulTimeoutMs: 200,
      verifyTimeoutMs: 100,
      verifyPollIntervalMs: 10,
      isPidAlive: () => !gracefulChild.isExited(),
      runTaskkill: async () => { throw new Error("taskkill must not be called on POSIX"); },
    }
  );
  assert.deepEqual(gracefulChild.killCalls, ["SIGTERM"]);
  assert.equal(gracefulResult.method, "graceful");
  assert.equal(gracefulResult.verifiedDead, true);
  assert.equal(gracefulResult.forceEscalated, false);

  // 2. SIGTERM times out -> SIGKILL fallback
  const stubbornChild = createFakeChild(6001);
  const stubbornKill = stubbornChild.kill.bind(stubbornChild);
  stubbornChild.kill = (sig) => {
    stubbornKill(sig);
    if (sig === "SIGKILL") {
      setTimeout(() => stubbornChild.emitClose(137, "SIGKILL"), 10);
    }
    return true;
  };
  const stubbornResult = await terminateProcessTree(
    stubbornChild,
    stubbornChild.isExited,
    stubbornChild.exitPromise,
    {
      platform: "linux",
      gracefulTimeoutMs: 40,
      verifyTimeoutMs: 200,
      verifyPollIntervalMs: 10,
      isPidAlive: () => !stubbornChild.isExited(),
    }
  );
  assert.deepEqual(stubbornChild.killCalls, ["SIGTERM", "SIGKILL"]);
  assert.equal(stubbornResult.gracefulTimedOut, true);
  assert.equal(stubbornResult.forceEscalated, true);
  assert.equal(stubbornResult.verifiedDead, true);
});

test("stale persisted PID is never passed to taskkill or process.kill", async () => {
  let taskkillCalled = false;
  const persistence = createInMemoryPersistence();
  await persistence.upsert({
    projectId: "proj-stale-safe",
    userId: "user-1",
    runtime: "node",
    framework: "vite",
    pid: 123456,
    port: 5173,
    host: "127.0.0.1",
    previewUrl: "http://127.0.0.1:5173",
    command: "npm",
    arguments: ["run", "dev"],
    status: "running",
    exitCode: null,
    lastError: null,
    startedAt: new Date(),
    lastActivityAt: new Date(),
    stoppedAt: null,
  });

  const manager = new PreviewServerManager({
    loadProject: async (userId, projectId) => ({
      id: projectId,
      userId,
      source: "created",
      name: "Vite",
      framework: null,
      primaryLanguage: null,
      packageManager: "npm",
      treeFileCount: 1,
      loadFiles: async () => [
        { path: "package.json", content: JSON.stringify({ devDependencies: { vite: "^6" }, scripts: { dev: "vite" } }) },
      ],
    }),
    persistence,
    detectRuntimes: async () => NODE_RUNTIMES,
    evaluateReadiness: async () => READY_READINESS,
    isDisabled: () => false,
    processLifecycle: {
      platform: "win32",
      runTaskkill: async () => {
        taskkillCalled = true;
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    },
  });

  const stopped = await manager.stop("user-1", "proj-stale-safe");
  assert.equal(taskkillCalled, false);
  assert.equal(stopped.status, "exited");
  assert.equal(stopped.staleRecovered, true);
  assert.equal(stopped.pid, null);
});

test("CLI-only Node.js project is rejected immediately by manager.start without launching or timeout", async () => {
  let spawnCount = 0;
  const manager = new PreviewServerManager({
    loadProject: async (userId, projectId) => ({
      id: projectId,
      userId,
      source: "created",
      name: "PATCH-Node-Verification",
      framework: null,
      primaryLanguage: null,
      packageManager: "npm",
      treeFileCount: 2,
      loadFiles: async () => [
        {
          path: "package.json",
          content: JSON.stringify({
            name: "patch-node-verification",
            scripts: { dev: "tsx watch src/index.ts" },
            devDependencies: { tsx: "^4", typescript: "^5" },
          }),
        },
        {
          path: "src/index.ts",
          content: `console.log("PATCH-Node-Verification is running.");\n`,
        },
      ],
    }),
    persistence: createInMemoryPersistence(),
    detectRuntimes: async () => NODE_RUNTIMES,
    evaluateReadiness: async () => READY_READINESS,
    spawnProcess: () => {
      spawnCount += 1;
      return createFakeChild(7000);
    },
    isDisabled: () => false,
  });

  const startedAt = Date.now();
  await assert.rejects(
    () => manager.start("user-1", "proj-node-cli"),
    (err) =>
      err.code === "UNSUPPORTED_FRAMEWORK" &&
      err.message.includes("no recognizable HTTP server was detected")
  );
  assert.equal(spawnCount, 0);
  assert.ok(Date.now() - startedAt < 500);
});

test("integration: real local Node.js HTTP child starts, responds, and shuts down cleanly", async () => {
  const port = 0;
  const child = spawn(
    process.execPath,
    [
      "-e",
      [
        "const http = require('node:http');",
        `const s = http.createServer((req, res) => { res.writeHead(200); res.end('ok'); });`,
        `s.listen(${port}, '127.0.0.1', () => { console.log('PORT=' + s.address().port); });`,
      ].join("\n"),
    ],
    {
      windowsHide: true,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let boundPort = null;
  let exited = false;
  let resolveExit;
  const exitPromise = new Promise((r) => {
    resolveExit = r;
  });
  child.on("close", () => {
    exited = true;
    resolveExit();
  });

  try {
    boundPort = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timed out waiting for PORT")), 5_000);
      child.stdout.on("data", (chunk) => {
        const m = chunk.toString("utf8").match(/PORT=(\d+)/);
        if (m) {
          clearTimeout(timer);
          resolve(Number(m[1]));
        }
      });
      child.once("error", reject);
    });

    const probe = await probePreviewHttp(boundPort, { host: "127.0.0.1" });
    assert.equal(probe.reachable, true);
    assert.equal(probe.statusCode, 200);

    // Direct clean termination check via SIGTERM/TerminateProcess
    child.kill("SIGTERM");
    await Promise.race([
      exitPromise,
      new Promise((r) => setTimeout(r, 3_000)),
    ]);
    assert.equal(exited, true);

    const afterProbe = await probePreviewHttp(boundPort, { host: "127.0.0.1", timeoutMs: 500 });
    assert.equal(afterProbe.reachable, false);
  } finally {
    if (!exited) {
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
    }
  }
});
