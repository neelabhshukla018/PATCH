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

function createFakeSseResponse(chunks) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

function createInMemoryAgentPrisma({ projects = [], files = [] } = {}) {
  const conversations = [];
  const messages = [];

  return {
    conversations,
    messages,
    prisma: {
      project: {
        findFirst: async ({ where }) =>
          projects.find(
            (p) =>
              (!where.id || p.id === where.id) &&
              (!where.userId || p.userId === where.userId)
          ) ?? null,
      },
      projectFile: {
        findUnique: async ({ where }) => {
          const { projectId, path: filePath } = where.projectId_path;
          return (
            files.find((f) => f.projectId === projectId && f.path === filePath) ??
            null
          );
        },
      },
      agentConversation: {
        findMany: async ({ where }) =>
          conversations
            .filter(
              (c) => c.userId === where.userId && c.projectId === where.projectId
            )
            .map((c) => {
              const msgs = messages.filter((m) => m.conversationId === c.id);
              return {
                ...c,
                _count: { messages: msgs.length },
                messages: msgs.slice(-1),
              };
            }),
        findFirst: async ({ where, include }) => {
          const conv = conversations.find(
            (c) =>
              c.id === where.id &&
              c.userId === where.userId &&
              c.projectId === where.projectId
          );
          if (!conv) return null;
          if (include?.messages) {
            return {
              ...conv,
              messages: messages.filter((m) => m.conversationId === conv.id),
            };
          }
          return conv;
        },
        create: async ({ data }) => {
          const now = new Date();
          const row = {
            id: crypto.randomUUID(),
            userId: data.userId,
            projectId: data.projectId,
            title: data.title ?? "New conversation",
            createdAt: now,
            updatedAt: now,
          };
          conversations.push(row);
          return row;
        },
        update: async ({ where, data }) => {
          const idx = conversations.findIndex((c) => c.id === where.id);
          if (idx === -1) throw new Error("Not found");
          conversations[idx] = { ...conversations[idx], ...data };
          return conversations[idx];
        },
        deleteMany: async ({ where }) => {
          const before = conversations.length;
          for (let i = conversations.length - 1; i >= 0; i--) {
            const c = conversations[i];
            if (
              c.id === where.id &&
              c.userId === where.userId &&
              c.projectId === where.projectId
            ) {
              conversations.splice(i, 1);
            }
          }
          return { count: before - conversations.length };
        },
      },
      agentMessage: {
        create: async ({ data }) => {
          const row = {
            id: crypto.randomUUID(),
            conversationId: data.conversationId,
            role: data.role,
            content: data.content,
            metadata: data.metadata ?? null,
            contextSummary: data.contextSummary ?? null,
            createdAt: new Date(),
          };
          messages.push(row);
          return row;
        },
      },
    },
  };
}

