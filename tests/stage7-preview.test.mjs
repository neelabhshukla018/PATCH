import assert from "node:assert/strict";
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

function createFakeChild(pid = 4242, options = {}) {
  const child = new EventEmitter();
  child.pid = pid;
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.killed = false;
  child.exitCode = null;
  child.killCalls = [];
  child.kill = (sig) => {
    child.killCalls.push(sig ?? "SIGTERM");
    child.killed = true;
    if (!options.ignoreKill) {
      setTimeout(() => {
        child.exitCode = 0;
        child.emit("close", 0, sig ?? "SIGTERM");
      }, 15);
    }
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

function createReadyWorkspace() {
  let cleaned = false;
  return {
    get cleaned() {
      return cleaned;
    },
    workspace: {
      rootDir: "C:\\tmp\\patch-exec-fake",
      fileCount: 3,
      totalBytes: 256,
      skippedSensitiveCount: 0,
      skippedLargeCount: 0,
      pythonVenvDir: null,
      cleanup: async () => {
        cleaned = true;
      },
    },
  };
}

const commonMocks = {
  "server-only": {},
  "@/lib/prisma": { prisma: {} },
  "@/lib/projects/project-service": { validateProjectOwnership: async () => { throw new Error("not mocked"); } },
  "@/lib/session": { getServerSession: async () => null },
};

const READY_READINESS = {
  status: "ready",
  runtime: "node",
  initialized: true,
  persistedFileCount: 3,
  treeFileCount: 3,
  hasPackageJson: true,
  packageJsonValid: true,
  packageManager: "npm",
  packageManagerSupported: true,
  hasLockfile: false,
  lockfileName: null,
  dependenciesDeclared: 1,
  dependenciesInstalled: true,
  dependencyCacheKey: "abc123",
  unsupportedPackageManagerReason: null,
  writesPersisted: false,
  message: "Ready",
};

const NODE_RUNTIMES = [
  { name: "node", available: true, version: "v22.0.0" },
  { name: "npm", available: true, version: "10.0.0" },
  { name: "python", available: true, version: "Python 3.12.0" },
];

const load = createTsLoader(commonMocks);
const { detectPreviewFramework, resolvePreviewCommandArgs } = load("lib/agent/preview/framework-detector.ts");
const { PreviewPortManager } = load("lib/agent/preview/port-manager.ts");
const { BoundedPreviewLogBuffer } = load("lib/agent/preview/log-buffer.ts");
const { PreviewServerManager } = load("lib/agent/preview/preview-server-manager.ts");

function makeManager({
  files,
  source = "created",
  readiness = READY_READINESS,
  spawnFn,
  isPortAvailable = async () => true,
  probeHttp = async () => ({ reachable: true, statusCode: 200 }),
  persistence = createInMemoryPersistence(),
  gracefulStopTimeoutMs = 150,
  processLifecycle,
}) {
  const ws = createReadyWorkspace();
  const spawned = [];
  const manager = new PreviewServerManager({
    loadProject: async (userId, projectId) => ({
      id: projectId,
      userId,
      source,
      name: "Demo",
      framework: null,
      primaryLanguage: null,
      packageManager: "npm",
      treeFileCount: files.length,
      loadFiles: async () => files,
    }),
    persistence,
    materializeWorkspace: async () => ws.workspace,
    detectRuntimes: async () => NODE_RUNTIMES,
    evaluateReadiness: async () => readiness,
    resolveInvocation: (cmd, args) => ({ executable: cmd, args, exists: true }),
    spawnProcess: (cmd, args, opts) => {
      const child = spawnFn ? spawnFn(cmd, args, opts) : createFakeChild(5000 + spawned.length);
      spawned.push({ cmd, args, opts, child });
      return child;
    },
    isPortAvailable,
    probeHttp,
    gracefulStopTimeoutMs,
    healthCheckIntervalMs: 15,
    isDisabled: () => false,
    processLifecycle: processLifecycle ?? {
      platform: "linux",
      listProcessTree: async () => [],
      isPidAlive: () => false,
      verifyTimeoutMs: 100,
      verifyPollIntervalMs: 10,
    },
  });
  return { manager, spawned, ws, persistence };
}

test("framework detection: Next.js, Vite, valid Node.js, and rejects generic Python", () => {
  const next = detectPreviewFramework([
    { path: "package.json", content: JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }) },
  ]);
  assert.equal(next.supported, true);
  assert.equal(next.framework, "nextjs");
  assert.equal(next.defaultPort, 3000);
  assert.deepEqual(resolvePreviewCommandArgs(next.args, 3002), ["run", "dev", "--", "--hostname", "127.0.0.1", "--port", "3002"]);

  const vite = detectPreviewFramework([
    { path: "package.json", content: JSON.stringify({ devDependencies: { vite: "^6.0.0" }, scripts: { dev: "vite" } }) },
  ]);
  assert.equal(vite.supported, true);
  assert.equal(vite.framework, "vite");
  assert.equal(vite.defaultPort, 5173);
  assert.ok(vite.args.includes("--strictPort"));

  const nodeWeb = detectPreviewFramework([
    { path: "package.json", content: JSON.stringify({ scripts: { start: "node server.js" } }) },
    { path: "server.js", content: "import http from 'node:http';\nhttp.createServer((req, res) => res.end('ok')).listen(3000);\n" },
  ]);
  assert.equal(nodeWeb.supported, true);
  assert.equal(nodeWeb.framework, "node");
  assert.equal(nodeWeb.scriptName, "start");

  const nodeLib = detectPreviewFramework([
    { path: "package.json", content: JSON.stringify({ name: "my-lib", scripts: { test: "node --test" } }) },
  ]);
  assert.equal(nodeLib.supported, false);

  const genericPy = detectPreviewFramework([
    { path: "pyproject.toml", content: '[project]\nname = "utils"\ndependencies = ["requests"]\n' },
    { path: "src/app/main.py", content: "print('hello')\n" },
  ]);
  assert.equal(genericPy.supported, false);
  assert.match(genericPy.reason, /No recognized Python web framework/i);

  const fastApi = detectPreviewFramework([
    { path: "requirements.txt", content: "fastapi\nuvicorn\n" },
    { path: "main.py", content: "from fastapi import FastAPI\napp = FastAPI()\n" },
  ]);
  assert.equal(fastApi.supported, true);
  assert.equal(fastApi.runtime, "python");
  assert.equal(fastApi.defaultPort, 8000);
});

