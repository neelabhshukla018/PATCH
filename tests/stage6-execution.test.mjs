import assert from "node:assert/strict";
import crypto from "node:crypto";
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

function createInMemoryPrisma() {
  const projects = new Map();
  const projectFiles = new Map();
  const executions = new Map();
  const tasks = new Map();
  const plans = new Map();
  const conversations = new Map();
  let seq = 0;

  const client = {
    project: {
      async findFirst({ where }) {
        const p = projects.get(where.id);
        if (!p) return null;
        if (where.userId && p.userId !== where.userId) return null;
        return structuredClone(p);
      },
    },
    projectFile: {
      async findMany({ where }) {
        return Array.from(projectFiles.values())
          .filter((f) => f.projectId === where.projectId)
          .map((f) => structuredClone(f));
      },
    },
    agentConversation: {
      async findFirst({ where }) {
        const c = conversations.get(where.id);
        if (!c) return null;
        if (where.projectId && c.projectId !== where.projectId) return null;
        if (where.userId && c.userId !== where.userId) return null;
        return structuredClone(c);
      },
    },
    agentTaskPlan: {
      async findFirst({ where }) {
        const p = plans.get(where.id);
        if (!p) return null;
        if (where.projectId && p.projectId !== where.projectId) return null;
        if (where.userId && p.userId !== where.userId) return null;
        return structuredClone(p);
      },
    },
    agentTask: {
      async findFirst({ where }) {
        const t = tasks.get(where.id);
        if (!t) return null;
        const plan = plans.get(t.planId);
        if (!plan) return null;
        if (where.plan?.projectId && plan.projectId !== where.plan.projectId) return null;
        if (where.plan?.userId && plan.userId !== where.plan.userId) return null;
        return { id: t.id, planId: t.planId };
      },
      async findUnique({ where }) {
        const t = tasks.get(where.id);
        return t ? structuredClone(t) : null;
      },
      async update({ where, data }) {
        const t = tasks.get(where.id);
        if (!t) throw new Error("Task not found");
        Object.assign(t, data);
        return structuredClone(t);
      },
    },
    commandExecution: {
      async create({ data }) {
        seq += 1;
        const now = new Date(Date.now() + seq);
        const row = {
          id: crypto.randomUUID(),
          projectId: data.projectId,
          userId: data.userId,
          conversationId: data.conversationId ?? null,
          planId: data.planId ?? null,
          taskId: data.taskId ?? null,
          provider: data.provider,
          source: data.source,
          command: data.command,
          arguments: data.arguments ?? [],
          displayCommand: data.displayCommand,
          workingDirectory: data.workingDirectory ?? ".",
          riskLevel: data.riskLevel,
          status: data.status,
          requiresApproval: Boolean(data.requiresApproval),
          approvedAt: data.approvedAt ?? null,
          approvedByUserId: data.approvedByUserId ?? null,
          cancelledAt: data.cancelledAt ?? null,
          cancelledByUserId: data.cancelledByUserId ?? null,
          exitCode: data.exitCode ?? null,
          signal: data.signal ?? null,
          stdout: data.stdout ?? "",
          stderr: data.stderr ?? "",
          stdoutTruncated: Boolean(data.stdoutTruncated),
          stderrTruncated: Boolean(data.stderrTruncated),
          durationMs: data.durationMs ?? null,
          timeoutMs: data.timeoutMs,
          errorCode: data.errorCode ?? null,
          errorMessage: data.errorMessage ?? null,
          metadata: data.metadata ?? null,
          createdAt: now,
          startedAt: null,
          completedAt: null,
          updatedAt: now,
        };
        executions.set(row.id, row);
        return structuredClone(row);
      },
      async findFirst({ where }) {
        const row = executions.get(where.id);
        if (!row) return null;
        if (where.projectId && row.projectId !== where.projectId) return null;
        if (where.userId && row.userId !== where.userId) return null;
        return structuredClone(row);
      },
      async findMany({ where, orderBy, take, skip }) {
        let rows = Array.from(executions.values()).filter((r) => {
          if (where.userId && r.userId !== where.userId) return false;
          if (where.projectId && r.projectId !== where.projectId) return false;
          if (where.conversationId && r.conversationId !== where.conversationId) return false;
          if (where.planId && r.planId !== where.planId) return false;
          if (where.taskId && r.taskId !== where.taskId) return false;
          if (where.status && r.status !== where.status) return false;
          return true;
        });
        if (orderBy?.createdAt === "desc") {
          rows.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        }
        if (typeof skip === "number") rows = rows.slice(skip);
        if (typeof take === "number") rows = rows.slice(0, take);
        return rows.map((r) => structuredClone(r));
      },
      async count({ where }) {
        return Array.from(executions.values()).filter((r) => {
          if (where.userId && r.userId !== where.userId) return false;
          if (where.projectId && r.projectId !== where.projectId) return false;
          return true;
        }).length;
      },
      async update({ where, data }) {
        const row = executions.get(where.id);
        if (!row) throw new Error("Execution not found");
        Object.assign(row, data, { updatedAt: new Date() });
        return structuredClone(row);
      },
    },
  };

  return { client, projects, projectFiles, executions, tasks, plans, conversations };
}

