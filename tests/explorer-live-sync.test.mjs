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

test("1. Creating a file triggers Explorer sync and places it under parent folder", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [
    { path: "package.json", name: "package.json", type: "file", size: 120 },
  ];

  const res = applyAgentFileMutationToTree(
    initial,
    {
      toolName: "create_file",
      success: true,
      path: "src/example.ts",
      size: 48,
    },
    { projectSource: "CREATED" }
  );

  assert.equal(res.applied, true);
  assert.deepEqual(
    res.fileTree.map((n) => `${n.type}:${n.path}`),
    ["dir:src", "file:package.json", "file:src/example.ts"]
  );
  assert.deepEqual(res.expandedDirsToAdd, ["src"]);
  assert.deepEqual(res.modifiedPaths, ["src/example.ts"]);
});

test("2. Editing a file keeps it visible, updates size, and preserves expanded dirs", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree, pruneExpandedDirs } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [
    { path: "src", name: "src", type: "dir" },
    { path: "src/app.ts", name: "app.ts", type: "file", size: 20 },
    { path: "src/other.ts", name: "other.ts", type: "file", size: 10 },
  ];
  const expandedBefore = new Set(["src"]);

  const res = applyAgentFileMutationToTree(
    initial,
    {
      toolName: "edit_file",
      success: true,
      path: "src/app.ts",
      size: 128,
    },
    { projectSource: "CREATED" }
  );

  assert.equal(res.applied, true);
  const edited = res.fileTree.find((n) => n.path === "src/app.ts");
  assert.ok(edited);
  assert.equal(edited.size, 128);
  assert.deepEqual(res.modifiedPaths, ["src/app.ts"]);
  const expandedAfter = pruneExpandedDirs(expandedBefore, res.fileTree);
  assert.deepEqual(Array.from(expandedAfter), ["src"]);
});

test("3. Renaming updates the entry, removes old entry, and relocates nested children", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [
    { path: "src", name: "src", type: "dir" },
    { path: "src/old.ts", name: "old.ts", type: "file", size: 30 },
    { path: "src/utils", name: "utils", type: "dir" },
    { path: "src/utils/a.ts", name: "a.ts", type: "file", size: 10 },
  ];

  // File rename
  const fileRename = applyAgentFileMutationToTree(
    initial,
    {
      toolName: "rename_file",
      success: true,
      oldPath: "src/old.ts",
      newPath: "src/lib/new.ts",
    },
    { projectSource: "CREATED" }
  );
  assert.equal(fileRename.applied, true);
  const paths = fileRename.fileTree.map((n) => n.path);
  assert.ok(!paths.includes("src/old.ts"));
  assert.ok(paths.includes("src/lib"));
  assert.ok(paths.includes("src/lib/new.ts"));
  assert.deepEqual(fileRename.renamed, { from: "src/old.ts", to: "src/lib/new.ts" });

  // Directory rename
  const dirRename = applyAgentFileMutationToTree(
    initial,
    {
      toolName: "rename_file",
      success: true,
      oldPath: "src/utils",
      newPath: "src/helpers",
      entryType: "dir",
    },
    { projectSource: "CREATED" }
  );
  const dirPaths = dirRename.fileTree.map((n) => n.path);
  assert.ok(!dirPaths.includes("src/utils"));
  assert.ok(!dirPaths.includes("src/utils/a.ts"));
  assert.ok(dirPaths.includes("src/helpers"));
  assert.ok(dirPaths.includes("src/helpers/a.ts"));
});

test("4. Deleting removes file or directory and all descendants without stale entries", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [
    { path: "src", name: "src", type: "dir" },
    { path: "src/feature", name: "feature", type: "dir" },
    { path: "src/feature/index.ts", name: "index.ts", type: "file", size: 15 },
    { path: "src/keep.ts", name: "keep.ts", type: "file", size: 12 },
  ];

  const delFile = applyAgentFileMutationToTree(
    initial,
    { toolName: "delete_file", success: true, path: "src/feature/index.ts" },
    { projectSource: "CREATED" }
  );
  assert.equal(delFile.applied, true);
  assert.ok(!delFile.fileTree.some((n) => n.path === "src/feature/index.ts"));
  assert.ok(delFile.fileTree.some((n) => n.path === "src/keep.ts"));

  const delDir = applyAgentFileMutationToTree(
    initial,
    { toolName: "delete_file", success: true, path: "src/feature", entryType: "dir" },
    { projectSource: "CREATED" }
  );
  assert.equal(delDir.applied, true);
  assert.ok(!delDir.fileTree.some((n) => n.path.startsWith("src/feature")));
  assert.ok(delDir.fileTree.some((n) => n.path === "src/keep.ts"));
});

test("5. Nested directories are created automatically in proper hierarchy", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const res = applyAgentFileMutationToTree(
    [],
    {
      toolName: "create_file",
      success: true,
      path: "src/features/auth/jwt/verify.ts",
      size: 200,
    },
    { projectSource: "CREATED" }
  );

  assert.equal(res.applied, true);
  assert.deepEqual(
    res.fileTree.map((n) => `${n.type}:${n.path}`),
    [
      "dir:src",
      "dir:src/features",
      "dir:src/features/auth",
      "dir:src/features/auth/jwt",
      "file:src/features/auth/jwt/verify.ts",
    ]
  );
  assert.deepEqual(res.expandedDirsToAdd, [
    "src",
    "src/features",
    "src/features/auth",
    "src/features/auth/jwt",
  ]);
});

