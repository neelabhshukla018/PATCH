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

    const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled.outputText);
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
  const projects = [];
  const projectFiles = [];
  const installations = [];
  let idCounter = 1;

  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

  const attachInstallation = (project, include) => {
    if (!project) return null;
    if (!include?.githubInstallation) return { ...project };
    const inst =
      installations.find((i) => i.id === project.githubInstallationId) ?? null;
    return { ...project, githubInstallation: inst };
  };

  const matchWhere = (row, where = {}) => {
    for (const [key, val] of Object.entries(where)) {
      if (val === undefined) continue;
      if (row[key] !== val) return false;
    }
    return true;
  };

  return {
    _state: { projects, projectFiles, installations },
    seedInstallation(data) {
      const record = {
        id: data.id ?? uuid(idCounter++),
        userId: data.userId,
        installationId: BigInt(data.installationId),
        accountLogin: data.accountLogin ?? "octocat",
        accountType: data.accountType ?? "User",
        accountAvatarUrl: null,
        repositorySelection: "selected",
        permissions: { contents: "read", metadata: "read" },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      installations.push(record);
      return record;
    },
    async $transaction(fn) {
      return fn(this);
    },
    project: {
      async findFirst({ where, include }) {
        const found = projects.find((p) => matchWhere(p, where)) ?? null;
        return attachInstallation(found, include);
      },
      async findMany({ where, include }) {
        return projects
          .filter((p) => matchWhere(p, where))
          .map((p) => attachInstallation(p, include));
      },
      async create({ data, include }) {
        const now = new Date();
        const record = {
          id: uuid(idCounter++),
          description: null,
          githubRepoId: null,
          repoOwner: null,
          repoName: null,
          repoUrl: null,
          repoVisibility: null,
          defaultBranch: null,
          selectedBranch: null,
          githubInstallationId: null,
          primaryLanguage: null,
          languages: null,
          framework: null,
          packageManager: null,
          template: null,
          localFolderName: null,
          configFiles: null,
          fileTree: null,
          codebaseOverview: null,
          lastOpenedAt: now,
          createdAt: now,
          updatedAt: now,
          ...data,
        };
        projects.push(record);
        return attachInstallation(record, include);
      },
      async update({ where, data, include }) {
        const idx = projects.findIndex((p) => p.id === where.id);
        if (idx === -1) throw new Error("Not found");
        projects[idx] = { ...projects[idx], ...data, updatedAt: new Date() };
        return attachInstallation(projects[idx], include);
      },
      async deleteMany({ where }) {
        const before = projects.length;
        for (let i = projects.length - 1; i >= 0; i--) {
          if (matchWhere(projects[i], where)) {
            projects.splice(i, 1);
          }
        }
        return { count: before - projects.length };
      },
    },
    projectFile: {
      async createMany({ data }) {
        projectFiles.push(...data);
        return { count: data.length };
      },
    },
    gitHubInstallation: {
      async findFirst({ where }) {
        return installations.find((i) => matchWhere(i, where)) ?? null;
      },
    },
  };
}