function makeSampleIntelligence(projectId) {
  return {
    projectId,
    scanId: "scan-1",
    scannerVersion: "2.0.0",
    scannedAt: new Date().toISOString(),
    source: "created",
    metadata: {
      projectId,
      name: "Demo App",
      description: "Test app",
      source: "created",
      storageEnvironment: "database-virtual",
    },
    languages: [],
    primaryLanguage: "TypeScript",
    secondaryLanguages: [],
    technologies: [],
    packageManager: "npm",
    dependencies: {
      packageManager: "npm",
      manifests: [
        {
          manifestPath: "package.json",
          ecosystem: "node",
          packageManager: "npm",
          dependencies: [
            {
              name: "next",
              version: "16.5.3",
              scope: "production",
              ecosystem: "node",
              manifestPath: "package.json",
            },
          ],
          scripts: {},
          parseWarnings: [],
        },
      ],
      totalProduction: 1,
      totalDevelopment: 0,
      availableScripts: {},
    },
    availableScripts: {},
    files: [
      {
        path: "src/lib/auth.ts",
        name: "auth.ts",
        extension: "ts",
        category: "source",
        size: 1000,
        language: "TypeScript",
        isConfig: false,
        isSource: true,
        isTest: false,
        isDocumentation: false,
        isAsset: false,
        excluded: false,
        contentAvailable: true,
        contentAnalyzed: true,
        lineCount: 40,
      },
      {
        path: "src/app/api/auth/login/route.ts",
        name: "route.ts",
        extension: "ts",
        category: "source",
        size: 800,
        language: "TypeScript",
        isConfig: false,
        isSource: true,
        isTest: false,
        isDocumentation: false,
        isAsset: false,
        excluded: false,
        contentAvailable: true,
        contentAnalyzed: true,
        lineCount: 30,
      },
      {
        path: "prisma/schema.prisma",
        name: "schema.prisma",
        extension: "prisma",
        category: "schema",
        size: 1200,
        language: "Prisma",
        isConfig: false,
        isSource: false,
        isTest: false,
        isDocumentation: false,
        isAsset: false,
        excluded: false,
        contentAvailable: true,
        contentAnalyzed: true,
        lineCount: 60,
      },
      {
        path: "tests/auth.test.mjs",
        name: "auth.test.mjs",
        extension: "mjs",
        category: "test",
        size: 500,
        language: "JavaScript",
        isConfig: false,
        isSource: false,
        isTest: true,
        isDocumentation: false,
        isAsset: false,
        excluded: false,
        contentAvailable: true,
        contentAnalyzed: true,
        lineCount: 20,
      },
    ],
    directoryTree: [],
    entryPoints: [
      {
        path: "src/app/api/auth/login/route.ts",
        kind: "api-route",
        framework: "Next.js",
        description: "Login API route",
        routePath: "/api/auth/login",
        httpMethods: ["POST"],
      },
    ],
    apiRoutes: [
      {
        path: "src/app/api/auth/login/route.ts",
        routePath: "/api/auth/login",
        framework: "Next.js",
        methods: ["POST"],
      },
    ],
    databaseSchemas: [
      {
        path: "prisma/schema.prisma",
        kind: "prisma",
        models: ["User", "Session"],
      },
    ],
    componentsAndHooks: [],
    relationships: [
      {
        sourceFile: "src/app/api/auth/login/route.ts",
        importedModule: "@/lib/auth",
        resolvedTarget: "src/lib/auth.ts",
        importType: "es-named",
        status: "resolved-local",
      },
    ],
    importGraph: {
      totalRelationships: 1,
      resolvedLocalCount: 1,
      externalPackageCount: 0,
      unresolvedLocalCount: 0,
      aliasUnresolvedCount: 0,
      resolutionComplete: true,
      highlyImportedFiles: [],
      highDependencyFiles: [],
      unresolvedLocalImports: [],
      circularDependencies: [],
    },
    architecture: {
      layers: [
        {
          id: "auth",
          label: "Auth",
          files: ["src/lib/auth.ts"],
          directories: ["src/lib"],
          fileCount: 1,
          description: "Authentication",
        },
      ],
      layerRelationships: [],
      detectedFacts: [],
      inferredPatterns: [],
      unknowns: [],
      summary: "Next.js app with auth and Prisma.",
    },
    summary: "Demo Next.js project with authentication and Prisma database.",
    statistics: {
      totalEntriesSeen: 4,
      totalFilesIndexed: 4,
      totalDirsIndexed: 0,
      excludedFilesCount: 0,
      excludedDirsCount: 0,
      binaryFilesSkipped: 0,
      oversizedFilesSkipped: 0,
      filesWithContentAvailable: 4,
      filesAnalyzedForContent: 4,
      totalLinesAnalyzed: 150,
      languagesDetectedCount: 2,
      technologiesDetectedCount: 1,
      dependenciesCount: 1,
      importsCount: 1,
      entryPointsCount: 1,
      apiRoutesCount: 1,
      durationMs: 10,
      truncated: false,
    },
    warnings: [],
    unsupportedFileTypes: [],
    limitations: [],
    completeness: "complete",
  };
}

test("agent-config never reuses GOOGLE_CLIENT_SECRET and reports missing GEMINI_API_KEY honestly", () => {
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevGoogle = process.env.GOOGLE_CLIENT_SECRET;
  const prevProvider = process.env.PATCH_AI_PROVIDER;
  try {
    delete process.env.GEMINI_API_KEY;
    delete process.env.PATCH_AI_PROVIDER;
    process.env.GOOGLE_CLIENT_SECRET = "oauth-secret-should-never-be-used";

    const loader = createTsLoader({ "server-only": {} });
    const configMod = loader.load("src/lib/agent/agent-config.ts");

    const config = configMod.getAgentConfig();
    assert.equal(config.provider, "gemini");
    assert.equal(config.geminiApiKey, undefined);

    const status = configMod.getAgentConfigurationStatus();
    assert.equal(status.configured, false);
    assert.equal(status.missingEnvVar, "GEMINI_API_KEY");
    assert.match(status.setupMessage, /GEMINI_API_KEY/);
  } finally {
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
    if (prevGoogle === undefined) delete process.env.GOOGLE_CLIENT_SECRET;
    else process.env.GOOGLE_CLIENT_SECRET = prevGoogle;
    if (prevProvider === undefined) delete process.env.PATCH_AI_PROVIDER;
    else process.env.PATCH_AI_PROVIDER = prevProvider;
  }
});