test("start lifecycle: Next.js, Vite, and Node.js reach running with shell: false", async () => {
  const cases = [
    {
      name: "nextjs",
      files: [{ path: "package.json", content: JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }) }],
      expectedPort: 3000,
    },
    {
      name: "vite",
      files: [{ path: "package.json", content: JSON.stringify({ devDependencies: { vite: "^6.0.0" }, scripts: { dev: "vite" } }) }],
      expectedPort: 5173,
    },
    {
      name: "node",
      files: [
        { path: "package.json", content: JSON.stringify({ dependencies: { express: "^4.21.0" }, scripts: { dev: "node index.js" } }) },
        { path: "index.js", content: "import express from 'express';\nconst app = express();\napp.listen(3000);\n" },
      ],
      expectedPort: 3000,
    },
  ];

  for (const c of cases) {
    const { manager, spawned } = makeManager({ files: c.files });
    const dto = await manager.start("user-1", `proj-${c.name}`, { awaitReady: true });
    assert.equal(dto.status, "running");
    assert.equal(dto.port, c.expectedPort);
    assert.equal(dto.previewUrl, `http://127.0.0.1:${c.expectedPort}`);
    assert.equal(spawned.length, 1);
    assert.equal(spawned[0].opts.shell, false);
    assert.equal(spawned[0].opts.env.HOST, "127.0.0.1");
    assert.equal(spawned[0].opts.env.NODE_ENV, "development");
    await manager.shutdownAll();
  }
});

test("rejects unsupported Python project and uninstalled dependencies", async () => {
  const py = makeManager({
    files: [
      { path: "pyproject.toml", content: '[project]\nname = "cli"\n' },
      { path: "src/app/main.py", content: "print('hi')\n" },
    ],
  });
  await assert.rejects(
    () => py.manager.start("user-1", "proj-py"),
    (err) => err.code === "UNSUPPORTED_FRAMEWORK"
  );

  const uninstalled = makeManager({
    files: [{ path: "package.json", content: JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }) }],
    readiness: { ...READY_READINESS, status: "dependencies_not_installed", dependenciesInstalled: false },
  });
  await assert.rejects(
    () => uninstalled.manager.start("user-1", "proj-deps"),
    (err) => err.code === "DEPENDENCIES_NOT_INSTALLED"
  );
});

test("duplicate-start prevention and port collision handling", async () => {
  const files = [{ path: "package.json", content: JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }) }];
  const { manager } = makeManager({
    files,
    isPortAvailable: async (port) => port !== 3000,
  });

  const started = await manager.start("user-1", "proj-1", { awaitReady: true });
  assert.equal(started.port, 3001);

  await assert.rejects(
    () => manager.start("user-1", "proj-1"),
    (err) => err.code === "SERVER_ALREADY_RUNNING"
  );

  // Port manager prevents two projects from sharing a reserved port
  const pm = new PreviewPortManager();
  const p1 = await pm.allocatePort("a", 3000, 3010, { isPortAvailable: async () => true });
  const p2 = await pm.allocatePort("b", 3000, 3010, { isPortAvailable: async () => true });
  assert.equal(p1, 3000);
  assert.equal(p2, 3001);

  await manager.shutdownAll();
});

test("startup timeout marks server failed and cleans up workspace", async () => {
  const files = [
    { path: "package.json", content: JSON.stringify({ scripts: { dev: "node server.js" } }) },
    { path: "server.js", content: "import http from 'node:http';\nhttp.createServer(() => {}).listen(3000);\n" },
  ];
  const { manager, ws } = makeManager({
    files,
    probeHttp: async () => ({ reachable: false, statusCode: null }),
  });

  await assert.rejects(
    () => manager.start("user-1", "proj-timeout", { awaitReady: true, startupTimeoutMs: 60 }),
    (err) => err.code === "STARTUP_TIMEOUT"
  );
  assert.equal(ws.cleaned, true);
});