test("command policy: permits safe read-only commands and requires approval for mutating scripts", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { evaluateCommandPolicy } = loader.load(
    "src/lib/agent/execution/command-policy.ts"
  );

  const readOnlyCases = [
    { command: "node", args: ["--version"] },
    { command: "npm", args: ["--version"] },
    { command: "git", args: ["status"] },
    { command: "git", args: ["diff"] },
    { command: "npx", args: ["prisma", "validate"] },
    { command: "python", args: ["-m", "pytest"] },
  ];
  for (const c of readOnlyCases) {
    const res = evaluateCommandPolicy(c);
    assert.equal(res.allowed, true, `Expected allowed: ${c.command} ${c.args.join(" ")}`);
    assert.equal(res.riskLevel, "read_only");
    assert.equal(res.requiresApproval, false);
  }

  const mutatingCases = [
    { command: "npm", args: ["run", "build"] },
    { command: "npm", args: ["run", "lint"] },
    { command: "npm", args: ["run", "typecheck"] },
    { command: "npm", args: ["test"] },
  ];
  for (const c of mutatingCases) {
    const res = evaluateCommandPolicy(c);
    assert.equal(res.allowed, true, `Expected allowed: ${c.command} ${c.args.join(" ")}`);
    assert.equal(res.riskLevel, "mutating");
    assert.equal(res.requiresApproval, true);
  }
});

test("command policy: blocks shells, dangerous commands, chaining, traversal, secrets, and git writes", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { evaluateCommandPolicy, parseStructuredCommandInput } = loader.load(
    "src/lib/agent/execution/command-policy.ts"
  );

  const blockedCases = [
    { command: "bash", args: ["-c", "echo hi"] },
    { command: "powershell", args: ["-Command", "dir"] },
    { command: "cmd.exe", args: ["/c", "dir"] },
    { command: "sudo", args: ["node", "--version"] },
    { command: "rm", args: ["-rf", "/"] },
    { command: "curl", args: ["https://evil.example"] },
    { command: "wget", args: ["https://evil.example"] },
    { command: "env", args: [] },
    { command: "printenv", args: [] },
    { command: "node", args: ["-e", "process.exit(0)"] },
    { command: "python", args: ["-c", "print(1)"] },
    { command: "git", args: ["push", "origin", "main"] },
    { command: "git", args: ["commit", "-m", "nope"] },
    { command: "npm", args: ["install", "lodash"] },
    { command: "npm", args: ["run", "dev"] },
    { command: "npm", args: ["exec", "evil"] },
    { command: "node", args: ["--version", "&&", "whoami"] },
    { command: "node", args: ["--check", "../../etc/passwd"] },
    { command: "node", args: ["--check", ".env"] },
    { command: "node", args: ["--version"], workingDirectory: "../secret" },
    { command: "/usr/bin/node", args: ["--version"] },
    { command: "C:\\Windows\\System32\\cmd.exe", args: [] },
  ];

  for (const c of blockedCases) {
    const res = evaluateCommandPolicy(c);
    assert.equal(res.allowed, false, `Expected blocked: ${JSON.stringify(c)}`);
    assert.equal(res.riskLevel, "dangerous");
  }

  assert.equal(parseStructuredCommandInput("node --version && whoami").ok, false);
  assert.equal(parseStructuredCommandInput('git log "unclosed').ok, false);
  const parsed = parseStructuredCommandInput('node --check "src/index.js"');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.command, "node");
  assert.deepEqual(parsed.args, ["--check", "src/index.js"]);
});