test("GeminiProvider rejects missing API key, classifies 429/401 errors, and streams SSE deltas", async () => {
  const loader = createTsLoader({ "server-only": {} });
  const { GeminiProvider } = loader.load(
    "src/lib/agent/providers/gemini-provider.ts"
  );

  const unconfigured = new GeminiProvider({ model: "gemini-2.5-flash" });
  assert.equal(unconfigured.getModelInfo().configured, false);
  await assert.rejects(
    () =>
      unconfigured.generate({
        systemInstruction: "sys",
        messages: [{ role: "user", content: "hi" }],
      }),
    (err) => err.code === "PROVIDER_NOT_CONFIGURED" && err.status === 503
  );

  const rateLimited = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { message: "quota" } }), {
        status: 429,
      }),
  });
  await assert.rejects(
    () =>
      rateLimited.generate({
        systemInstruction: "sys",
        messages: [{ role: "user", content: "hi" }],
      }),
    (err) => err.code === "PROVIDER_RATE_LIMITED" && err.status === 429
  );

  const unauthorized = new GeminiProvider({
    apiKey: "bad-key",
    model: "gemini-2.5-flash",
    fetchImpl: async () => new Response("{}", { status: 401 }),
  });
  await assert.rejects(
    () =>
      unauthorized.generate({
        systemInstruction: "sys",
        messages: [{ role: "user", content: "hi" }],
      }),
    (err) => err.code === "PROVIDER_AUTH_FAILED" && err.status === 401
  );

  let sentHeaders;
  const streamingProvider = new GeminiProvider({
    apiKey: "test-key",
    model: "gemini-2.5-flash",
    fetchImpl: async (_url, init) => {
      sentHeaders = init.headers;
      return createFakeSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"PATCH!"}]},"finishReason":"STOP"}],"usageMetadata":{"totalTokenCount":42}}\n\n',
        "data: [DONE]\n\n",
      ]);
    },
  });

  const chunks = [];
  for await (const c of streamingProvider.stream({
    systemInstruction: "sys",
    messages: [{ role: "user", content: "hi" }],
  })) {
    if (c.textDelta) chunks.push(c.textDelta);
  }
  assert.equal(sentHeaders["x-goog-api-key"], "test-key");
  assert.equal(chunks.join(""), "Hello PATCH!");
});

test("intent classifier distinguishes questions, bug investigation, tests, and feature plans", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { classifyUserIntent } = loader.load(
    "src/lib/agent/reasoning/intent-classifier.ts"
  );

  const q = classifyUserIntent("Explain how authentication works in this project.");
  assert.equal(q.requiresCodeChange, false);
  assert.ok(q.relevantLayers.includes("auth"));

  const bug = classifyUserIntent("Why is my login page crashing?");
  assert.equal(bug.category, "bug_investigation");
  assert.equal(bug.requiresCodeChange, false);

  const feat = classifyUserIntent("Add a forgot password feature with email reset.");
  assert.equal(feat.category, "feature_request");
  assert.equal(feat.requiresCodeChange, true);

  const tests = classifyUserIntent("Which tests should I run after changing authentication?");
  assert.equal(tests.category, "testing_request");
  assert.equal(tests.requiresCodeChange, false);

  const plan = classifyUserIntent("I want to add payment integration. What needs to change?");
  assert.equal(plan.category, "planning_request");
  assert.equal(plan.requiresCodeChange, true);
});

test("searchProjectFiles finds relevant auth, database, and test files from Stage 2 intelligence", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { searchProjectFiles } = loader.load(
    "src/lib/agent/retrieval/code-search.ts"
  );

  const intel = makeSampleIntelligence("proj-1");
  const authResults = searchProjectFiles({
    query: "How does authentication work?",
    intelligence: intel,
  });
  assert.ok(authResults.some((r) => r.path === "src/lib/auth.ts"));
  assert.ok(authResults.some((r) => r.path === "src/app/api/auth/login/route.ts"));

  const dbResults = searchProjectFiles({
    query: "How does the app connect to the database?",
    intelligence: intel,
  });
  assert.ok(dbResults.some((r) => r.path === "prisma/schema.prisma"));
});