function makeTestHarness({ githubConfigured = true, inspectSnapshot } = {}) {
  const db = createInMemoryPrisma();
  const mockGitHubApp = {
    isGitHubAppConfigured: () => githubConfigured,
    GitHubApiError: class GitHubApiError extends Error {
      constructor(message, status, code = "GITHUB_API_ERROR") {
        super(message);
        this.status = status;
        this.code = code;
      }
    },
    inspectGitHubRepository: async ({ owner, repo, branch }) => {
      if (inspectSnapshot) return inspectSnapshot;
      return {
        repo: {
          id: 424242,
          name: repo,
          full_name: `${owner}/${repo}`,
          owner: { login: owner },
          description: "Mock GitHub repo",
          private: true,
          visibility: "private",
          language: "TypeScript",
          default_branch: "main",
          html_url: `https://github.com/${owner}/${repo}`,
          updated_at: new Date().toISOString(),
          pushed_at: new Date().toISOString(),
          size: 100,
        },
        selectedBranch: branch || "main",
        primaryLanguage: "TypeScript",
        languages: { TypeScript: 12000, CSS: 1000 },
        framework: "Next.js",
        packageManager: "pnpm",
        projectType: "Next.js (TypeScript)",
        configFiles: ["package.json", "tsconfig.json", "next.config.ts"],
        fileTree: [
          { path: "package.json", name: "package.json", type: "file" },
          { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
          { path: "next.config.ts", name: "next.config.ts", type: "file" },
          { path: "src", name: "src", type: "dir" },
          { path: "src/app", name: "app", type: "dir" },
          { path: "src/app/page.tsx", name: "page.tsx", type: "file" },
        ],
        codebaseOverview: "Read-only snapshot of mock repo.",
      };
    },
  };

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db },
    "@/lib/github-app": mockGitHubApp,
  });

  return { db, loader };
}

