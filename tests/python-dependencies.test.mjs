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
const policy = loader.load("src/lib/agent/execution/command-policy.ts");
const envDetector = loader.load("src/lib/agent/execution/environment-detector.ts");
const materializer = loader.load("src/lib/agent/execution/workspace-materializer.ts");
const progress = loader.load("src/lib/agent/execution/execution-progress.ts");
const execTypes = loader.load("src/lib/agent/execution/execution-types.ts");
const templates = loader.load("src/lib/project-templates.ts");

const SAMPLE_PYPROJECT = `[project]
name = "sample-py"
version = "0.1.0"
description = "Sample Python project"
requires-python = ">=3.11"
dependencies = [
  "pydantic>=2.0", # runtime dep
]

[project.optional-dependencies]
dev = [
  "pytest>=8.0",
]
lint = ["ruff>=0.5"]

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["src"]
addopts = "-q"
`;

const SAMPLE_REQUIREMENTS = `# Core dependencies
requests>=2.31.0  # HTTP client
Flask==3.0.3

# Constraints
-c constraints.txt

# Multiline requirement
urllib3>=2.0,\\
  <3.0
`;

// 1. Python project detection from pyproject.toml
test("detects Python project and parses dependencies from pyproject.toml without executing Python", () => {
  const manifest = depManager.inspectPythonManifest([
    { path: "pyproject.toml", content: SAMPLE_PYPROJECT },
    { path: "src/app/main.py", content: "print('hi')" },
  ]);

  assert.equal(manifest.exists, true);
  assert.equal(manifest.valid, true);
  assert.equal(manifest.manifestType, "pyproject.toml");
  assert.equal(manifest.name, "sample-py");
  assert.equal(manifest.requiresPython, ">=3.11");
  assert.deepEqual(manifest.dependencies, ["pydantic>=2.0"]);
  assert.deepEqual(manifest.devDependencies, ["pytest>=8.0"]);
  assert.deepEqual(manifest.optionalDependencies.lint, ["ruff>=0.5"]);
  assert.deepEqual(manifest.selectedExtras, ["dev"]);
  assert.equal(manifest.declaredDependencyCount, 2);
  assert.deepEqual(manifest.recommendedInstallArgs, [
    "-m",
    "pip",
    "install",
    "-e",
    ".[dev]",
  ]);
});

// 2. Python project detection from requirements.txt
test("detects Python project and parses requirements.txt comments, blanks, constraints, and continuations", () => {
  const parsed = depManager.parseRequirementsTxt(SAMPLE_REQUIREMENTS);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.dependencies, [
    "requests>=2.31.0",
    "Flask==3.0.3",
    "urllib3>=2.0, <3.0",
  ]);
  assert.deepEqual(parsed.constraints, ["-c constraints.txt"]);

  const manifest = depManager.inspectPythonManifest([
    { path: "requirements.txt", content: SAMPLE_REQUIREMENTS },
  ]);
  assert.equal(manifest.exists, true);
  assert.equal(manifest.manifestType, "requirements.txt");
  assert.equal(manifest.declaredDependencyCount, 3);
  assert.deepEqual(manifest.recommendedInstallArgs, [
    "-m",
    "pip",
    "install",
    "-r",
    "requirements.txt",
  ]);
});

// 3. Development dependency detection + mixed runtime detection
test("detects dev optional dependencies and distinguishes python-only, node-only, and mixed projects", () => {
  const pyOnly = depManager.detectProjectRuntimes([
    { path: "pyproject.toml", content: SAMPLE_PYPROJECT },
  ]);
  assert.deepEqual(pyOnly, { hasNode: false, hasPython: true, mode: "python" });

  const nodeOnly = depManager.detectProjectRuntimes([
    { path: "package.json", content: JSON.stringify({ name: "web" }) },
  ]);
  assert.deepEqual(nodeOnly, { hasNode: true, hasPython: false, mode: "node" });

  const mixed = depManager.detectProjectRuntimes([
    { path: "package.json", content: JSON.stringify({ name: "web" }) },
    { path: "pyproject.toml", content: SAMPLE_PYPROJECT },
  ]);
  assert.deepEqual(mixed, { hasNode: true, hasPython: true, mode: "mixed" });
});