test("stop, restart, unexpected exit detection, and shutdown cleanup", async () => {
  const files = [
    { path: "package.json", content: JSON.stringify({ scripts: { dev: "node server.js" } }) },
    { path: "server.js", content: "import http from 'node:http';\nhttp.createServer((_, res) => res.end('ok')).listen(3000);\n" },
  ];
  const { manager, spawned, ws } = makeManager({ files });

  const first = await manager.start("user-1", "proj-life", { awaitReady: true });
  assert.equal(first.status, "running");

  const stopped = await manager.stop("user-1", "proj-life");
  assert.equal(stopped.status, "stopped");
  assert.equal(ws.cleaned, true);

  const restarted = await manager.restart("user-1", "proj-life", { awaitReady: true });
  assert.equal(restarted.status, "running");
  assert.equal(spawned.length, 2);

  // Simulate unexpected crash of second process
  spawned[1].child.emit("close", 1, null);
  await new Promise((r) => setTimeout(r, 20));
  const status = await manager.getStatus("user-1", "proj-life");
  assert.equal(status.server.status, "exited");
  assert.equal(status.server.exitCode, 1);

  // Start again and test shutdownAll
  await manager.start("user-1", "proj-life", { awaitReady: true });
  await manager.shutdownAll();
  const afterShutdown = await manager.getStatus("user-1", "proj-life");
  assert.equal(afterShutdown.server.status, "stopped");
});

test("stale persisted PID record is recovered cleanly as exited", async () => {
  const persistence = createInMemoryPersistence();
  await persistence.upsert({
    projectId: "proj-stale",
    userId: "user-1",
    runtime: "node",
    framework: "nextjs",
    pid: 99999,
    port: 3000,
    host: "127.0.0.1",
    previewUrl: "http://127.0.0.1:3000",
    command: "npm",
    arguments: ["run", "dev"],
    status: "running",
    exitCode: null,
    lastError: null,
    startedAt: new Date(),
    lastActivityAt: new Date(),
    stoppedAt: null,
  });

  const { manager } = makeManager({
    files: [{ path: "package.json", content: JSON.stringify({ dependencies: { next: "16.0.0" }, scripts: { dev: "next dev" } }) }],
    persistence,
  });
  const status = await manager.getStatus("user-1", "proj-stale");
  assert.equal(status.server.status, "exited");
  assert.equal(status.server.pid, null);
  assert.equal(status.server.staleRecovered, true);
  assert.equal(status.canStart, true);
});

test("log buffering is bounded and redacts secrets", () => {
  const original = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgresql://admin:supersecretpw@db.example.com:5432/patch";
  try {
    const buffer = new BoundedPreviewLogBuffer(15, 2048);
    buffer.appendChunk("stdout", `connecting to ${process.env.DATABASE_URL}\n`);
    buffer.appendChunk("stderr", "token ghp_1234567890abcdef1234567890\n");
    for (let i = 0; i < 30; i++) {
      buffer.appendChunk("stdout", `line-${i}\n`);
    }
    const snap = buffer.getSince(0, 50);
    assert.equal(snap.truncated, true);
    assert.ok(snap.logs.length <= 15);

    const secretBuf = new BoundedPreviewLogBuffer(20, 4096);
    secretBuf.appendChunk("stdout", `db=${process.env.DATABASE_URL}\n`);
    secretBuf.appendChunk("stderr", "ghp_abcdefghijklmnopqrstuvwxyz123456\n");
    const joined = secretBuf.getSince(0, 20).logs.map((l) => l.line).join("\n");
    assert.ok(!joined.includes("supersecretpw"));
    assert.ok(!joined.includes("ghp_abcdefghijklmnopqrstuvwxyz123456"));
    assert.match(joined, /REDACTED/);
  } finally {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  }
});

test("GitHub read-only restrictions and API auth enforcement", async () => {
  const gh = makeManager({
    files: [],
    source: "github",
  });
  await assert.rejects(
    () => gh.manager.start("user-1", "proj-gh"),
    (err) => err.code === "READ_ONLY_PROJECT" && err.status === 403
  );
  const ghStatus = await gh.manager.getStatus("user-1", "proj-gh");
  assert.equal(ghStatus.canStart, false);
  assert.equal(ghStatus.capabilities.readOnly, true);

  const local = makeManager({ files: [], source: "local" });
  await assert.rejects(
    () => local.manager.start("user-1", "proj-local"),
    (err) => err.code === "BRIDGE_REQUIRED" && err.status === 501
  );

  // Unauthenticated API route check
  const routeMod = load("app/api/projects/[projectId]/preview/start/route.ts");
  const res = await routeMod.POST(new Request("http://localhost/api/projects/00000000-0000-4000-8000-000000000001/preview/start", { method: "POST" }), {
    params: Promise.resolve({ projectId: "00000000-0000-4000-8000-000000000001" }),
  });
  assert.equal(res.status, 401);
});
