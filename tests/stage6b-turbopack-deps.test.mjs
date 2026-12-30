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
const depManager = loader.load("src/lib/agent/execution/dependency-manager.ts");
const materializer = loader.load("src/lib/agent/execution/workspace-materializer.ts");
const processManager = loader.load("src/lib/agent/execution/process-manager.ts");

test("materialized node_modules is a real directory inside workspaceRoot (not an external junction/symlink)", async () => {
  const pkgJson = JSON.stringify({
    name: "real-dir-test",
    dependencies: { next: "16.5.3", "@scope/lib": "1.0.0" },
  });
  const cacheKey = depManager.computeDependencyCacheKey([
    { path: "package.json", content: pkgJson },
  ]);
  assert.ok(cacheKey);

  const seedWs = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-seed-realdir-"));
  let ws;
  try {
    await fsp.mkdir(path.join(seedWs, "node_modules", "next"), { recursive: true });
    await fsp.writeFile(
      path.join(seedWs, "node_modules", "next", "package.json"),
      JSON.stringify({ name: "next", version: "16.5.3" })
    );
    await fsp.mkdir(path.join(seedWs, "node_modules", "@scope", "lib"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(seedWs, "node_modules", "@scope", "lib", "index.js"),
      "module.exports = 'ok';"
    );

    const saved = await depManager.saveWorkspaceNodeModulesToCache(
      seedWs,
      cacheKey,
      { verifiedCount: 2 }
    );
    assert.equal(saved, true);

    ws = await materializer.materializeIsolatedWorkspace(
      [{ path: "package.json", content: pkgJson }],
      { linkCachedDependencies: true }
    );
    assert.equal(ws.hasNodeModules, true);

    const nmPath = path.join(ws.rootDir, "node_modules");
    const nmStat = await fsp.lstat(nmPath);
    assert.equal(nmStat.isSymbolicLink(), false, "node_modules must NOT be a symlink/junction");
    assert.equal(nmStat.isDirectory(), true, "node_modules must be a real directory");

    const realRoot = await fsp.realpath(ws.rootDir);
    const realNextPkg = await fsp.realpath(path.join(nmPath, "next", "package.json"));
    assert.ok(
      realNextPkg.startsWith(realRoot + path.sep),
      `next/package.json (${realNextPkg}) must resolve strictly inside ${realRoot}`
    );

    await ws.cleanup();
    // Shared cache must stay completely intact after workspace cleanup
    assert.equal(await depManager.isDependencyCacheReady(cacheKey), true);
    const { cacheDir } = await depManager.getDependencyCachePaths(cacheKey);
    const cachedPkg = await fsp.readFile(
      path.join(cacheDir, "node_modules", "next", "package.json"),
      "utf8"
    );
    assert.match(cachedPkg, /16\.5\.3/);
    await fsp.rm(cacheDir, { recursive: true, force: true });
  } finally {
    if (ws) await ws.cleanup().catch(() => undefined);
    await fsp.rm(seedWs, { recursive: true, force: true });
  }
});

test("concurrent isolated workspaces materialize from the same cache independently and clean up safely", async () => {
  const pkgJson = JSON.stringify({
    name: "concurrent-ws-test",
    dependencies: { "sample-pkg": "1.0.0" },
  });
  const cacheKey = depManager.computeDependencyCacheKey([
    { path: "package.json", content: pkgJson },
  ]);
  const seedWs = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-seed-conc-"));
  let ws1;
  let ws2;
  try {
    await fsp.mkdir(path.join(seedWs, "node_modules", "sample-pkg"), {
      recursive: true,
    });
    await fsp.writeFile(
      path.join(seedWs, "node_modules", "sample-pkg", "index.js"),
      "module.exports = 42;"
    );
    assert.equal(
      await depManager.saveWorkspaceNodeModulesToCache(seedWs, cacheKey),
      true
    );

    [ws1, ws2] = await Promise.all([
      materializer.materializeIsolatedWorkspace(
        [{ path: "package.json", content: pkgJson }],
        { linkCachedDependencies: true }
      ),
      materializer.materializeIsolatedWorkspace(
        [{ path: "package.json", content: pkgJson }],
        { linkCachedDependencies: true }
      ),
    ]);

    assert.equal(ws1.hasNodeModules, true);
    assert.equal(ws2.hasNodeModules, true);

    // Clean up ws1 while ws2 is still active; ws2 and cache must remain valid
    await ws1.cleanup();
    const ws2Content = await fsp.readFile(
      path.join(ws2.rootDir, "node_modules", "sample-pkg", "index.js"),
      "utf8"
    );
    assert.equal(ws2Content, "module.exports = 42;");

    await ws2.cleanup();
    assert.equal(await depManager.isDependencyCacheReady(cacheKey), true);

    const { cacheDir } = await depManager.getDependencyCachePaths(cacheKey);
    await fsp.rm(cacheDir, { recursive: true, force: true });
  } finally {
    if (ws1) await ws1.cleanup().catch(() => undefined);
    if (ws2) await ws2.cleanup().catch(() => undefined);
    await fsp.rm(seedWs, { recursive: true, force: true });
  }
});

test("process-manager waits for close before resolving on failure and handles repeated cancel safely", async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-uv-safe-"));
  try {
    const failScript = path.join(tmpDir, "fail.js");
    await fsp.writeFile(
      failScript,
      "process.stderr.write('boom\\n'); setTimeout(() => process.exit(2), 100);"
    );

    const failResult = await processManager.runManagedProcess({
      executionId: "uv-fail-1",
      userId: "u1",
      command: "node",
      args: [failScript],
      cwd: tmpDir,
      workspaceRoot: tmpDir,
      timeoutMs: 5_000,
    });
    assert.equal(failResult.status, "failed");
    assert.equal(failResult.exitCode, 2);
    assert.match(failResult.stderr, /boom/);

    // Calling cancel on an already finished execution must be a safe no-op returning false
    assert.equal(processManager.cancelActiveExecution("uv-fail-1", "u1"), false);
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test("real Next.js 16 Turbopack build succeeds using real cached dependencies when cache exists", async (t) => {
  const realCacheKey = "b24cf1bd32a4a3c6a0a0ad0b";
  const cacheReady = await depManager.isDependencyCacheReady(realCacheKey);
  if (!cacheReady) {
    t.skip("No real Next.js dependency cache entry present on this machine.");
    return;
  }

  const ws = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-real-next-build-"));
  try {
    await fsp.writeFile(
      path.join(ws, "package.json"),
      JSON.stringify(
        {
          name: "patch-nextjs-verification",
          version: "0.1.0",
          private: true,
          scripts: { build: "next build" },
          dependencies: {
            next: "16.5.3",
            react: "19.3.1",
            "react-dom": "19.3.1",
          },
        },
        null,
        2
      )
    );
    await fsp.writeFile(path.join(ws, "next.config.mjs"), "export default {};\n");
    await fsp.mkdir(path.join(ws, "src", "app"), { recursive: true });
    await fsp.writeFile(
      path.join(ws, "src", "app", "layout.tsx"),
      "export default function RootLayout({ children }: { children: React.ReactNode }) { return <html lang=\"en\"><body>{children}</body></html>; }\n"
    );
    await fsp.writeFile(
      path.join(ws, "src", "app", "page.tsx"),
      "export default function Home() { return <main>PATCH Verification</main>; }\n"
    );

    const materialized = await depManager.linkCachedNodeModules(ws, realCacheKey);
    assert.equal(materialized, true);

    const nmStat = await fsp.lstat(path.join(ws, "node_modules"));
    assert.equal(nmStat.isSymbolicLink(), false);
    assert.equal(nmStat.isDirectory(), true);

    const result = await processManager.runManagedProcess({
      executionId: "real-next-build-test",
      userId: "u1",
      command: "npm",
      args: ["run", "build"],
      cwd: ws,
      workspaceRoot: ws,
      timeoutMs: 120_000,
    });

    assert.equal(
      result.status,
      "completed",
      `Expected completed build, got ${result.status}. stderr: ${result.stderr}\nstdout: ${result.stdout}`
    );
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /Compiled successfully/i);
    assert.ok(await depManager.isDependencyCacheReady(realCacheKey));
  } finally {
    await depManager.unlinkWorkspaceNodeModules(ws);
    await fsp.rm(ws, { recursive: true, force: true });
  }
});