// 4. Missing manifest & invalid pyproject handling
test("handles missing Python manifest and invalid TOML syntax safely", () => {
  const missing = depManager.inspectPythonManifest([
    { path: "README.md", content: "# Hello" },
  ]);
  assert.equal(missing.exists, false);
  assert.equal(missing.valid, false);

  const invalid = depManager.inspectPythonManifest([
    { path: "pyproject.toml", content: "[project\nname = 'broken'" },
  ]);
  assert.equal(invalid.exists, true);
  assert.equal(invalid.valid, false);
  assert.ok(invalid.error);
});

// 5, 6, 7. Cache key generation, invalidation on dep change, version/platform isolation
test("computes deterministic Python cache key and invalidates on dep, extra, version, or platform changes", () => {
  const baseKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.13.5", platform: "win32", arch: "x64" }
  );
  const sameKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.13.9", platform: "win32", arch: "x64" }
  );
  assert.ok(baseKey && /^[a-f0-9]{24}$/.test(baseKey));
  assert.equal(baseKey, sameKey, "Patch version bump within 3.13 should reuse cache");

  const modifiedPyproject = SAMPLE_PYPROJECT.replace("pytest>=8.0", "pytest>=8.3");
  const changedDepsKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: modifiedPyproject }],
    { pythonVersion: "Python 3.13.5", platform: "win32", arch: "x64" }
  );
  assert.notEqual(baseKey, changedDepsKey);

  const py312Key = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.12.4", platform: "win32", arch: "x64" }
  );
  assert.notEqual(baseKey, py312Key);

  const linuxKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.13.5", platform: "linux", arch: "x64" }
  );
  assert.notEqual(baseKey, linuxKey);

  const arm64Key = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.13.5", platform: "win32", arch: "arm64" }
  );
  assert.notEqual(baseKey, arm64Key);

  const noExtrasKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: SAMPLE_PYPROJECT }],
    { pythonVersion: "Python 3.13.5", platform: "win32", arch: "x64", extras: [] }
  );
  assert.notEqual(baseKey, noExtrasKey);
});

// 8, 9, 10, 11. Venv promotion, reuse, and corrupted cache recovery
test("promotes isolated Python venv into cache, reuses it, and rejects corrupted entries", async () => {
  const uniquePyproject = SAMPLE_PYPROJECT.replace(
    "sample-py",
    `sample-py-${Date.now()}`
  );
  const cacheKey = depManager.computePythonDependencyCacheKey(
    [{ path: "pyproject.toml", content: uniquePyproject }],
    { pythonVersion: "Python 3.13.5" }
  );
  assert.ok(cacheKey);

  const stagingParent = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-py-stage-"));
  const stagingVenv = path.join(stagingParent, "venv");
  try {
    const pyExe = depManager.getVenvPythonExecutable(stagingVenv);
    await fsp.mkdir(path.dirname(pyExe), { recursive: true });
    await fsp.writeFile(path.join(stagingVenv, "pyvenv.cfg"), "home = C:\\Python313\n");
    await fsp.writeFile(pyExe, "mock-python-binary");

    // Promote
    const promoted = await depManager.promotePythonVenvToCache(stagingVenv, cacheKey, {
      pythonVersion: "Python 3.13.5",
      extras: ["dev"],
      verifiedCount: 2,
      manifestType: "pyproject.toml",
    });
    assert.equal(promoted, true);

    // Cache reuse check
    const ready = await depManager.isPythonDependencyCacheReady(cacheKey, {
      pythonVersion: "Python 3.13.5",
    });
    assert.equal(ready, true);

    // Wrong Python version rejected
    const wrongVersion = await depManager.isPythonDependencyCacheReady(cacheKey, {
      pythonVersion: "Python 3.12.0",
    });
    assert.equal(wrongVersion, false);

    // Workspace materializer exposes cached venv dir
    const ws = await materializer.materializeIsolatedWorkspace(
      [{ path: "pyproject.toml", content: uniquePyproject }],
      { pythonVersion: "Python 3.13.5" }
    );
    try {
      assert.equal(ws.hasPythonManifest, true);
      assert.equal(ws.pythonHasVenv, true);
      assert.ok(ws.pythonVenvDir);
      assert.ok(ws.pythonExecutablePath);
    } finally {
      await ws.cleanup();
    }

    // Corrupt cache by deleting pyvenv.cfg
    const paths = await depManager.getPythonDependencyCachePaths(cacheKey);
    await fsp.rm(path.join(paths.venvDir, "pyvenv.cfg"));
    const afterCorrupt = await depManager.isPythonDependencyCacheReady(cacheKey, {
      pythonVersion: "Python 3.13.5",
    });
    assert.equal(afterCorrupt, false);

    // Invalidate and confirm absent
    await depManager.invalidatePythonDependencyCache(cacheKey);
    const afterInvalidate = await depManager.isPythonDependencyCacheReady(cacheKey, {
      pythonVersion: "Python 3.13.5",
    });
    assert.equal(afterInvalidate, false);
  } finally {
    await fsp.rm(stagingParent, { recursive: true, force: true });
    await depManager.invalidatePythonDependencyCache(cacheKey).catch(() => undefined);
  }
});

