import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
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
const templates = loader.load("src/lib/project-templates.ts");
const depManager = loader.load("src/lib/agent/execution/dependency-manager.ts");
const policy = loader.load("src/lib/agent/execution/command-policy.ts");

function materializeTemplateFiles(templateId, projectName) {
  const def = templates.getProjectTemplate(templateId);
  assert.ok(def, `Template "${templateId}" must exist`);
  const files = [];
  for (const node of def.fileTree) {
    if (node.type !== "file") continue;
    const content = templates.getTemplateFileContent(
      templateId,
      node.path,
      projectName
    );
    assert.equal(
      typeof content,
      "string",
      `Template "${templateId}" file "${node.path}" must have generated content`
    );
    files.push({ path: node.path, content });
  }
  return { def, files };
}

test("all four templates declare valid test runners, scripts, and config files", () => {
  const next = materializeTemplateFiles("nextjs", "Next Test App");
  assert.equal(next.def.testRunner, "Vitest");
  const nextPkg = JSON.parse(
    next.files.find((f) => f.path === "package.json").content
  );
  assert.equal(nextPkg.scripts.test, "vitest run");
  assert.equal(nextPkg.scripts["test:watch"], "vitest");
  assert.ok(nextPkg.devDependencies.vitest);
  assert.ok(next.files.some((f) => f.path === "vitest.config.ts"));
  assert.ok(next.files.some((f) => f.path === "src/app/page.test.ts"));
  const nextTs = JSON.parse(
    next.files.find((f) => f.path === "tsconfig.json").content
  );
  assert.ok(nextTs.exclude.includes("vitest.config.ts"));
  assert.ok(nextTs.exclude.includes("**/*.test.ts"));

  const vite = materializeTemplateFiles("react-vite", "Vite Test App");
  assert.equal(vite.def.testRunner, "Vitest + React Testing Library");
  const vitePkg = JSON.parse(
    vite.files.find((f) => f.path === "package.json").content
  );
  assert.equal(vitePkg.scripts.test, "vitest run");
  assert.equal(vitePkg.scripts["test:watch"], "vitest");
  assert.ok(vitePkg.devDependencies.vitest);
  assert.ok(vitePkg.devDependencies["@testing-library/react"]);
  assert.ok(vitePkg.devDependencies["@testing-library/jest-dom"]);
  assert.ok(vitePkg.devDependencies.jsdom);
  assert.ok(vite.files.some((f) => f.path === "vitest.config.ts"));
  assert.ok(vite.files.some((f) => f.path === "src/test/setup.ts"));
  assert.ok(vite.files.some((f) => f.path === "src/App.test.tsx"));

  const node = materializeTemplateFiles("nodejs", "Node Test App");
  assert.equal(node.def.testRunner, "node --test");
  const nodePkg = JSON.parse(
    node.files.find((f) => f.path === "package.json").content
  );
  assert.equal(nodePkg.scripts.test, "node --test");
  assert.ok(node.files.some((f) => f.path === "tests/index.test.mjs"));

  const py = materializeTemplateFiles("python", "Python Test App");
  assert.equal(py.def.testRunner, "pytest");
  const pyproject = py.files.find((f) => f.path === "pyproject.toml").content;
  assert.match(pyproject, /\[tool\.pytest\.ini_options\]/);
  assert.match(pyproject, /pythonpath\s*=\s*\["src"\]/);
  assert.match(pyproject, /pytest>=/);
  assert.ok(py.files.some((f) => f.path === "tests/test_main.py"));
});

test("Node.js generated sample test actually executes and passes via node --test", async () => {
  const { files } = materializeTemplateFiles("nodejs", "PATCH Node Check");
  const ws = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-node-tpl-"));
  try {
    for (const file of files) {
      const target = path.join(ws, file.path);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, file.content, "utf8");
    }
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_TEST_CONTEXT;
    const res = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=spec"],
      {
        cwd: ws,
        env: cleanEnv,
        encoding: "utf8",
      }
    );
    const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
    assert.equal(
      res.status,
      0,
      `node --test failed.\nstdout: ${res.stdout}\nstderr: ${res.stderr}`
    );
    assert.match(combined, /pass 1/i);
  } finally {
    await fsp.rm(ws, { recursive: true, force: true });
  }
});

