import {
  inspectPackageManifest,
  inspectPythonManifest,
  type ManifestFileInput,
} from "@/lib/agent/execution/dependency-manager";
import {
  PREVIEW_HOST,
  type PreviewDetectionConfidence,
  type PreviewFrameworkDetection,
} from "@/lib/agent/preview/preview-types";

const MAX_SOURCE_FILES_TO_INSPECT = 60;
const MAX_SOURCE_FILE_CHARS = 64 * 1024;
const SOURCE_FILE_EXT_RE = /\.(?:[cm]?js|[cm]?ts|jsx|tsx)$/i;

const NODE_HTTP_FRAMEWORK_DEPS: ReadonlyArray<{
  pkg: string;
  label: string;
}> = [
  { pkg: "express", label: "Express" },
  { pkg: "fastify", label: "Fastify" },
  { pkg: "fastify-cli", label: "Fastify CLI" },
  { pkg: "@hono/node-server", label: "Hono (Node server)" },
  { pkg: "hono", label: "Hono" },
  { pkg: "koa", label: "Koa" },
  { pkg: "@nestjs/platform-express", label: "NestJS (Express)" },
  { pkg: "@nestjs/platform-fastify", label: "NestJS (Fastify)" },
  { pkg: "@nestjs/core", label: "NestJS" },
  { pkg: "@hapi/hapi", label: "Hapi" },
  { pkg: "hapi", label: "Hapi" },
  { pkg: "restify", label: "Restify" },
  { pkg: "polka", label: "Polka" },
  { pkg: "micro", label: "Micro" },
  { pkg: "@adonisjs/core", label: "AdonisJS" },
  { pkg: "elysia", label: "Elysia" },
];

const SERVER_CLI_SCRIPT_PATTERNS: ReadonlyArray<{
  re: RegExp;
  label: string;
}> = [
  { re: /\bfastify\s+start\b/i, label: "fastify start" },
  { re: /\bnest\s+start\b/i, label: "nest start" },
  { re: /\b(?:npx\s+)?http-server\b/i, label: "http-server" },
  { re: /\b(?:npx\s+)?serve\b/i, label: "serve" },
  { re: /\bjson-server\b/i, label: "json-server" },
  { re: /\bnode\s+ace\s+serve\b/i, label: "AdonisJS serve" },
];