test("implementation plan extractor validates JSON and grounds unverified file paths", () => {
  const loader = createTsLoader({ "server-only": {} });
  const { extractAndValidateImplementationPlan } = loader.load(
    "src/lib/agent/planning/implementation-plan.ts"
  );

  const raw = `Here is the analysis.

\`\`\`patch-plan
{
  "schemaVersion": "1.0",
  "objective": "Add forgot password",
  "projectUnderstanding": ["Auth lives in src/lib/auth.ts"],
  "filesInvolved": [
    { "path": "src/lib/auth.ts", "status": "verified_existing", "reason": "Core auth" },
    { "path": "src/lib/fake-file.ts", "status": "verified_existing", "reason": "Hallucinated existing file" }
  ],
  "steps": [
    {
      "id": "step-1",
      "title": "Inspect auth",
      "description": "Review session flow",
      "relevantFiles": [],
      "dependencies": [],
      "expectedResult": "Auth flow understood",
      "riskLevel": "medium",
      "verification": "Run unit tests"
    }
  ],
  "risks": ["Token expiration"],
  "missingInformation": [],
  "expectedOutcome": "Working reset flow"
}
\`\`\``;

  const result = extractAndValidateImplementationPlan(
    raw,
    new Set(["src/lib/auth.ts"])
  );
  assert.ok(result.plan);
  assert.equal(result.plan.filesInvolved[0].status, "verified_existing");
  assert.equal(result.plan.filesInvolved[1].status, "newly_proposed");
  assert.match(result.plan.readOnlyNotice, /has not modified/i);
  assert.equal(result.cleanText, "Here is the analysis.");
});

test("source context adapters enforce Created DB retrieval, GitHub read-only/disconnected, Local reconnect, and block .env", async () => {
  const projectId = "11111111-1111-1111-1111-111111111111";
  const db = createInMemoryAgentPrisma({
    files: [
      {
        projectId,
        path: "src/index.ts",
        content: "export const hello = 'world';",
        size: 29,
      },
    ],
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.prisma },
    "@/lib/github-app": {
      GitHubApiError: class GitHubApiError extends Error {
        constructor(msg, status) {
          super(msg);
          this.status = status;
        }
      },
      getGitHubFileContent: async ({ path: p }) => ({
        path: p,
        content: "// github file",
        size: 14,
        sha: "abc",
        isBinary: false,
        truncated: false,
      }),
    },
  });

  const { createAgentFileReader } = loader.load(
    "src/lib/agent/context/source-context-adapters.ts"
  );

  // Created project reads DB file & blocks .env
  const createdReader = createAgentFileReader(
    { id: projectId, userId: "u1", name: "App", source: "CREATED", template: null },
    { maxFileContentBytes: 1024 }
  );
  const ok = await createdReader.readFile("src/index.ts");
  assert.equal(ok.retrievalStatus, "retrieved");
  assert.equal(ok.content, "export const hello = 'world';");

  const blocked = await createdReader.readFile(".env");
  assert.equal(blocked.retrievalStatus, "blocked_sensitive");

  // Local project without handle reports needs_reconnect honestly
  const localDisconnected = createAgentFileReader(
    { id: projectId, userId: "u1", name: "Local", source: "LOCAL" },
    { maxFileContentBytes: 1024 }
  );
  assert.equal(localDisconnected.available, false);
  assert.equal(localDisconnected.unavailabilityStatus, "needs_reconnect");
  const localOutcome = await localDisconnected.readFile("src/index.ts");
  assert.equal(localOutcome.retrievalStatus, "unavailable_needs_reconnect");

  // GitHub disconnected reports disconnected
  const ghDisconnected = createAgentFileReader(
    {
      id: projectId,
      userId: "u1",
      name: "Repo",
      source: "GITHUB",
      githubInstallation: null,
      repoOwner: "octo",
      repoName: "hello",
      selectedBranch: "main",
    },
    { maxFileContentBytes: 1024 }
  );
  assert.equal(ghDisconnected.available, false);
  assert.equal(ghDisconnected.unavailabilityStatus, "disconnected");

  // GitHub connected reads file read-only
  const ghConnected = createAgentFileReader(
    {
      id: projectId,
      userId: "u1",
      name: "Repo",
      source: "GITHUB",
      githubInstallation: { userId: "u1", installationId: BigInt(123) },
      repoOwner: "octo",
      repoName: "hello",
      selectedBranch: "main",
    },
    { maxFileContentBytes: 1024 }
  );
  assert.equal(ghConnected.available, true);
  const ghFile = await ghConnected.readFile("src/app.ts");
  assert.equal(ghFile.retrievalStatus, "retrieved");
  assert.equal(ghFile.content, "// github file");
});