// 12 & 13. Windows & POSIX Python executable resolution
test("resolves Windows and POSIX venv Python executables with shell: false", () => {
  const winVenv = "C:\\Temp\\patch-dep-cache\\abc\\venv";
  assert.equal(
    depManager.getVenvPythonExecutable(winVenv, "win32"),
    "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts\\python.exe"
  );
  assert.equal(
    depManager.getVenvScriptsDir(winVenv, "win32"),
    "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts"
  );

  const winPy = envDetector.resolveShellFreeInvocation("python", ["-m", "pytest"], {
    platform: "win32",
    pythonVenvDir: winVenv,
    existsSync: (p) =>
      p === "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts\\python.exe",
  });
  assert.equal(winPy.exists, true);
  assert.equal(
    winPy.executable,
    "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts\\python.exe"
  );
  assert.deepEqual(winPy.args, ["-m", "pytest"]);

  const winPytest = envDetector.resolveShellFreeInvocation("pytest", ["-q"], {
    platform: "win32",
    pythonVenvDir: winVenv,
    existsSync: (p) =>
      p === "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts\\python.exe",
  });
  assert.equal(winPytest.exists, true);
  assert.equal(
    winPytest.executable,
    "C:\\Temp\\patch-dep-cache\\abc\\venv\\Scripts\\python.exe"
  );
  assert.deepEqual(winPytest.args, ["-m", "pytest", "-q"]);

  const unixVenv = "/tmp/patch-dep-cache/abc/venv";
  assert.equal(
    depManager.getVenvPythonExecutable(unixVenv, "linux"),
    "/tmp/patch-dep-cache/abc/venv/bin/python"
  );
  const unixPy = envDetector.resolveShellFreeInvocation("python3", ["-m", "pytest"], {
    platform: "linux",
    pythonVenvDir: unixVenv,
    existsSync: (p) => p === "/tmp/patch-dep-cache/abc/venv/bin/python",
  });
  assert.equal(unixPy.exists, true);
  assert.equal(unixPy.executable, "/tmp/patch-dep-cache/abc/venv/bin/python");
});