const HTTP_IMPORT_RE =
  /(?:\bfrom\s+["']|\brequire\s*\(\s*["']|\bimport\s*\(\s*["'])(node:https?|node:http2|https?|http2|express|fastify|hono|@hono\/node-server|koa|@hapi\/hapi|hapi|restify|polka|micro|@nestjs\/core|@nestjs\/platform-express|@nestjs\/platform-fastify)["']/i;

const NATIVE_HTTP_IMPORT_RE =
  /(?:\bfrom\s+["']|\brequire\s*\(\s*["']|\bimport\s*\(\s*["'])(node:https?|node:http2|https?|http2)["']/i;

const SERVER_FRAMEWORK_USAGE_RE =
  /\b(?:express|fastify|Fastify)\s*\(|\bnew\s+(?:Hono|Koa)\s*\(|\bNestFactory\.create\s*\(|\bHapi\.server\s*\(|\brestify\.createServer\s*\(|\bpolka\s*\(|\b(?:Bun|Deno)\.serve\s*\(/;

const CREATE_SERVER_RE = /\bcreateServer\s*\(|\bcreateSecureServer\s*\(/;

const LISTEN_CALL_RE = /\.\s*listen\s*\(/;

const HONO_SERVE_RE = /\bserve\s*\(\s*(?:\{|[a-zA-Z_$][\w$]*)/;

const NON_SERVER_SCRIPT_RE =
  /^(?:echo\b|exit\b|tsc\b(?!.*&&)|eslint\b|prettier\b|vitest\b|jest\b|mocha\b|node\s+--test\b|tsx\s+--test\b|playwright\b|cypress\b)/i;

const ENTRYPOINT_PATH_PRIORITY = [
  "src/server.ts",
  "src/server.js",
  "src/server.mjs",
  "src/server.cjs",
  "server.ts",
  "server.js",
  "server.mjs",
  "server.cjs",
  "src/app.ts",
  "src/app.js",
  "src/app.mjs",
  "app.ts",
  "app.js",
  "app.mjs",
  "src/index.ts",
  "src/index.js",
  "src/index.mjs",
  "src/main.ts",
  "src/main.js",
  "index.ts",
  "index.js",
  "index.mjs",
  "main.ts",
  "main.js",
  "bin/www",
  "bin/www.js",
  "bin/www.mjs",
];

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

function hasDependency(
  deps: Record<string, string>,
  devDeps: Record<string, string>,
  name: string
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(deps, name) ||
    Object.prototype.hasOwnProperty.call(devDeps, name)
  );
}

function hasPythonDep(deps: string[], name: string): boolean {
  const target = name.toLowerCase();
  return deps.some((entry) => {
    const pkg = entry
      .trim()
      .toLowerCase()
      .split(/[=<>!~\[\s;]/)[0]
      .replace(/_/g, "-");
    return pkg === target;
  });
}

function stripJsComments(source: string): string {
  // Remove block comments and single-line comments while preserving strings
  return source.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g,
    (match, quoted: string | undefined) => (quoted ? quoted : " ")
  );
}

function extractEntrypointCandidatesFromScript(script: string): string[] {
  const candidates: string[] = [];
  const add = (raw: string) => {
    const cleaned = normalizePath(raw.replace(/^["']|["']$/g, "").trim());
    if (!cleaned || cleaned.startsWith("-")) return;
    if (!candidates.includes(cleaned)) candidates.push(cleaned);
    // If script runs compiled dist/index.js, also check corresponding src/index.ts/.js
    if (cleaned.startsWith("dist/")) {
      const stem = cleaned.slice("dist/".length).replace(/\.(?:[cm]?js)$/i, "");
      for (const ext of [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"]) {
        const srcCandidate = `src/${stem}${ext}`;
        if (!candidates.includes(srcCandidate)) candidates.push(srcCandidate);
      }
    }
  };

  // Match file tokens inside the script command (e.g. `tsx watch src/index.ts`, `node ./server.js`)
  const tokenRe = /(?:^|\s)(["']?)((?:\.\.?\/)?[\w./-]+\.(?:[cm]?[jt]s|tsx|jsx))\1(?=\s|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(script)) !== null) {
    add(match[2]);
  }
  return candidates;
}

function isIgnorableSourcePath(normalizedLower: string): boolean {
  return (
    normalizedLower.startsWith("node_modules/") ||
    normalizedLower.startsWith(".next/") ||
    normalizedLower.startsWith(".git/") ||
    normalizedLower.startsWith("tests/") ||
    normalizedLower.startsWith("test/") ||
    normalizedLower.startsWith("__tests__/") ||
    /\.(?:test|spec)\.(?:[cm]?[jt]s|tsx|jsx)$/i.test(normalizedLower) ||
    /\.d\.ts$/i.test(normalizedLower) ||
    normalizedLower.endsWith("vitest.config.ts") ||
    normalizedLower.endsWith("vitest.config.js") ||
    normalizedLower.endsWith("eslint.config.mjs") ||
    normalizedLower.endsWith("eslint.config.js")
  );
}

interface NodeWebServerAnalysis {
  isWebServer: boolean;
  confidence: PreviewDetectionConfidence;
  displayName: string;
  evidence: string[];
  shortReason: string | null;
  reason: string | null;
}

function analyzeNodeWebServer(
  normalizedFiles: ManifestFileInput[],
  deps: Record<string, string>,
  devDeps: Record<string, string>,
  scriptName: "dev" | "start",
  scriptBody: string,
  hasDevScript: boolean,
  hints?: { framework?: string | null; primaryLanguage?: string | null }
): NodeWebServerAnalysis {
  const evidence: string[] = [];

  // 1. Check declared HTTP server framework dependencies
  const matchedDeps = NODE_HTTP_FRAMEWORK_DEPS.filter(({ pkg }) =>
    hasDependency(deps, devDeps, pkg)
  );
  for (const dep of matchedDeps) {
    evidence.push(`dependency:${dep.pkg}`);
  }

  // 2. Check scanner/project metadata hints
  const frameworkHint = hints?.framework?.toLowerCase() ?? "";
  const hintLabel =
    frameworkHint.includes("express")
      ? "Express"
      : frameworkHint.includes("fastify")
        ? "Fastify"
        : frameworkHint.includes("hono")
          ? "Hono"
          : frameworkHint.includes("koa")
            ? "Koa"
            : frameworkHint.includes("nest")
              ? "NestJS"
              : null;
  if (hintLabel) {
    evidence.push(`hint:${hintLabel.toLowerCase()}`);
  }

  // 3. Check script command for known server CLIs
  const matchedScriptCli = SERVER_CLI_SCRIPT_PATTERNS.find(({ re }) =>
    re.test(scriptBody)
  );
  if (matchedScriptCli) {
    evidence.push(`script-cli:${matchedScriptCli.label}`);
  }

  // 4. Prioritize source files for static inspection
  const scriptEntrypoints = extractEntrypointCandidatesFromScript(scriptBody);
  const byLowerPath = new Map<string, ManifestFileInput>();
  for (const f of normalizedFiles) {
    byLowerPath.set(f.path.toLowerCase(), f);
  }

  const orderedFiles: ManifestFileInput[] = [];
  const seen = new Set<string>();
  const pushFile = (f: ManifestFileInput | undefined) => {
    if (!f) return;
    const key = f.path.toLowerCase();
    if (seen.has(key) || isIgnorableSourcePath(key)) return;
    if (!SOURCE_FILE_EXT_RE.test(key) && !key.endsWith("bin/www")) return;
    seen.add(key);
    orderedFiles.push(f);
  };

  for (const ep of scriptEntrypoints) {
    pushFile(byLowerPath.get(ep.toLowerCase()));
  }
  for (const ep of ENTRYPOINT_PATH_PRIORITY) {
    pushFile(byLowerPath.get(ep.toLowerCase()));
  }
  for (const f of normalizedFiles) {
    if (orderedFiles.length >= MAX_SOURCE_FILES_TO_INSPECT) break;
    pushFile(f);
  }

  let hasHttpImport = false;
  let hasNativeHttpImport = false;
  let hasFrameworkUsage = false;
  let hasCreateServer = false;
  let hasListenCall = false;
  let hasHonoServe = false;
  let inspectedFileCount = 0;
  let scriptEntrypointFound = false;

  const scriptEntrypointSet = new Set(scriptEntrypoints.map((e) => e.toLowerCase()));

  for (const file of orderedFiles) {
    const raw =
      file.content.length > MAX_SOURCE_FILE_CHARS
        ? file.content.slice(0, MAX_SOURCE_FILE_CHARS)
        : file.content;
    const stripped = stripJsComments(raw);
    inspectedFileCount += 1;

    if (scriptEntrypointSet.has(file.path.toLowerCase())) {
      scriptEntrypointFound = true;
    }

    if (HTTP_IMPORT_RE.test(stripped)) {
      hasHttpImport = true;
      evidence.push(`http-import:${file.path}`);
    }
    if (NATIVE_HTTP_IMPORT_RE.test(stripped)) {
      hasNativeHttpImport = true;
      evidence.push(`native-http-import:${file.path}`);
    }
    if (SERVER_FRAMEWORK_USAGE_RE.test(stripped)) {
      hasFrameworkUsage = true;
      evidence.push(`server-factory:${file.path}`);
    }
    if (CREATE_SERVER_RE.test(stripped)) {
      hasCreateServer = true;
      evidence.push(`createServer:${file.path}`);
    }
    if (LISTEN_CALL_RE.test(stripped)) {
      hasListenCall = true;
      evidence.push(`listen:${file.path}`);
    }
    if (HONO_SERVE_RE.test(stripped)) {
      hasHonoServe = true;
    }
  }

  const labelFromDeps = matchedDeps[0]?.label ?? hintLabel;
  const scriptKindLabel = hasDevScript ? "development" : `"${scriptName}"`;

  // Decision 1: Strong framework CLI in script (e.g. `fastify start`, `nest start`, `http-server`)
  if (matchedScriptCli) {
    return {
      isWebServer: true,
      confidence: "high",
      displayName: labelFromDeps ?? "Node.js",
      evidence,
      shortReason: null,
      reason: null,
    };
  }

  // Decision 2: Native Node.js HTTP/HTTPS/HTTP2 server with createServer() or .listen()
  if (hasNativeHttpImport && (hasCreateServer || hasListenCall)) {
    return {
      isWebServer: true,
      confidence: "high",
      displayName: labelFromDeps ?? "Node.js HTTP",
      evidence,
      shortReason: null,
      reason: null,
    };
  }

  // Decision 3: Recognized Node.js HTTP framework imported/used and serving/listening
  if (
    hasHttpImport &&
    (hasListenCall || hasCreateServer || hasHonoServe || hasFrameworkUsage)
  ) {
    // Require either a listening/serving call or a framework factory alongside the dep
    if (hasListenCall || hasCreateServer || (hasHonoServe && (hasDependency(deps, devDeps, "@hono/node-server") || hasDependency(deps, devDeps, "hono")))) {
      return {
        isWebServer: true,
        confidence: "high",
        displayName: labelFromDeps ?? "Node.js",
        evidence,
        shortReason: null,
        reason: null,
      };
    }
    if (matchedDeps.length > 0 && hasFrameworkUsage) {
      // e.g., Hono/Express exported app that may be mounted by a custom entrypoint
      return {
        isWebServer: true,
        confidence: "high",
        displayName: labelFromDeps ?? "Node.js",
        evidence,
        shortReason: null,
        reason: null,
      };
    }
  }

  // Decision 4: Known HTTP server dependency declared in package.json with dev/start script,
  // but entrypoint source files were not present in the snapshot to inspect
  if (matchedDeps.length > 0 && inspectedFileCount === 0) {
    return {
      isWebServer: true,
      confidence: "high",
      displayName: labelFromDeps ?? "Node.js",
      evidence,
      shortReason: null,
      reason: null,
    };
  }

  // Decision 5: Uncertain — e.g. `.listen()` exists without an identifiable HTTP import,
  // OR script references an entrypoint file we couldn't inspect at all (missing from files)
  if (hasListenCall && !hasHttpImport && matchedDeps.length === 0) {
    return {
      isWebServer: false,
      confidence: "uncertain",
      displayName: "Node.js",
      evidence,
      shortReason: "No HTTP server detected",
      reason: `This Node.js project has a ${scriptKindLabel} script and a listen() call, but no recognizable HTTP server library was detected. Live preview requires an HTTP application.`,
    };
  }

  if (
    scriptEntrypoints.length > 0 &&
    !scriptEntrypointFound &&
    inspectedFileCount === 0 &&
    matchedDeps.length === 0
  ) {
    return {
      isWebServer: false,
      confidence: "uncertain",
      displayName: "Node.js",
      evidence,
      shortReason: "No HTTP server detected",
      reason: `This Node.js project has a ${scriptKindLabel} script, but its entrypoint could not be verified as an HTTP server. Live preview requires an HTTP application.`,
    };
  }

  // Default: No recognizable HTTP server evidence found (e.g. CLI scripts like `tsx watch src/index.ts`)
  return {
    isWebServer: false,
    confidence: "none",
    displayName: "Node.js",
    evidence,
    shortReason: "No HTTP server detected",
    reason: `This Node.js project has a ${scriptKindLabel} script, but no recognizable HTTP server was detected. Live preview requires an HTTP application.`,
  };
}

function unsupported(
  runtime: "node" | "python" | "none",
  reason: string,
  extra?: {
    confidence?: PreviewDetectionConfidence;
    evidence?: string[];
    shortReason?: string | null;
  }
): PreviewFrameworkDetection {
  return {
    supported: false,
    runtime,
    framework: runtime === "python" ? "python" : runtime === "node" ? "node" : "unknown",
    displayName:
      runtime === "python"
        ? "Python"
        : runtime === "node"
          ? "Node.js"
          : "Unknown",
    command: null,
    args: [],
    scriptName: null,
    defaultPort: 3000,
    portRangeEnd: 3099,
    readinessPatterns: [],
    usesPortEnv: false,
    reason,
    confidence: extra?.confidence ?? "none",
    evidence: extra?.evidence ?? [],
    shortReason: extra?.shortReason ?? null,
  };
}

/**
 * Detects whether a project has a recognized, safely launchable development server.
 *
 * Rules:
 * - Next.js: `npm run dev -- --hostname 127.0.0.1 --port <port>` (default 3000)
 * - React + Vite: `npm run dev -- --host 127.0.0.1 --port <port> --strictPort` (default 5173)
 * - Node.js: ONLY when a valid `dev` or `start` script exists AND static evidence
 *   confirms a recognizable HTTP server (Express, Fastify, Hono, Koa, native HTTP, etc.).
 *   CLI-only scripts (such as `tsx watch src/index.ts` without a server) are rejected.
 * - Python: ONLY when a recognized web framework (`fastapi`+`uvicorn`, `flask`, `django`)
 *   and valid entrypoint are detected. Never invents startup commands for generic Python projects.
 */
export function detectPreviewFramework(
  files: ManifestFileInput[],
  hints?: { framework?: string | null; primaryLanguage?: string | null }
): PreviewFrameworkDetection {
  const normalizedFiles = files.map((f) => ({
    path: normalizePath(f.path),
    content: f.content,
  }));
  const fileSet = new Set(normalizedFiles.map((f) => f.path.toLowerCase()));

  const pkg = inspectPackageManifest(normalizedFiles);
  if (pkg.exists) {
    if (!pkg.valid) {
      return unsupported("node", pkg.error ?? "Invalid package.json manifest.");
    }

    const scripts = pkg.scripts;
    const hasDevScript = typeof scripts.dev === "string" && scripts.dev.trim().length > 0;
    const hasStartScript =
      typeof scripts.start === "string" && scripts.start.trim().length > 0;

    // 1. Next.js
    const isNext =
      hasDependency(pkg.dependencies, pkg.devDependencies, "next") ||
      (hasDevScript && /\bnext\s+dev\b/i.test(scripts.dev)) ||
      (hints?.framework?.toLowerCase().includes("next") ?? false);

    if (isNext) {
      if (!hasDevScript) {
        return unsupported(
          "node",
          'Next.js project detected, but package.json is missing a "dev" script.'
        );
      }
      return {
        supported: true,
        runtime: "node",
        framework: "nextjs",
        displayName: "Next.js",
        command: "npm",
        args: ["run", "dev", "--", "--hostname", PREVIEW_HOST, "--port", "{PORT}"],
        scriptName: "dev",
        defaultPort: 3000,
        portRangeEnd: 3099,
        readinessPatterns: ["ready in", "local:", "started server on"],
        usesPortEnv: true,
        reason: null,
        confidence: "high",
        evidence: ["framework:nextjs"],
        shortReason: null,
      };
    }

    // 2. React + Vite (or Vite app)
    const isVite =
      hasDependency(pkg.dependencies, pkg.devDependencies, "vite") ||
      (hasDevScript && /\bvite\b/i.test(scripts.dev)) ||
      (hints?.framework?.toLowerCase().includes("vite") ?? false);

    if (isVite) {
      if (!hasDevScript) {
        return unsupported(
          "node",
          'Vite project detected, but package.json is missing a "dev" script.'
        );
      }
      return {
        supported: true,
        runtime: "node",
        framework: "vite",
        displayName: "React + Vite",
        command: "npm",
        args: [
          "run",
          "dev",
          "--",
          "--host",
          PREVIEW_HOST,
          "--port",
          "{PORT}",
          "--strictPort",
        ],
        scriptName: "dev",
        defaultPort: 5173,
        portRangeEnd: 5272,
        readinessPatterns: ["local:", "ready in", "vite v"],
        usesPortEnv: false,
        reason: null,
        confidence: "high",
        evidence: ["framework:vite"],
        shortReason: null,
      };
    }

    // 3. Generic Node.js — require a valid dev/start script AND HTTP server evidence
    if (hasDevScript || hasStartScript) {
      const scriptName: "dev" | "start" = hasDevScript ? "dev" : "start";
      const scriptBody = scripts[scriptName].trim();
      // Reject clearly non-server scripts like echo/exit/test stubs
      if (
        /\bno test specified\b/i.test(scriptBody) ||
        NON_SERVER_SCRIPT_RE.test(scriptBody)
      ) {
        return unsupported(
          "node",
          `This Node.js project has a ${hasDevScript ? "development" : `"${scriptName}"`} script, but no recognizable HTTP server was detected. Live preview requires an HTTP application.`,
          {
            confidence: "none",
            evidence: [`non-server-script:${scriptName}`],
            shortReason: "No HTTP server detected",
          }
        );
      }

      const analysis = analyzeNodeWebServer(
        normalizedFiles,
        pkg.dependencies,
        pkg.devDependencies,
        scriptName,
        scriptBody,
        hasDevScript,
        hints
      );

      if (!analysis.isWebServer) {
        return unsupported(
          "node",
          analysis.reason ??
            "This Node.js project has a development script, but no recognizable HTTP server was detected. Live preview requires an HTTP application.",
          {
            confidence: analysis.confidence,
            evidence: analysis.evidence,
            shortReason: analysis.shortReason ?? "No HTTP server detected",
          }
        );
      }

      return {
        supported: true,
        runtime: "node",
        framework: "node",
        displayName: analysis.displayName,
        command: "npm",
        args: ["run", scriptName],
        scriptName,
        defaultPort: 3000,
        portRangeEnd: 3099,
        readinessPatterns: [
          "listening on",
          "server running",
          "started on",
          "ready",
          "http://",
        ],
        usesPortEnv: true,
        reason: null,
        confidence: analysis.confidence,
        evidence: analysis.evidence,
        shortReason: null,
      };
    }

    return unsupported(
      "node",
      'This Node.js project does not define a "dev" or "start" script in package.json, so no development server can be started automatically.',
      {
        confidence: "none",
        evidence: ["missing-script:dev,start"],
        shortReason: "No startup script found",
      }
    );
  }

  // 4. Python — ONLY when a recognized web framework AND valid entrypoint exist
  const py = inspectPythonManifest(normalizedFiles);
  if (py.exists) {
    if (!py.valid) {
      return unsupported("python", py.error ?? "Invalid Python project manifest.");
    }

    const allPyDeps = [
      ...py.dependencies,
      ...py.requirementsDependencies,
      ...py.devDependencies,
    ];

    // FastAPI / Starlette via uvicorn
    const hasUvicorn = hasPythonDep(allPyDeps, "uvicorn");
    const hasFastApi = hasPythonDep(allPyDeps, "fastapi");
    if (hasUvicorn || hasFastApi) {
      if (!hasUvicorn) {
        return unsupported(
          "python",
          "FastAPI detected, but uvicorn is not declared in project dependencies."
        );
      }
      const entryModule = fileSet.has("main.py")
        ? "main:app"
        : fileSet.has("app.py")
          ? "app:app"
          : fileSet.has("src/main.py")
            ? "src.main:app"
            : fileSet.has("src/app/main.py")
              ? "src.app.main:app"
              : null;
      if (!entryModule) {
        return unsupported(
          "python",
          "FastAPI/Uvicorn detected, but no recognized entrypoint (main.py, app.py, src/main.py, or src/app/main.py) was found."
        );
      }
      return {
        supported: true,
        runtime: "python",
        framework: "python",
        displayName: "FastAPI (Uvicorn)",
        command: "python",
        args: [
          "-m",
          "uvicorn",
          entryModule,
          "--host",
          PREVIEW_HOST,
          "--port",
          "{PORT}",
        ],
        scriptName: null,
        defaultPort: 8000,
        portRangeEnd: 8099,
        readinessPatterns: ["application startup complete", "uvicorn running on"],
        usesPortEnv: true,
        reason: null,
      };
    }

    // Flask
    if (hasPythonDep(allPyDeps, "flask")) {
      const flaskEntry = fileSet.has("app.py")
        ? "app.py"
        : fileSet.has("main.py")
          ? "main.py"
          : fileSet.has("src/app.py")
            ? "src/app.py"
            : fileSet.has("src/app/main.py")
              ? "src/app/main.py"
              : null;
      if (!flaskEntry) {
        return unsupported(
          "python",
          "Flask detected, but no recognized entrypoint (app.py, main.py, src/app.py, or src/app/main.py) was found."
        );
      }
      return {
        supported: true,
        runtime: "python",
        framework: "python",
        displayName: "Flask",
        command: "python",
        args: [
          "-m",
          "flask",
          "--app",
          flaskEntry,
          "run",
          "--host",
          PREVIEW_HOST,
          "--port",
          "{PORT}",
        ],
        scriptName: null,
        defaultPort: 5000,
        portRangeEnd: 5099,
        readinessPatterns: ["running on http://"],
        usesPortEnv: true,
        reason: null,
      };
    }

    // Django
    if (hasPythonDep(allPyDeps, "django") && fileSet.has("manage.py")) {
      return {
        supported: true,
        runtime: "python",
        framework: "python",
        displayName: "Django",
        command: "python",
        args: [
          "manage.py",
          "runserver",
          `${PREVIEW_HOST}:{PORT}`,
          "--noreload",
        ],
        scriptName: null,
        defaultPort: 8000,
        portRangeEnd: 8099,
        readinessPatterns: ["starting development server at"],
        usesPortEnv: false,
        reason: null,
      };
    }

    return unsupported(
      "python",
      "No recognized Python web framework (FastAPI + Uvicorn, Flask, or Django) was detected. Generic Python projects do not have a live preview server."
    );
  }

  return unsupported(
    "none",
    "No supported project manifest (package.json or recognized Python web app) was found for live preview."
  );
}

/**
 * Replaces the `{PORT}` placeholder inside detected command arguments with the
 * actual allocated loopback port.
 */
export function resolvePreviewCommandArgs(
  args: readonly string[],
  port: number
): string[] {
  return args.map((arg) => arg.replaceAll("{PORT}", String(port)));
}