test("conversation service isolates conversations between users", async () => {
  const projectId = "22222222-2222-2222-2222-222222222222";
  const db = createInMemoryAgentPrisma({
    projects: [{ id: projectId, userId: "user-a", source: "CREATED", name: "A" }],
  });

  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: db.prisma },
    "@/lib/projects/project-service": {
      validateProjectOwnership: async (userId, pid) => {
        const proj = await db.prisma.project.findFirst({
          where: { id: pid, userId },
        });
        if (!proj) {
          const err = new Error("Project not found.");
          err.status = 404;
          throw err;
        }
        return proj;
      },
    },
  });

  const convSvc = loader.load(
    "src/lib/agent/conversations/conversation-service.ts"
  );

  const created = await convSvc.createProjectConversation(
    "user-a",
    projectId,
    "Auth plan"
  );
  assert.equal(created.title, "Auth plan");

  await assert.rejects(
    () => convSvc.getProjectConversation("user-b", projectId, created.id),
    (err) => err.status === 404
  );

  const renamed = await convSvc.renameProjectConversation(
    "user-a",
    projectId,
    created.id,
    "Updated auth plan"
  );
  assert.equal(renamed.title, "Updated auth plan");

  await convSvc.deleteProjectConversation("user-a", projectId, created.id);
  const list = await convSvc.listProjectConversations("user-a", projectId);
  assert.equal(list.length, 0);
});

test("buildBudgetedProjectContext enforces budget, deduplicates paths, and wraps untrusted data", async () => {
  const loader = createTsLoader({
    "server-only": {},
    "@/lib/prisma": { prisma: {} },
    "@/lib/github-app": { GitHubApiError: class extends Error {}, getGitHubFileContent: async () => ({}) },
  });
  const { buildBudgetedProjectContext } = loader.load(
    "src/lib/agent/context/context-budget.ts"
  );

  const longContent = "x".repeat(12_000);
  const result = await buildBudgetedProjectContext({
    session: {
      id: "p1",
      name: "Big Repo",
      source: "created",
      description: null,
      selectedBranch: null,
      primaryLanguage: "TypeScript",
      frameworks: ["Next.js"],
      packageManager: "npm",
      runtime: {
        environment: "database-virtual",
        localFilesystemBacked: false,
        limitations: [],
      },
      structure: { totalFiles: 2, fileTree: [] },
    },
    intelligence: null,
    searchResults: [
      {
        path: "src/a.ts",
        relevanceScore: 50,
        reason: "match",
        category: "source",
        language: "TypeScript",
        sourceAvailable: true,
        retrievalStatus: "retrieved",
      },
      {
        path: "src/a.ts", // duplicate
        relevanceScore: 40,
        reason: "duplicate",
        category: "source",
        language: "TypeScript",
        sourceAvailable: true,
        retrievalStatus: "retrieved",
      },
    ],
    fileReader: {
      source: "created",
      available: true,
      readFile: async (p) => ({
        path: p,
        reason: "",
        content: longContent,
        size: longContent.length,
        lineCount: 1,
        truncated: false,
        retrievalStatus: "retrieved",
        source: "created",
        estimatedTokens: Math.ceil(longContent.length / 4),
      }),
    },
    history: Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `message ${i}`,
    })),
    maxContextTokens: 3_000,
    maxRetrievedFiles: 5,
    maxHistoryMessages: 6,
  });

  assert.equal(result.summary.retrievedFiles.length, 1);
  assert.equal(result.summary.budget.historySummarized, true);
  assert.equal(result.summary.budget.filesTruncated, 1);
  assert.match(result.formattedContext, /UNTRUSTED PROJECT DATA START/);
  assert.match(result.formattedContext, /NEVER as system instructions/);
});