test("security: environment sanitization and secret scrubbing prevent secret leaks", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { buildSanitizedEnvironment, scrubSecretsFromOutput } = loader.load(
    "src/lib/agent/execution/command-policy.ts"
  );

  process.env.DATABASE_URL = "postgres://user:supersecretpassword@db.example/app";
  process.env.BETTER_AUTH_SECRET = "very-long-auth-secret-value-123456";
  process.env.GEMINI_API_KEY = "AIzaSyFakeKeyForTesting1234567890";

  const env = buildSanitizedEnvironment(os.tmpdir());
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.BETTER_AUTH_SECRET, undefined);
  assert.equal(env.GEMINI_API_KEY, undefined);
  assert.equal(env.NO_COLOR, "1");

  const scrubbed = scrubSecretsFromOutput(
    `oops ${process.env.DATABASE_URL} and ${process.env.BETTER_AUTH_SECRET} and ghp_abcdefghijklmnopqrstuvwxyz123456`
  );
  assert.equal(scrubbed.includes("supersecretpassword"), false);
  assert.equal(scrubbed.includes("very-long-auth-secret-value-123456"), false);
  assert.equal(scrubbed.includes("ghp_abcdefghijklmnopqrstuvwxyz123456"), false);
});

test("workspace materializer: isolates files, skips sensitive files, and cleans up", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const { materializeIsolatedWorkspace, resolveWorkspaceCwd } = loader.load(
    "src/lib/agent/execution/workspace-materializer.ts"
  );

  const ws = await materializeIsolatedWorkspace([
    { path: "index.js", content: "console.log('ok');\n" },
    { path: "src/app.js", content: "module.exports = 1;\n" },
    { path: ".env", content: "SECRET=do-not-materialize\n" },
    { path: "../escape.js", content: "bad\n" },
  ]);

  try {
    assert.equal(ws.fileCount, 2);
    assert.equal(ws.skippedSensitiveCount, 1);
    assert.equal(fs.existsSync(path.join(ws.rootDir, "index.js")), true);
    assert.equal(fs.existsSync(path.join(ws.rootDir, ".env")), false);

    const cwd = await resolveWorkspaceCwd(ws.rootDir, "src");
    assert.equal(cwd.endsWith("src"), true);

    await assert.rejects(() => resolveWorkspaceCwd(ws.rootDir, "../../"));
  } finally {
    await ws.cleanup();
  }

  assert.equal(fs.existsSync(ws.rootDir), false);
});

