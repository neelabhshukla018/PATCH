import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { RuntimeProbeResult } from "@/lib/agent/execution/execution-types";

const PROBE_TIMEOUT_MS = 3_000;

/**
 * Resolves a Windows npm/npx/pnpm/yarn shim to its JS CLI script so we can
 * invoke it cleanly via `process.execPath` with `shell: false` (avoiding
 * Node.js CVE-2024-27980 EINVAL errors on `.cmd` files).
 */
export function resolveShellFreeInvocation(
  command: string,
  args: string[]
): { executable: string; args: string[] } {
  if (process.platform === "win32") {
    const nodeDir = path.dirname(process.execPath);
    if (command === "npm") {
      const npmCli = path.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js");
      if (fs.existsSync(npmCli)) {
        return { executable: process.execPath, args: [npmCli, ...args] };
      }
    }
    if (command === "npx") {
      const npxCli = path.join(nodeDir, "node_modules", "npm", "bin", "npx-cli.js");
      if (fs.existsSync(npxCli)) {
        return { executable: process.execPath, args: [npxCli, ...args] };
      }
    }
    if (command === "node") {
      return { executable: process.execPath, args };
    }
  }
  return { executable: command, args };
}

function probeBinary(
  name: string,
  args: string[]
): Promise<RuntimeProbeResult> {
  return new Promise((resolve) => {
    try {
      const target = resolveShellFreeInvocation(name, args);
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
