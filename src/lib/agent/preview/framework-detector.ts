import {
  inspectPackageManifest,
  inspectPythonManifest,
  type ManifestFileInput,
} from "@/lib/agent/execution/dependency-manager";
import {
  PREVIEW_HOST,
  type PreviewFrameworkDetection,
} from "@/lib/agent/preview/preview-types";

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

function unsupported(
  runtime: "node" | "python" | "none",
  reason: string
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
  };
}

/**
 * Detects whether a project has a recognized, safely launchable development server.
 *
 * Rules:
 * - Next.js: `npm run dev -- --hostname 127.0.0.1 --port <port>` (default 3000)
 * - React + Vite: `npm run dev -- --host 127.0.0.1 --port <port> --strictPort` (default 5173)
 * - Node.js: ONLY when a valid `dev` or `start` script exists in `package.json`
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
      };
    }

    // 3. Generic Node.js — ONLY if a valid dev or start script is explicitly defined
    if (hasDevScript || hasStartScript) {
      const scriptName = hasDevScript ? "dev" : "start";
      const scriptBody = scripts[scriptName].toLowerCase();
      // Reject clearly non-server scripts like echo/exit stubs
      if (/\bno test specified\b/.test(scriptBody) || /^echo\b/.test(scriptBody.trim())) {
        return unsupported(
          "node",
          `The "${scriptName}" script does not appear to start a web server.`
        );
      }
      return {
        supported: true,
        runtime: "node",
        framework: "node",
        displayName: "Node.js",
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
      };
    }

    return unsupported(
      "node",
      'This Node.js project does not define a "dev" or "start" script in package.json, so no development server can be started automatically.'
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