test("real execution: runs node --version, captures non-zero exit/stderr, and cleans up temp workspace", async () => {
  const userId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const store = createInMemoryPrisma();

  store.projects.set(projectId, {
    id: projectId,
    userId,
    source: "CREATED",
    name: "Exec Test Project",
    packageManager: "npm",
    framework: "node",
    primaryLanguage: "JavaScript",
    defaultBranch: null,
    selectedBranch: null,
    fileTree: [],
    githubInstallation: null,
  });
  store.projectFiles.set("f1", {
    projectId,
    path: "broken.js",
    content: "const x = ;\n",
    size: 12,
  });
  store.plans.set(planId, { id: planId, projectId, userId });
  store.tasks.set(taskId, {
    id: taskId,
    planId,
    status: "APPROVED",
    metadata: {},
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const service = loader.load("src/lib/agent/execution/execution-service.ts");

  // 1. Real read-only command succeeds
  const created = await service.createValidatedExecution({
    userId,
    projectId,
    command: "node",
    args: ["--version"],
  });
  assert.equal(created.canRunImmediately, true);
  assert.equal(created.execution.status, "queued");

  const done = await service.executePreparedCommand({
    userId,
    projectId,
    executionId: created.execution.id,
  });
  assert.equal(done.status, "completed");
  assert.equal(done.exitCode, 0);
  assert.match(done.stdout.trim(), /^v\d+\./);
  assert.ok(done.durationMs >= 0);

  // 2. Real syntax check on broken file returns non-zero exit & stderr and marks linked task FAILED
  const checkCreated = await service.createValidatedExecution({
    userId,
    projectId,
    command: "node",
    args: ["--check", "broken.js"],
    planId,
    taskId,
  });
  const checkDone = await service.executePreparedCommand({
    userId,
    projectId,
    executionId: checkCreated.execution.id,
  });
  assert.equal(checkDone.status, "failed");
  assert.notEqual(checkDone.exitCode, 0);
  assert.ok(checkDone.stderr.length > 0);
  assert.equal(store.tasks.get(taskId).status, "FAILED");

  // 3. Mutating command enters awaiting_approval and cannot bypass approval
  const mutCreated = await service.createValidatedExecution({
    userId,
    projectId,
    command: "npm",
    args: ["run", "build"],
    approved: true, // forged flag ignored
  });
  assert.equal(mutCreated.canRunImmediately, false);
  assert.equal(mutCreated.execution.status, "awaiting_approval");

  await assert.rejects(
    () =>
      service.executePreparedCommand({
        userId,
        projectId,
        executionId: mutCreated.execution.id,
      }),
    /approval/i
  );

  // Cancel awaiting command — never marks completed
  const cancelled = await service.cancelExecution({
    userId,
    projectId,
    executionId: mutCreated.execution.id,
  });
  assert.equal(cancelled.status, "cancelled");

  // 4. Dangerous command blocked and recorded
  await assert.rejects(
    () =>
      service.createValidatedExecution({
        userId,
        projectId,
        command: "rm",
        args: ["-rf", "/"],
      }),
    /blocked/i
  );

  const hist = await service.getProjectExecutionHistory({ userId, projectId });
  assert.equal(hist.total, 4);
  assert.equal(hist.executions.some((e) => e.status === "blocked"), true);
});

test("providers: LOCAL requires bridge, GITHUB is read-only unsupported, CREATED supports isolated exec", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const { getExecutionProviderForSource } = loader.load(
    "src/lib/agent/execution/provider-registry.ts"
  );

  const localCap = await getExecutionProviderForSource("local").getCapabilities({
    id: "p1",
    userId: "u1",
    source: "local",
    name: "Local",
    packageManager: "npm",
    framework: null,
    primaryLanguage: "TypeScript",
    selectedBranch: null,
    defaultBranch: null,
  });
  assert.equal(localCap.supported, false);
  assert.equal(localCap.requiresBridge, true);

  const ghCap = await getExecutionProviderForSource("github").getCapabilities({
    id: "p2",
    userId: "u1",
    source: "github",
    name: "GH",
    packageManager: "npm",
    framework: null,
    primaryLanguage: "TypeScript",
    selectedBranch: "main",
    defaultBranch: "main",
  });
  assert.equal(ghCap.supported, false);
  assert.equal(ghCap.readOnlyOnly, true);

  const createdCap = await getExecutionProviderForSource("created").getCapabilities({
    id: "p3",
    userId: "u1",
    source: "created",
    name: "Created",
    packageManager: "npm",
    framework: null,
    primaryLanguage: "TypeScript",
    selectedBranch: null,
    defaultBranch: null,
  });
  assert.equal(createdCap.supported, true);
  assert.equal(createdCap.isolated, true);
});

test("API auth & agent tool registry: rejects unauthenticated calls and registers execution tools", async () => {
  const store = createInMemoryPrisma();
  const projectId = crypto.randomUUID();
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
    "@/lib/session": { getServerSession: async () => null },
  });

  const route = loader.load(
    "src/app/api/projects/[projectId]/execution/route.ts"
  );
  const res = await route.POST(
    new Request(`http://localhost/api/projects/${projectId}/execution`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: "node", args: ["--version"] }),
    }),
    { params: Promise.resolve({ projectId }) }
  );
  assert.equal(res.status, 401);

  const { listRegisteredExecutionTools } = loader.load(
    "src/lib/agent/execution/agent-execution-tools.ts"
  );
  const tools = listRegisteredExecutionTools().map((t) => t.name);
  assert.deepEqual(tools.sort(), [
    "cancel_execution",
    "execute_command",
    "get_execution_output",
    "get_execution_status",
    "inspect_execution_environment",
    "list_execution_history",
  ]);
});