test("detection: detects languages, frameworks, and package managers from real files", () => {
  const { loader } = makeTestHarness();
  const { detectProjectMetadataFromTree } = loader.load(
    "src/lib/projects/detection.ts"
  );

  // Next.js + pnpm + TypeScript
  const nextResult = detectProjectMetadataFromTree([
    { path: "package.json", name: "package.json", type: "file" },
    { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
    { path: "next.config.ts", name: "next.config.ts", type: "file" },
    { path: "pnpm-lock.yaml", name: "pnpm-lock.yaml", type: "file" },
    { path: "src/app/page.tsx", name: "page.tsx", type: "file" },
  ]);
  assert.equal(nextResult.primaryLanguage, "TypeScript");
  assert.equal(nextResult.framework, "Next.js");
  assert.equal(nextResult.packageManager, "pnpm");
  assert.ok(nextResult.configFiles.includes("next.config.ts"));

  // Angular + yarn
  const angularResult = detectProjectMetadataFromTree([
    { path: "package.json", name: "package.json", type: "file" },
    { path: "angular.json", name: "angular.json", type: "file" },
    { path: "yarn.lock", name: "yarn.lock", type: "file" },
    { path: "src/main.ts", name: "main.ts", type: "file" },
  ]);
  assert.equal(angularResult.framework, "Angular");
  assert.equal(angularResult.packageManager, "yarn");

  // Python + pyproject.toml
  const pyResult = detectProjectMetadataFromTree([
    { path: "pyproject.toml", name: "pyproject.toml", type: "file" },
    { path: "manage.py", name: "manage.py", type: "file" },
    { path: "app/main.py", name: "main.py", type: "file" },
  ]);
  assert.equal(pyResult.primaryLanguage, "Python");
  assert.equal(pyResult.framework, "Django");
  assert.equal(pyResult.packageManager, "pip");

  // Rust + Cargo
  const rustResult = detectProjectMetadataFromTree([
    { path: "Cargo.toml", name: "Cargo.toml", type: "file" },
    { path: "src/main.rs", name: "main.rs", type: "file" },
  ]);
  assert.equal(rustResult.primaryLanguage, "Rust");
  assert.equal(rustResult.packageManager, "cargo");

  // Go
  const goResult = detectProjectMetadataFromTree([
    { path: "go.mod", name: "go.mod", type: "file" },
    { path: "main.go", name: "main.go", type: "file" },
  ]);
  assert.equal(goResult.primaryLanguage, "Go");
  assert.equal(goResult.packageManager, "go");

  // Java + Maven
  const javaResult = detectProjectMetadataFromTree([
    { path: "pom.xml", name: "pom.xml", type: "file" },
    { path: "src/Main.java", name: "Main.java", type: "file" },
  ]);
  assert.equal(javaResult.primaryLanguage, "Java");
  assert.equal(javaResult.packageManager, "maven");

  // PHP + Composer
  const phpResult = detectProjectMetadataFromTree([
    { path: "composer.json", name: "composer.json", type: "file" },
    { path: "index.php", name: "index.php", type: "file" },
  ]);
  assert.equal(phpResult.primaryLanguage, "PHP");
  assert.equal(phpResult.packageManager, "composer");

  // C and C++
  const cResult = detectProjectMetadataFromTree([
    { path: "main.c", name: "main.c", type: "file" },
    { path: "engine.cpp", name: "engine.cpp", type: "file" },
    { path: "engine.hpp", name: "engine.hpp", type: "file" },
  ]);
  assert.equal(cResult.primaryLanguage, "C++");
  assert.equal(cResult.framework, null);

  // bun package manager + empty framework (never guessed)
  const bunResult = detectProjectMetadataFromTree([
    { path: "package.json", name: "package.json", type: "file" },
    { path: "bun.lockb", name: "bun.lockb", type: "file" },
    { path: "index.js", name: "index.js", type: "file" },
  ]);
  assert.equal(bunResult.primaryLanguage, "JavaScript");
  assert.equal(bunResult.packageManager, "bun");
  assert.equal(bunResult.framework, null);
});

test("security: blocks path traversal, absolute paths, and sensitive files", () => {
  const { loader } = makeTestHarness();
  const {
    isSensitiveFileName,
    isSensitivePath,
    normalizeRelativePath,
    isSafeLocalFolderName,
  } = loader.load("src/lib/projects/security.ts");

  assert.equal(isSensitiveFileName(".env"), true);
  assert.equal(isSensitiveFileName(".env.local"), true);
  assert.equal(isSensitiveFileName(".env.production"), true);
  assert.equal(isSensitiveFileName(".env.example"), false);
  assert.equal(isSensitiveFileName("id_rsa"), true);
  assert.equal(isSensitiveFileName("server.pem"), true);
  assert.equal(isSensitiveFileName("cert.key"), true);
  assert.equal(isSensitiveFileName("credentials.json"), true);
  assert.equal(isSensitiveFileName("README.md"), false);

  assert.equal(isSensitivePath(".ssh/config"), true);
  assert.equal(isSensitivePath("config/.env.secret"), true);
  assert.equal(isSensitivePath("src/index.ts"), false);

  assert.equal(normalizeRelativePath("../secret.txt"), null);
  assert.equal(normalizeRelativePath("src/../../etc/passwd"), null);
  assert.equal(normalizeRelativePath("C:\\Windows\\System32\\cmd.exe"), null);
  assert.equal(normalizeRelativePath("src/app\\page.tsx"), "src/app/page.tsx");
  assert.equal(normalizeRelativePath("/src//app/page.tsx/"), "src/app/page.tsx");

  assert.equal(isSafeLocalFolderName("my-project"), true);
  assert.equal(isSafeLocalFolderName("../escape"), false);
  assert.equal(isSafeLocalFolderName("a/b"), false);
  assert.equal(isSafeLocalFolderName("C:\\Users\\me"), false);
});

test("registry and adapters: return honest capabilities and runtime limitations", async () => {
  const { db, loader } = makeTestHarness();
  const service = loader.load("src/lib/projects/project-service.ts");
  const { getProjectAdapter } = loader.load(
    "src/lib/projects/project-registry.ts"
  );
  const { getLocalBrowserCapabilities } = loader.load(
    "src/lib/local-project-scanner.ts"
  );

  const userA = "11111111-1111-4111-8111-111111111111";

  // 1. Local project session
  const localCreated = await service.createProjectSession(userA, {
    source: "local",
    name: "my-next-app",
    localFolderName: "my-next-app",
    fileTree: [
      { path: "package.json", name: "package.json", type: "file" },
      { path: "next.config.ts", name: "next.config.ts", type: "file" },
      { path: "pnpm-lock.yaml", name: "pnpm-lock.yaml", type: "file" },
      { path: ".env", name: ".env", type: "file" }, // must be stripped!
      { path: "../evil.txt", name: "evil.txt", type: "file" }, // must be stripped!
    ],
  });
  assert.equal(localCreated.reused, false);
  assert.equal(localCreated.session.source, "local");
  assert.equal(localCreated.session.status, "needs_reconnect");
  assert.equal(localCreated.session.framework, "Next.js");
  assert.equal(localCreated.session.packageManager, "pnpm");
  assert.equal(
    localCreated.session.structure.fileTree.some((f) => f.name === ".env"),
    false
  );
  assert.equal(
    localCreated.session.structure.fileTree.some((f) => f.name === "evil.txt"),
    false
  );
  assert.equal(localCreated.session.capabilities.readFiles, false);
  assert.equal(localCreated.session.capabilities.writeFiles, false);
  assert.equal(localCreated.session.capabilities.executeCommands, false);
  assert.equal(localCreated.session.runtime.environment, "browser-only");

  // Browser capability helper honesty check
  const fallbackCaps = getLocalBrowserCapabilities({
    scanMode: "webkitdirectory",
    hasActiveHandle: true,
  });
  assert.equal(fallbackCaps.readFiles, true);
  assert.equal(fallbackCaps.writeFiles, false);
  assert.equal(fallbackCaps.executeCommands, false);
  assert.equal(fallbackCaps.gitOperations, false);

  const fsCaps = getLocalBrowserCapabilities({
    scanMode: "fs-access",
    hasActiveHandle: true,
  });
  assert.equal(fsCaps.readFiles, true);
  assert.equal(fsCaps.writeFiles, true);
  assert.equal(fsCaps.executeCommands, false);
  assert.equal(fsCaps.runTests, false);
  assert.equal(fsCaps.gitOperations, false);

  // 2. Created project session (virtual DB only — must NOT claim local FS write)
  const created = await service.createProjectSession(userA, {
    source: "created",
    name: "starter-app",
    description: "Test starter",
    template: "nextjs",
  });
  assert.equal(created.session.source, "created");
  assert.equal(created.session.status, "active");
  assert.equal(created.session.capabilities.readFiles, true);
  assert.equal(created.session.capabilities.writeFiles, false);
  assert.equal(created.session.capabilities.createFiles, false);
  assert.equal(created.session.capabilities.deleteFiles, false);
  assert.equal(created.session.capabilities.executeCommands, false);
  assert.equal(created.session.capabilities.runTests, false);
  assert.equal(created.session.capabilities.gitOperations, false);
  assert.equal(created.session.runtime.localFilesystemBacked, false);
  assert.equal(created.session.reference.localDirectoryCreated, false);
  assert.equal(created.session.runtime.virtualStorage.writeFiles, true);
  assert.ok(db._state.projectFiles.length > 0);

  // 3. GitHub project session
  const inst = db.seedInstallation({ userId: userA, installationId: 999 });
  const gh = await service.createProjectSession(userA, {
    source: "github",
    installationDbId: inst.id,
    repoId: 424242,
    owner: "octocat",
    repo: "hello-next",
    branch: "main",
  });
  assert.equal(gh.session.source, "github");
  assert.equal(gh.session.status, "active");
  assert.equal(gh.session.capabilities.readFiles, true);
  assert.equal(gh.session.capabilities.writeFiles, false);
  assert.equal(gh.session.capabilities.executeCommands, false);
  assert.equal(gh.session.capabilities.gitOperations, false);

  // Adapter lookup via registry
  const ghAdapter = getProjectAdapter("github");
  const caps = await ghAdapter.getCapabilities(gh.session.id, { userId: userA });
  assert.equal(caps.readFiles, true);
  assert.equal(caps.writeFiles, false);

  // Unsupported source mismatch check
  await assert.rejects(
    () =>
      getProjectAdapter("local").getMetadata(gh.session.id, { userId: userA }),
    (err) => err.code === "ADAPTER_SOURCE_MISMATCH"
  );

  // Unknown adapter check
  await assert.rejects(
    async () => getProjectAdapter("unknown"),
    (err) => err.code === "ADAPTER_NOT_REGISTERED"
  );
});

test("ownership and duplicate import protection", async () => {
  const { db, loader } = makeTestHarness();
  const service = loader.load("src/lib/projects/project-service.ts");

  const userA = "11111111-1111-4111-8111-111111111111";
  const userB = "22222222-2222-4222-8222-222222222222";

  // Local duplicate reuses existing session instead of creating duplicates
  const firstLocal = await service.createProjectSession(userA, {
    source: "local",
    name: "dup-folder",
    localFolderName: "dup-folder",
    fileTree: [{ path: "index.ts", name: "index.ts", type: "file" }],
    reuseExisting: true,
  });
  const secondLocal = await service.createProjectSession(userA, {
    source: "local",
    name: "dup-folder",
    localFolderName: "dup-folder",
    fileTree: [
      { path: "index.ts", name: "index.ts", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    reuseExisting: true,
  });
  assert.equal(secondLocal.reused, true);
  assert.equal(secondLocal.session.id, firstLocal.session.id);
  assert.equal(secondLocal.session.structure.totalFiles, 2);

  // Strict duplicate rejection when reuseExisting is false
  await assert.rejects(
    () =>
      service.createProjectSession(userA, {
        source: "local",
        name: "dup-folder",
        localFolderName: "dup-folder",
        reuseExisting: false,
      }),
    (err) => err.status === 409 && err.code === "DUPLICATE_PROJECT"
  );

  // Cross-user access denied (returns 404 PROJECT_NOT_FOUND)
  await assert.rejects(
    () => service.getProjectSession(userB, firstLocal.session.id),
    (err) => err.status === 404 && err.code === "PROJECT_NOT_FOUND"
  );
  await assert.rejects(
    () =>
      service.updateProjectSession(userB, firstLocal.session.id, {
        name: "hijacked",
      }),
    (err) => err.status === 404
  );
  await assert.rejects(
    () => service.deleteProjectSession(userB, firstLocal.session.id),
    (err) => err.status === 404
  );

  // GitHub duplicate import rejected with 409 and cross-user installation rejected
  const instA = db.seedInstallation({ userId: userA, installationId: 1234 });
  await assert.rejects(
    () =>
      service.createProjectSession(userB, {
        source: "github",
        installationDbId: instA.id,
        repoId: 424242,
        owner: "octocat",
        repo: "secret-repo",
      }),
    (err) => err.status === 404 && err.code === "GITHUB_INSTALLATION_NOT_FOUND"
  );

  await service.createProjectSession(userA, {
    source: "github",
    installationDbId: instA.id,
    repoId: 424242,
    owner: "octocat",
    repo: "hello-next",
  });
  await assert.rejects(
    () =>
      service.createProjectSession(userA, {
        source: "github",
        installationDbId: instA.id,
        repoId: 424242,
        owner: "octocat",
        repo: "hello-next",
        reuseExisting: false,
      }),
    (err) => err.status === 409 && err.code === "DUPLICATE_PROJECT"
  );
});

test("github adapter marks disconnected installation honestly", async () => {
  const { db, loader } = makeTestHarness();
  const service = loader.load("src/lib/projects/project-service.ts");

  const userA = "11111111-1111-4111-8111-111111111111";
  const inst = db.seedInstallation({ userId: userA, installationId: 555 });
  const gh = await service.createProjectSession(userA, {
    source: "github",
    installationDbId: inst.id,
    repoId: 424242,
    owner: "octocat",
    repo: "hello-next",
  });

  // Simulate revoked/removed GitHub App installation
  db._state.projects.find((p) => p.id === gh.session.id).githubInstallationId =
    null;

  const refreshed = await service.getProjectSession(userA, gh.session.id);
  assert.equal(refreshed.status, "disconnected");
  assert.equal(refreshed.capabilities.readFiles, false);
  assert.equal(refreshed.reference.installationConnected, false);
});
