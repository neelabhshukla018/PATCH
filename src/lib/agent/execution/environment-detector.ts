import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { RuntimeProbeResult } from "@/lib/agent/execution/execution-types";

const PROBE_TIMEOUT_MS = 3_000;

export interface ShellFreeInvocationResult {
  executable: string;
  args: string[];
  exists: boolean;
  resolutionErrorCode?: "EXECUTABLE_NOT_FOUND" | "UNSUPPORTED_WINDOWS_SHIM";
  resolutionErrorMessage?: string;
}

export interface ResolveInvocationOptions {
  platform?: NodeJS.Platform;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
  existsSync?: (targetPath: string) => boolean;
  pythonVenvDir?: string | null;
}

function searchPathForExecutable(
  command: string,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  existsSync: (targetPath: string) => boolean
): string | null {
  const pathValue = env.PATH ?? env.Path ?? "";
  if (!pathValue) return null;

  const separator = platform === "win32" ? ";" : ":";
  const dirs = pathValue.split(separator).map((d) => d.trim()).filter(Boolean);

  if (platform === "win32") {
    // Prefer native executables over .cmd/.bat shims so shell: false stays safe
    const extensions = [".exe", ".com", ".cmd", ".bat"];
    for (const dir of dirs) {
      for (const ext of extensions) {
        const candidate = path.win32.join(dir, `${command}${ext}`);
        if (existsSync(candidate)) {
          return candidate;
        }
      }
      const exact = path.win32.join(dir, command);
      if (existsSync(exact)) {
        return exact;
      }
    }
    return null;
  }

  for (const dir of dirs) {
    const candidate = path.posix.join(dir, command);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveWindowsNpmScript(
  scriptName: "npm-cli.js" | "npx-cli.js",
  execPath: string,
  env: NodeJS.ProcessEnv,
  existsSync: (targetPath: string) => boolean
): string | null {
  const nodeDir = path.win32.dirname(execPath);
  const candidates: string[] = [
    path.win32.join(nodeDir, "node_modules", "npm", "bin", scriptName),
  ];

  const pathValue = env.PATH ?? env.Path ?? "";
  for (const dir of pathValue.split(";").map((d) => d.trim()).filter(Boolean)) {
    const candidate = path.win32.join(dir, "node_modules", "npm", "bin", scriptName);
    if (!candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Resolves a command to a shell-free executable invocation.
 * On Windows, resolves `npm` and `npx` to their JavaScript CLI entry points
 * (`npm-cli.js` / `npx-cli.js`) invoked via `process.execPath` with `shell: false`,
 * avoiding CVE-2024-27980 EINVAL errors on `.cmd` shims while verifying existence.
 */
export function resolveShellFreeInvocation(
  command: string,
  args: string[],
  options?: ResolveInvocationOptions
): ShellFreeInvocationResult {
  const platform = options?.platform ?? process.platform;
  const execPath = options?.execPath ?? process.execPath;
  const env = options?.env ?? process.env;
  const existsSync = options?.existsSync ?? fs.existsSync;
  const normalizedCommand = command.trim().toLowerCase();

  // Prefer the isolated cached Python virtual environment when supplied.
  if (
    options?.pythonVenvDir &&
    (normalizedCommand === "python" ||
      normalizedCommand === "python3" ||
      normalizedCommand === "pytest")
  ) {
    const venvPython =
      platform === "win32"
        ? path.win32.join(options.pythonVenvDir, "Scripts", "python.exe")
        : path.posix.join(options.pythonVenvDir, "bin", "python");

    if (existsSync(venvPython)) {
      if (normalizedCommand === "pytest") {
        return {
          executable: venvPython,
          args: ["-m", "pytest", ...args],
          exists: true,
        };
      }
      return { executable: venvPython, args, exists: true };
    }

    return {
      executable: venvPython,
      args: normalizedCommand === "pytest" ? ["-m", "pytest", ...args] : args,
      exists: false,
      resolutionErrorCode: "EXECUTABLE_NOT_FOUND",
      resolutionErrorMessage:
        "Isolated Python virtual environment executable is missing or corrupted. Re-install dependencies.",
    };
  }

  if (platform === "win32") {
    if (normalizedCommand === "node") {
      if (!existsSync(execPath)) {
        return {
          executable: execPath,
          args,
          exists: false,
          resolutionErrorCode: "EXECUTABLE_NOT_FOUND",
          resolutionErrorMessage:
            'Node.js runtime executable could not be found on the execution host.',
        };
      }
      return { executable: execPath, args, exists: true };
    }

    if (normalizedCommand === "npm" || normalizedCommand === "npx") {
      const cliScript = normalizedCommand === "npm" ? "npm-cli.js" : "npx-cli.js";
      const cliPath = resolveWindowsNpmScript(cliScript, execPath, env, existsSync);
      if (cliPath && existsSync(execPath)) {
        return { executable: execPath, args: [cliPath, ...args], exists: true };
      }
      return {
        executable: normalizedCommand,
        args,
        exists: false,
        resolutionErrorCode: "EXECUTABLE_NOT_FOUND",
        resolutionErrorMessage: `Unable to locate "${normalizedCommand}" CLI entry point (${cliScript}) on the Windows execution host.`,
      };
    }

    const found = searchPathForExecutable(normalizedCommand, platform, env, existsSync);
    if (!found) {
      return {
        executable: normalizedCommand,
        args,
        exists: false,
        resolutionErrorCode: "EXECUTABLE_NOT_FOUND",
        resolutionErrorMessage: `Executable "${normalizedCommand}" is not installed on the execution host.`,
      };
    }

    const lowerFound = found.toLowerCase();
    if (lowerFound.endsWith(".cmd") || lowerFound.endsWith(".bat")) {
      return {
        executable: found,
        args,
        exists: true,
        resolutionErrorCode: "UNSUPPORTED_WINDOWS_SHIM",
        resolutionErrorMessage: `Executable "${normalizedCommand}" resolves to a Windows batch shim (${path.win32.basename(found)}) which cannot be safely launched with shell: false.`,
      };
    }

    return { executable: found, args, exists: true };
  }

  if (normalizedCommand === "node") {
    return {
      executable: execPath,
      args,
      exists: existsSync(execPath),
      ...(existsSync(execPath)
        ? {}
        : {
            resolutionErrorCode: "EXECUTABLE_NOT_FOUND" as const,
            resolutionErrorMessage:
              "Node.js runtime executable could not be found on the execution host.",
          }),
    };
  }

  const found = searchPathForExecutable(normalizedCommand, platform, env, existsSync);
  if (found) {
    return { executable: found, args, exists: true };
  }

  return {
    executable: normalizedCommand,
    args,
    exists: false,
    resolutionErrorCode: "EXECUTABLE_NOT_FOUND",
    resolutionErrorMessage: `Executable "${normalizedCommand}" is not installed on the execution host.`,
  };
}

function probeBinary(
  name: string,
  args: string[]
): Promise<RuntimeProbeResult> {
  return new Promise((resolve) => {
    try {
      const target = resolveShellFreeInvocation(name, args);
      if (!target.exists || target.resolutionErrorCode) {
        resolve({ name, available: false, version: null });
        return;
      }
      execFile(
        target.executable,
        target.args,
        {
          timeout: PROBE_TIMEOUT_MS,
          windowsHide: true,
          shell: false,
        },
        (error, stdout, stderr) => {
          if (error) {
            resolve({ name, available: false, version: null });
            return;
          }
          const combined = `${stdout ?? ""}\n${stderr ?? ""}`.trim();
          const firstLine = combined.split(/\r?\n/)[0]?.trim() || null;
          resolve({
            name,
            available: true,
            version: firstLine ? firstLine.slice(0, 80) : null,
          });
        }
      );
    } catch {
      resolve({ name, available: false, version: null });
    }
  });
}

let cachedProbes: { timestamp: number; results: RuntimeProbeResult[] } | null = null;
const PROBE_CACHE_TTL_MS = 60_000;

/**
 * Safely probes genuinely available runtimes on the execution host.
 * Caches results briefly to avoid spawning version checks on every panel render.
 */
export async function detectHostRuntimes(): Promise<RuntimeProbeResult[]> {
  const now = Date.now();
  if (cachedProbes && now - cachedProbes.timestamp < PROBE_CACHE_TTL_MS) {
    return cachedProbes.results;
  }

  const results = await Promise.all([
    probeBinary("node", ["--version"]),
    probeBinary("npm", ["--version"]),
    probeBinary("git", ["--version"]),
    probeBinary("python", ["--version"]),
    probeBinary("python3", ["--version"]),
  ]);

  cachedProbes = { timestamp: now, results };
  return results;
}

/**
 * Returns the detected host Python version string (e.g. "Python 3.13.5"), or null if unavailable.
 */
export async function getDetectedPythonVersion(): Promise<string | null> {
  const runtimes = await detectHostRuntimes();
  const py =
    runtimes.find((r) => r.name === "python" && r.available) ??
    runtimes.find((r) => r.name === "python3" && r.available);
  return py?.version ?? null;
}

/**
 * Extracts script names from a project's `package.json` content safely.
 */
export function extractPackageJsonScripts(packageJsonContent?: string | null): string[] {
  if (!packageJsonContent) return [];
  try {
    const parsed = JSON.parse(packageJsonContent) as { scripts?: unknown };
    if (!parsed || typeof parsed.scripts !== "object" || parsed.scripts === null) {
      return [];
    }
    return Object.keys(parsed.scripts as Record<string, unknown>).slice(0, 40);
  } catch {
    return [];
  }
}