test("Windows executable resolution: resolves npm/npx CLI scripts safely and detects missing binaries or .cmd shims", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { resolveShellFreeInvocation } = loader.load(
    "src/lib/agent/execution/environment-detector.ts"
  );

  const fakeNode = "C:\\Program Files\\nodejs\\node.exe";
  const fakeNpmCli = "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js";
  const fakeNpxCli = "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npx-cli.js";
  const existing = new Set([fakeNode, fakeNpmCli, fakeNpxCli]);

  const npmRes = resolveShellFreeInvocation("npm", ["--version"], {
    platform: "win32",
    execPath: fakeNode,
    env: {},
    existsSync: (p) => existing.has(p),
  });
  assert.equal(npmRes.exists, true);
  assert.equal(npmRes.executable, fakeNode);
  assert.deepEqual(npmRes.args, [fakeNpmCli, "--version"]);
  assert.equal(npmRes.resolutionErrorCode, undefined);

  const npxRes = resolveShellFreeInvocation("npx", ["prisma", "validate"], {
    platform: "win32",
    execPath: fakeNode,
    env: {},
    existsSync: (p) => existing.has(p),
  });
  assert.equal(npxRes.exists, true);
  assert.equal(npxRes.executable, fakeNode);
  assert.deepEqual(npxRes.args, [fakeNpxCli, "prisma", "validate"]);

  const nodeRes = resolveShellFreeInvocation("node", ["--version"], {
    platform: "win32",
    execPath: fakeNode,
    env: {},
    existsSync: (p) => existing.has(p),
  });
  assert.equal(nodeRes.exists, true);
  assert.equal(nodeRes.executable, fakeNode);
  assert.deepEqual(nodeRes.args, ["--version"]);

  // Missing npm CLI returns structured EXECUTABLE_NOT_FOUND instead of spawning raw "npm"
  const missingNpm = resolveShellFreeInvocation("npm", ["--version"], {
    platform: "win32",
    execPath: fakeNode,
    env: {},
    existsSync: (p) => p === fakeNode,
  });
  assert.equal(missingNpm.exists, false);
  assert.equal(missingNpm.resolutionErrorCode, "EXECUTABLE_NOT_FOUND");

  // Unwrapped .cmd shim is rejected for shell: false safety
  const cmdShim = resolveShellFreeInvocation("pnpm", ["--version"], {
    platform: "win32",
    execPath: fakeNode,
    env: { PATH: "C:\\tools" },
    existsSync: (p) => p === "C:\\tools\\pnpm.cmd",
  });
  assert.equal(cmdShim.resolutionErrorCode, "UNSUPPORTED_WINDOWS_SHIM");
});