test("Python generated test file imports src/app/main.py and passes (pytest when available)", async () => {
  const { files } = materializeTemplateFiles("python", "PATCH Py Check");
  const ws = await fsp.mkdtemp(path.join(os.tmpdir(), "patch-py-tpl-"));
  try {
    for (const file of files) {
      const target = path.join(ws, file.path);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, file.content, "utf8");
    }

    const pytestProbe = spawnSync("python", ["-m", "pytest", "--version"], {
      cwd: ws,
      encoding: "utf8",
    });
    if (pytestProbe.status === 0) {
      const res = spawnSync("python", ["-m", "pytest"], {
        cwd: ws,
        encoding: "utf8",
      });
      assert.equal(res.status, 0, `pytest failed: ${res.stdout}\n${res.stderr}`);
    } else {
      // Verify the generated test module's import and assertion directly via Python
      const check = spawnSync(
        "python",
        [
          "-c",
          [
            "import io, sys, contextlib",
            "sys.path.insert(0, 'src')",
            "sys.path.insert(0, 'tests')",
            "import test_main",
            "class Capsys:",
            "  def __init__(self): self.buf = io.StringIO()",
            "  def readouterr(self):",
            "    class Out: pass",
            "    o = Out(); o.out = self.buf.getvalue(); return o",
            "c = Capsys()",
            "with contextlib.redirect_stdout(c.buf): test_main.test_main_runs(c)",
            "print('PYTHON_TEST_OK')",
          ].join("\n"),
        ],
        { cwd: ws, encoding: "utf8" }
      );
      assert.equal(
        check.status,
        0,
        `Python sample test verification failed.\nstdout: ${check.stdout}\nstderr: ${check.stderr}`
      );
      assert.match(check.stdout, /PYTHON_TEST_OK/);
    }
  } finally {
    await fsp.rm(ws, { recursive: true, force: true });
  }
});

test("dependency cache key invalidates when test dependencies are added or updated", () => {
  const withoutVitest = JSON.stringify({
    name: "app",
    dependencies: { next: "^16.1.0", react: "^19.0.0" },
    devDependencies: { typescript: "^5" },
  });
  const withVitest = JSON.stringify({
    name: "app",
    dependencies: { next: "^16.1.0", react: "^19.0.0" },
    devDependencies: { typescript: "^5", vitest: "^3.2.4" },
  });
  const keyA = depManager.computeDependencyCacheKey([
    { path: "package.json", content: withoutVitest },
  ]);
  const keyB = depManager.computeDependencyCacheKey([
    { path: "package.json", content: withVitest },
  ]);
  assert.ok(keyA && keyB);
  assert.notEqual(keyA, keyB);
});

test("readiness accurately reports dependencies_not_installed for templates with test deps", async () => {
  const { files } = materializeTemplateFiles("nextjs", "Next Readiness Check");
  // Add a unique synthetic dependency name on the test copy so the assertion is
  // deterministic and never depends on whether the host already cached the base template.
  const isolatedFiles = files.map((file) => {
    if (file.path !== "package.json") return file;
    const pkg = JSON.parse(file.content);
    pkg.dependencies = {
      ...pkg.dependencies,
      "__patch_uncached_test_dep__": "0.0.1-test",
    };
    return { ...file, content: JSON.stringify(pkg, null, 2) };
  });
  const readiness = await depManager.evaluateProjectReadiness({
    files: isolatedFiles,
    treeFileCount: isolatedFiles.length,
    packageManagerHint: "npm",
    frameworkHint: "Next.js",
  });
  assert.equal(readiness.status, "dependencies_not_installed");
  assert.equal(readiness.dependenciesInstalled, false);
  assert.equal(readiness.dependenciesDeclared, 13);
});

test("command policy allows npm test (with approval) and python -m pytest (read-only)", () => {
  const npmTest = policy.evaluateCommandPolicy({
    command: "npm",
    args: ["test"],
  });
  assert.equal(npmTest.allowed, true);
  assert.equal(npmTest.riskLevel, "mutating");
  assert.equal(npmTest.requiresApproval, true);

  const pytest = policy.evaluateCommandPolicy({
    command: "python",
    args: ["-m", "pytest"],
  });
  assert.equal(pytest.allowed, true);
  assert.equal(pytest.riskLevel, "read_only");
  assert.equal(pytest.requiresApproval, false);
});