test("6. Failed file operations do not create false Explorer entries", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [{ path: "src/a.ts", name: "a.ts", type: "file", size: 10 }];

  const failedCreate = applyAgentFileMutationToTree(
    initial,
    { toolName: "create_file", success: false, path: "src/ghost.ts" },
    { projectSource: "CREATED" }
  );
  assert.equal(failedCreate.applied, false);
  assert.deepEqual(failedCreate.fileTree, initial);

  const blockedSecret = applyAgentFileMutationToTree(
    initial,
    { toolName: "create_file", success: true, path: ".env" },
    { projectSource: "CREATED" }
  );
  assert.equal(blockedSecret.applied, false);
  assert.deepEqual(blockedSecret.fileTree, initial);
});

test("7. Duplicate events do not produce duplicate Explorer entries", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  let tree = [];
  for (let i = 0; i < 3; i++) {
    const res = applyAgentFileMutationToTree(
      tree,
      { toolName: "create_file", success: true, path: "src/dup.ts", size: 50 + i },
      { projectSource: "CREATED" }
    );
    tree = res.fileTree;
  }

  const paths = tree.map((n) => n.path);
  assert.equal(paths.length, new Set(paths).size);
  assert.deepEqual(paths, ["src", "src/dup.ts"]);
  assert.equal(tree.find((n) => n.path === "src/dup.ts").size, 52);
});

test("8. Selected-file state and expanded folders remain valid across mutations", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree, pruneExpandedDirs } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [
    { path: "src", name: "src", type: "dir" },
    { path: "src/selected.ts", name: "selected.ts", type: "file", size: 25 },
    { path: "docs", name: "docs", type: "dir" },
    { path: "docs/readme.md", name: "readme.md", type: "file", size: 10 },
  ];

  const expanded = new Set(["src", "docs"]);
  const selected = "src/selected.ts";

  const edited = applyAgentFileMutationToTree(
    initial,
    { toolName: "edit_file", success: true, path: "src/selected.ts", size: 99 },
    { projectSource: "CREATED" }
  );
  assert.ok(edited.fileTree.some((n) => n.path === selected));
  assert.deepEqual(Array.from(pruneExpandedDirs(expanded, edited.fileTree)).sort(), [
    "docs",
    "src",
  ]);
});

test("9. Created Project virtual filesystem reconciliation reflects agent mutations", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { reconcileCreatedProjectTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const previous = [
    { path: "src", name: "src", type: "dir" },
    { path: "src/old.ts", name: "old.ts", type: "file", size: 10 },
    { path: "empty", name: "empty", type: "dir" },
  ];
  const authoritativeDbRows = [
    { path: "src/created.ts", size: 44 },
    { path: "src/nested/mod.ts", size: 80 },
  ];

  const { fileTree } = reconcileCreatedProjectTree(previous, authoritativeDbRows);
  const paths = fileTree.map((n) => n.path);
  assert.ok(!paths.includes("src/old.ts"));
  assert.ok(paths.includes("empty"));
  assert.ok(paths.includes("src/created.ts"));
  assert.ok(paths.includes("src/nested"));
  assert.ok(paths.includes("src/nested/mod.ts"));
});

test("10. Local Project adapter keeps read-only/disconnected limitations honest", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const { LocalFileOperationAdapter } = loader.load(
    "src/lib/agent/tools/adapters/local-file-operations.ts"
  );

  const adapter = new LocalFileOperationAdapter(
    "99999999-9999-4999-8999-999999999999"
  );
  const res = await adapter.createFile("src/fail.ts", "export {};");
  assert.equal(res.success, false);
  assert.equal(res.error.code, "SOURCE_DISCONNECTED");
});

test("11. GitHub Project remains strictly read-only for agent mutations", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { applyAgentFileMutationToTree } = loader.load(
    "src/lib/projects/explorer-sync.ts"
  );

  const initial = [{ path: "README.md", name: "README.md", type: "file", size: 50 }];
  const res = applyAgentFileMutationToTree(
    initial,
    { toolName: "create_file", success: true, path: "src/hacked.ts", size: 10 },
    { projectSource: "GITHUB" }
  );

  assert.equal(res.applied, false);
  assert.deepEqual(res.fileTree, initial);
});

test("12. Tool orchestrator checks result.success === false before marking mutatedFile", () => {
  const source = fs.readFileSync(
    path.join(SRC_DIR, "lib/agent/engine/tool-orchestrator.ts"),
    "utf8"
  );
  assert.match(
    source,
    /if\s*\(\s*toolDef\.mutating[\s\S]*?"success"\s+in\s+result[\s\S]*?success\s*===\s*false/,
    "tool-orchestrator must reject mutating file tools that return { success: false }"
  );
  assert.match(
    source,
    /buildFileMutationEventPayload/,
    "tool-orchestrator must include structured file mutation payload on tool.completed"
  );
});

test("13. ExecutionEnginePanel, AgentPanel, and WorkspaceShell wire live SSE file sync", () => {
  const execPanel = fs.readFileSync(
    path.join(SRC_DIR, "components/workspace/execution-engine-panel.tsx"),
    "utf8"
  );
  const agentPanel = fs.readFileSync(
    path.join(SRC_DIR, "components/workspace/agent-panel.tsx"),
    "utf8"
  );
  const shell = fs.readFileSync(
    path.join(SRC_DIR, "components/workspace/project-workspace-shell.tsx"),
    "utf8"
  );

  assert.match(execPanel, /onFileMutated\?\.\(/);
  assert.match(execPanel, /onExplorerRefreshNeeded\?\.\(/);
  assert.match(agentPanel, /onFileMutated=\{onFileMutated\}/);
  assert.match(shell, /handleAgentFileMutated/);
  assert.match(shell, /applyAgentFileMutationToTree/);
  assert.match(shell, /project\.source === "GITHUB"/);
});