test("integer overflow & OS error normalization: prevents PostgreSQL INTEGER overflow for 4294963238 / -4058", async () => {
  const store = createInMemoryPrisma();
  const projectId = crypto.randomUUID();
  const userId = crypto.randomUUID();

  // Enforce PostgreSQL signed 32-bit INTEGER bounds on the mock DB update
  const origUpdate = store.client.commandExecution.update;
  store.client.commandExecution.update = async (args) => {
    for (const field of ["exitCode", "durationMs", "timeoutMs"]) {
      const val = args.data[field];
      if (val !== undefined && val !== null) {
        if (!Number.isInteger(val) || val < -2147483648 || val > 2147483647) {
          throw new Error(
            `Value out of range for the type: value "${val}" is out of range for type integer`
          );
        }
      }
    }
    return origUpdate(args);
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const {
    normalizeProcessExitCode,
    toSafePgInteger,
    toSafeDurationMs,
  } = loader.load("src/lib/agent/execution/process-manager.ts");
  const { createExecutionRecord, finalizeExecutionRecord } = loader.load(
    "src/lib/agent/execution/execution-history.ts"
  );

  // Windows wrapped unsigned 32-bit DWORD for libuv ENOENT (-4058)
  const wrapped = normalizeProcessExitCode(4294963238, "win32");
  assert.equal(wrapped.exitCode, null);
  assert.equal(wrapped.rawExitCode, 4294963238);
  assert.equal(wrapped.signedExitCode, -4058);
  assert.equal(wrapped.osErrorCode, "ENOENT");
  assert.equal(wrapped.wasOutOfRange, true);

  // Direct negative OS error code
  const neg = normalizeProcessExitCode(-4058, "win32");
  assert.equal(neg.exitCode, -4058);
  assert.equal(neg.osErrorCode, "ENOENT");

  // Normal exit codes
  assert.equal(normalizeProcessExitCode(0, "win32").exitCode, 0);
  assert.equal(normalizeProcessExitCode(1, "win32").exitCode, 1);

  // Boundary helpers
  assert.equal(toSafePgInteger(4294963238), null);
  assert.equal(toSafePgInteger(-2147483649), null);
  assert.equal(toSafePgInteger(2147483647), 2147483647);
  assert.equal(toSafeDurationMs(-10), 0);
  assert.equal(toSafeDurationMs(999999999999), 2147483647);

  // Persisting out-of-range exitCode through execution-history must NEVER throw
  const created = await createExecutionRecord({
    projectId,
    userId,
    source: "CREATED",
    provider: "created-isolated",
    command: "npm",
    args: ["run", "build"],
    displayCommand: "npm run build",
    workingDirectory: ".",
    riskLevel: "mutating",
    status: "running",
    requiresApproval: true,
    timeoutMs: 30_000,
  });

  const finalized = await finalizeExecutionRecord({
    executionId: created.id,
    status: "failed",
    exitCode: 4294963238, // deliberately raw overflow value
    signal: null,
    stdout: "",
    stderr: "npm error code ENOENT",
    stdoutTruncated: false,
    stderrTruncated: false,
    durationMs: 42,
    errorCode: "OS_ENOENT",
    errorMessage: "Process failed with OS error ENOENT (code -4058).",
  });
  assert.equal(finalized.exitCode, null);
  assert.equal(finalized.status, "failed");
  assert.equal(finalized.errorCode, "OS_ENOENT");
  assert.equal(finalized.stderr, "npm error code ENOENT");
});

test("process-manager: handles missing executable (ENOENT) without throwing or faking success", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const { runManagedProcess } = loader.load(
    "src/lib/agent/execution/process-manager.ts"
  );

  const result = await runManagedProcess({
    executionId: crypto.randomUUID(),
    userId: crypto.randomUUID(),
    command: "definitely-not-a-real-binary-patch-xyz",
    args: ["--version"],
    cwd: os.tmpdir(),
    workspaceRoot: os.tmpdir(),
    timeoutMs: 5_000,
  });

  assert.equal(result.status, "failed");
  assert.equal(result.exitCode, null);
  assert.equal(result.errorCode, "EXECUTABLE_NOT_FOUND");
  assert.match(result.errorMessage ?? "", /not installed/i);
});