// 14. Sanitized env isolates Python and scrubs secrets
test("buildSanitizedEnvironment sets VIRTUAL_ENV, PYTHONNOUSERSITE, PYTHONDONTWRITEBYTECODE and scrubs secrets", () => {
  const prevSecret = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "postgres://user:supersecret@host/db";
  try {
    const env = policy.buildSanitizedEnvironment("C:\\tmp\\ws", {
      pythonVenvDir: "C:\\tmp\\venv",
      platform: "win32",
    });
    assert.equal(env.VIRTUAL_ENV, "C:\\tmp\\venv");
    assert.equal(env.PYTHONNOUSERSITE, "1");
    assert.equal(env.PYTHONDONTWRITEBYTECODE, "1");
    assert.equal(env.PIP_DISABLE_PIP_VERSION_CHECK, "1");
    assert.ok((env.PATH ?? "").startsWith("C:\\tmp\\venv\\Scripts"));
    assert.equal(env.DATABASE_URL, undefined);
  } finally {
    if (prevSecret === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevSecret;
  }
});

// 15. Approval enforcement for pip install & blocking arbitrary packages
test("enforces approval for approved pip installs and blocks arbitrary Python packages", () => {
  const editableDev = policy.evaluateCommandPolicy({
    command: "python",
    args: ["-m", "pip", "install", "-e", ".[dev]"],
  });
  assert.equal(editableDev.allowed, true);
  assert.equal(editableDev.riskLevel, "mutating");
  assert.equal(editableDev.requiresApproval, true);

  const reqInstall = policy.evaluateCommandPolicy({
    command: "python",
    args: ["-m", "pip", "install", "-r", "requirements.txt"],
  });
  assert.equal(reqInstall.allowed, true);
  assert.equal(reqInstall.riskLevel, "mutating");
  assert.equal(reqInstall.requiresApproval, true);

  const arbitraryPkg = policy.evaluateCommandPolicy({
    command: "python",
    args: ["-m", "pip", "install", "requests"],
  });
  assert.equal(arbitraryPkg.allowed, false);
  assert.equal(arbitraryPkg.code, "COMMAND_BLOCKED");

  const customIndex = policy.evaluateCommandPolicy({
    command: "python",
    args: ["-m", "pip", "install", "-r", "requirements.txt", "--index-url", "https://evil.example"],
  });
  assert.equal(customIndex.allowed, false);

  assert.equal(
    execTypes.isPythonDependencyInstallCommand("python", [
      "-m",
      "pip",
      "install",
      "-e",
      ".[dev]",
    ]),
    true
  );
  assert.equal(
    execTypes.isDependencyInstallCommand("python", [
      "-m",
      "pip",
      "install",
      "-e",
      ".[dev]",
    ]),
    true
  );
});

// 16. Readiness & pip progress parser + regression coverage for npm
test("readiness reports dependencies_not_installed for Python template without requiring package.json", async () => {
  const pyTpl = templates.getProjectTemplate("python");
  assert.ok(pyTpl);
  const files = pyTpl.fileTree
    .filter((n) => n.type === "file")
    .map((n) => ({
      path: n.path,
      content: templates.getTemplateFileContent("python", n.path, "My Py App"),
    }));

  const readiness = await depManager.evaluateProjectReadiness({
    files,
    treeFileCount: files.length,
    packageManagerHint: "pip",
    frameworkHint: "Python",
    pythonVersion: "Python 3.13.5",
  });

  assert.equal(readiness.runtime, "python");
  assert.equal(readiness.status, "dependencies_not_installed");
  assert.equal(readiness.hasPackageJson, false);
  assert.equal(readiness.hasPythonManifest, true);
  assert.equal(readiness.pythonVersion, "Python 3.13.5");
  assert.equal(readiness.pythonDependenciesDeclared, 1);
  assert.equal(readiness.pythonDependenciesInstalled, false);
  assert.equal(readiness.packageManager, "pip");
  assert.equal(readiness.pythonInstallCommand, "python -m pip install -e .[dev]");

  // Progress parser
  const stages = [];
  const parser = progress.createPipOutputProgressParser((s) => stages.push(s.stage));
  parser.push("Collecting pytest>=8.0\n");
  parser.push("Downloading pytest-8.3.0-py3-none-any.whl\n");
  parser.push("Installing collected packages: pytest\n");
  parser.push("Successfully installed pytest-8.3.0\n");
  parser.flush();
  assert.deepEqual(stages, ["resolving", "downloading", "installing", "verifying"]);

  // Regression: npm install still recognized as mutating + requires approval
  const npmInstall = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["install"],
  });
  assert.equal(npmInstall.allowed, true);
  assert.equal(npmInstall.riskLevel, "mutating");
  assert.equal(npmInstall.requiresApproval, true);
  assert.equal(execTypes.isNodeDependencyInstallCommand("npm", ["install"]), true);
});