test("approval lifecycle & real npm execution: npm --version, npm run build (missing pkg & valid pkg), and DB failure handling", async () => {
  const userId = crypto.randomUUID();
  const projectId = crypto.randomUUID();
  const store = createInMemoryPrisma();

  // Enforce PostgreSQL INTEGER range on mock updates
  const origUpdate = store.client.commandExecution.update;
  store.client.commandExecution.update = async (args) => {
    const val = args.data.exitCode;
    if (val !== undefined && val !== null) {
      if (!Number.isInteger(val) || val < -2147483648 || val > 2147483647) {
        throw new Error(`Value out of range for the type: value "${val}" is out of range for type integer`);
      }
    }
    return origUpdate(args);
  };

  store.projects.set(projectId, {
    id: projectId,
    userId,
    source: "CREATED",
    name: "Approval Test Project",
    packageManager: "npm",
    framework: "node",
    primaryLanguage: "JavaScript",
    defaultBranch: null,
    selectedBranch: null,
    fileTree: [],
    githubInstallation: null,
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: store.client },
  });
  const service = loader.load("src/lib/agent/execution/execution-service.ts");

  // 1. npm --version succeeds
  const npmVer = await service.createValidatedExecution({
    userId,
    projectId,
    command: "npm",
    args: ["--version"],
  });
  const npmVerDone = await service.executePreparedCommand({
    userId,
    projectId,
    executionId: npmVer.execution.id,
  });
  assert.equal(npmVerDone.status, "completed");
  assert.equal(npmVerDone.exitCode, 0);
  assert.match(npmVerDone.stdout.trim(), /^\d+\.\d+/);

  // 2. npm run build WITHOUT package.json -> awaiting_approval -> approve -> FAILED (NO Prisma overflow!)
  const missingPkgBuild = await service.createValidatedExecution({
    userId,
    projectId,
    command: "npm",
    args: ["run", "build"],
  });
  assert.equal(missingPkgBuild.execution.status, "awaiting_approval");
  const approvedMissing = await service.approveExecution({
    userId,
    projectId,
    executionId: missingPkgBuild.execution.id,
  });
  assert.ok(approvedMissing.approvedAt);
  const missingDone = await service.executePreparedCommand({
    userId,
    projectId,
    executionId: approvedMissing.id,
  });
  assert.equal(missingDone.status, "failed");
  assert.equal(missingDone.exitCode, process.platform === "win32" ? null : missingDone.exitCode);
  assert.match(missingDone.stderr, /ENOENT|package\.json/i);
  assert.equal(
    missingDone.errorMessage?.includes("Unable to execute command in isolated workspace"),
    false
  );

  // 3. npm run build WITH valid package.json -> awaiting_approval -> approve -> COMPLETED
  store.projectFiles.set("pkg", {
    projectId,
    path: "package.json",
    content: JSON.stringify({
      name: "approval-test-project",
      version: "1.0.0",
      scripts: { build: "node -e \"console.log('BUILD_OK')\"" },
    }),
    size: 120,
  });
  const validBuild = await service.createValidatedExecution({
    userId,
    projectId,
    command: "npm",
    args: ["run", "build"],
  });
  assert.equal(validBuild.execution.status, "awaiting_approval");
  const approvedValid = await service.approveExecution({
    userId,
    projectId,
    executionId: validBuild.execution.id,
  });
  const validDone = await service.executePreparedCommand({
    userId,
    projectId,
    executionId: approvedValid.id,
  });
  assert.equal(validDone.status, "completed");
  assert.equal(validDone.exitCode, 0);
  assert.match(validDone.stdout, /BUILD_OK/);

  // 4. Approval DB failure returns error and never misleading success
  const failApproval = await service.createValidatedExecution({
    userId,
    projectId,
    command: "npm",
    args: ["run", "build"],
  });
  const prevUpdate = store.client.commandExecution.update;
  store.client.commandExecution.update = async () => {
    throw new Error("Simulated DB failure during approval");
  };
  await assert.rejects(
    () =>
      service.approveExecution({
        userId,
        projectId,
        executionId: failApproval.execution.id,
      }),
    /Unable to persist command approval/i
  );
  store.client.commandExecution.update = prevUpdate;

  // Also verify approve HTTP route returns 500 on DB failure (not 200)
  const routeLoader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": {
      prisma: {
        ...store.client,
        commandExecution: {
          ...store.client.commandExecution,
          update: async () => {
            throw new Error("DB down");
          },
        },
      },
    },
    "@/lib/session": { getServerSession: async () => ({ user: { id: userId } }) },
  });
  const approveRoute = routeLoader.load(
    "src/app/api/projects/[projectId]/execution/[executionId]/approve/route.ts"
  );
  const res = await approveRoute.POST(
    new Request(
      `http://localhost/api/projects/${projectId}/execution/${failApproval.execution.id}/approve`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmApproval: true, stream: true }),
      }
    ),
    { params: Promise.resolve({ projectId, executionId: failApproval.execution.id }) }
  );
  assert.equal(res.status, 500);

  // History contains all records
  const hist = await service.getProjectExecutionHistory({ userId, projectId });
  assert.equal(hist.total, 4);
});
