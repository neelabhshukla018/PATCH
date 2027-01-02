import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type {
  ProjectDetectedRuntime,
  ProjectExecutionReadiness,
} from "@/lib/agent/execution/execution-types";

export interface ManifestFileInput {
  path: string;
  content: string;
}

export interface ParsedPackageManifest {
  exists: boolean;
  valid: boolean;
  error: string | null;
  name: string | null;
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  declaredDependencyCount: number;
}

export interface DetectedPackageManager {
  manager: "npm" | "pnpm" | "yarn" | "pip" | null;
  supported: boolean;
  hasLockfile: boolean;
  lockfileName: string | null;
  unsupportedReason: string | null;
}

export interface ParsedRequirementsTxt {
  exists: boolean;
  valid: boolean;
  error: string | null;
  dependencies: string[];
  constraints: string[];
  options: string[];
}

export interface ParsedPyprojectToml {
  exists: boolean;
  valid: boolean;
  error: string | null;
  name: string | null;
  requiresPython: string | null;
  dependencies: string[];
  optionalDependencies: Record<string, string[]>;
  hasBuildSystem: boolean;
}

export interface ParsedPythonManifest {
  exists: boolean;
  valid: boolean;
  error: string | null;
  manifestType: "pyproject.toml" | "requirements.txt" | "both" | null;
  name: string | null;
  requiresPython: string | null;
  dependencies: string[];
  optionalDependencies: Record<string, string[]>;
  devDependencies: string[];
  selectedExtras: string[];
  requirementsDependencies: string[];
  requirementsConstraints: string[];
  declaredDependencyCount: number;
  recommendedInstallArgs: string[] | null;
  recommendedInstallCommand: string | null;
}

export interface DetectedProjectRuntimes {
  hasNode: boolean;
  hasPython: boolean;
  mode: ProjectDetectedRuntime;
}

const DEP_CACHE_DIR_NAME = "patch-dep-cache";
const DEP_META_FILENAME = ".patch-deps-meta.json";
const DEP_LOCK_FILENAME = ".patch-cache.lock";
const DEP_LOCK_STALE_MS = 10 * 60 * 1000; // 10 minutes
const DEP_LOCK_WAIT_MS = 30 * 1000; // 30s wait for competing writer

const inProcessCacheLocks = new Map<string, Promise<void>>();

export interface DependencyVerificationResult {
  ok: boolean;
  totalRequired: number;
  verifiedCount: number;
  missingPackages: string[];
  reason: string | null;
}

/**
 * Serializes cache writes for the same cacheKey both in-process and across
 * separate Node.js processes via an exclusive lockfile.
 */
async function withDependencyCacheLock<T>(
  cacheKey: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = inProcessCacheLocks.get(cacheKey) ?? Promise.resolve();
  let releaseInProcess!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseInProcess = resolve;
  });
  const chained = previous.then(() => current);
  inProcessCacheLocks.set(cacheKey, chained);

  await previous;

  const { cacheDir } = await getDependencyCachePaths(cacheKey);
  await fs.mkdir(cacheDir, { recursive: true, mode: 0o700 });
  const lockPath = path.join(cacheDir, DEP_LOCK_FILENAME);
  let acquiredFileLock = false;
  const deadline = Date.now() + DEP_LOCK_WAIT_MS;

  try {
    while (!acquiredFileLock) {
      try {
        const handle = await fs.open(lockPath, "wx", 0o600);
        await handle.writeFile(
          JSON.stringify({ pid: process.pid, createdAt: Date.now() }),
          "utf8"
        );
        await handle.close();
        acquiredFileLock = true;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== "EEXIST") throw err;

        // Recover stale lockfiles left behind by a crashed process
        try {
          const stat = await fs.stat(lockPath);
          if (Date.now() - stat.mtimeMs > DEP_LOCK_STALE_MS) {
            await fs.rm(lockPath, { force: true });
            continue;
          }
        } catch {
          continue;
        }

        if (Date.now() >= deadline) {
          throw new Error(
            "Timed out waiting for concurrent dependency cache operation."
          );
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }

    return await fn();
  } finally {
    if (acquiredFileLock) {
      await fs.rm(lockPath, { force: true }).catch(() => undefined);
    }
    releaseInProcess();
    if (inProcessCacheLocks.get(cacheKey) === chained) {
      inProcessCacheLocks.delete(cacheKey);
    }
  }
}

function getPackageNodeModulesPath(nodeModulesDir: string, pkgName: string): string {
  return path.join(nodeModulesDir, ...pkgName.split("/"));
}

/**
 * Verifies that `node_modules` exists in the workspace and contains every
 * required package declared in `dependencies` and `devDependencies`.
 */
export async function verifyWorkspaceDependencies(
  workspaceRoot: string,
  manifest: Pick<ParsedPackageManifest, "dependencies" | "devDependencies">
): Promise<DependencyVerificationResult> {
  const nodeModulesDir = path.join(workspaceRoot, "node_modules");
  const requiredPackages = Array.from(
    new Set([
      ...Object.keys(manifest.dependencies),
      ...Object.keys(manifest.devDependencies),
    ])
  ).sort();

  let nmStat;
  try {
    nmStat = await fs.stat(nodeModulesDir);
  } catch {
    if (requiredPackages.length === 0) {
      return {
        ok: true,
        totalRequired: 0,
        verifiedCount: 0,
        missingPackages: [],
        reason: null,
      };
    }
    return {
      ok: false,
      totalRequired: requiredPackages.length,
      verifiedCount: 0,
      missingPackages: requiredPackages,
      reason: "node_modules directory was not created during installation.",
    };
  }

  if (!nmStat.isDirectory()) {
    return {
      ok: false,
      totalRequired: requiredPackages.length,
      verifiedCount: 0,
      missingPackages: requiredPackages,
      reason: "node_modules exists but is not a valid directory.",
    };
  }

  const missingPackages: string[] = [];
  for (const pkgName of requiredPackages) {
    const pkgDir = getPackageNodeModulesPath(nodeModulesDir, pkgName);
    try {
      const stat = await fs.stat(pkgDir);
      if (!stat.isDirectory()) {
        missingPackages.push(pkgName);
      }
    } catch {
      missingPackages.push(pkgName);
    }
  }

  const verifiedCount = requiredPackages.length - missingPackages.length;
  if (missingPackages.length > 0) {
    const sample = missingPackages.slice(0, 5).join(", ");
    const suffix =
      missingPackages.length > 5
        ? ` and ${missingPackages.length - 5} more`
        : "";
    return {
      ok: false,
      totalRequired: requiredPackages.length,
      verifiedCount,
      missingPackages,
      reason: `Missing required packages after installation: ${sample}${suffix}.`,
    };
  }

  return {
    ok: true,
    totalRequired: requiredPackages.length,
    verifiedCount,
    missingPackages: [],
    reason: null,
  };
}

function normalizeFilePath(filePath: string): string {
  return filePath.replace(/\\/g, "/").replace(/^\.\//, "");
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string") out[k] = v;
  }
  return out;
}

/**
 * Finds and validates root `package.json` from a list of persisted project files.
 */
export function inspectPackageManifest(
  files: ManifestFileInput[]
): ParsedPackageManifest {
  const pkgFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "package.json"
  );
  if (!pkgFile) {
    return {
      exists: false,
      valid: false,
      error: "package.json is missing from the project's persisted files.",
      name: null,
      scripts: {},
      dependencies: {},
      devDependencies: {},
      optionalDependencies: {},
      declaredDependencyCount: 0,
    };
  }

  try {
    const parsed = JSON.parse(pkgFile.content) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        exists: true,
        valid: false,
        error: "package.json must contain a valid JSON object.",
        name: null,
        scripts: {},
        dependencies: {},
        devDependencies: {},
        optionalDependencies: {},
        declaredDependencyCount: 0,
      };
    }

    const scripts = asStringRecord(parsed.scripts);
    const dependencies = asStringRecord(parsed.dependencies);
    const devDependencies = asStringRecord(parsed.devDependencies);
    const optionalDependencies = asStringRecord(parsed.optionalDependencies);
    const declaredDependencyCount =
      Object.keys(dependencies).length +
      Object.keys(devDependencies).length +
      Object.keys(optionalDependencies).length;

    return {
      exists: true,
      valid: true,
      error: null,
      name: typeof parsed.name === "string" ? parsed.name : null,
      scripts,
      dependencies,
      devDependencies,
      optionalDependencies,
      declaredDependencyCount,
    };
  } catch (err) {
    return {
      exists: true,
      valid: false,
      error: `package.json could not be parsed as JSON: ${
        err instanceof Error ? err.message : "invalid syntax"
      }`,
      name: null,
      scripts: {},
      dependencies: {},
      devDependencies: {},
      optionalDependencies: {},
      declaredDependencyCount: 0,
    };
  }
}

/**
 * Detects the package manager strictly from root lockfiles and `package.json`.
 * Only `npm` is currently verified and supported in isolated execution.
 */
export function detectPackageManagerFromFiles(
  files: ManifestFileInput[],
  fallbackHint?: string | null
): DetectedPackageManager {
  const rootFiles = new Set(
    files
      .map((f) => normalizeFilePath(f.path))
      .filter((p) => !p.includes("/"))
      .map((p) => p.toLowerCase())
  );

  if (rootFiles.has("pnpm-lock.yaml")) {
    return {
      manager: "pnpm",
      supported: false,
      hasLockfile: true,
      lockfileName: "pnpm-lock.yaml",
      unsupportedReason:
        "pnpm lockfile detected, but only npm is currently supported in PATCH isolated execution.",
    };
  }

  if (rootFiles.has("yarn.lock")) {
    return {
      manager: "yarn",
      supported: false,
      hasLockfile: true,
      lockfileName: "yarn.lock",
      unsupportedReason:
        "yarn lockfile detected, but only npm is currently supported in PATCH isolated execution.",
    };
  }

  if (rootFiles.has("package-lock.json") || rootFiles.has("npm-shrinkwrap.json")) {
    return {
      manager: "npm",
      supported: true,
      hasLockfile: true,
      lockfileName: rootFiles.has("package-lock.json")
        ? "package-lock.json"
        : "npm-shrinkwrap.json",
      unsupportedReason: null,
    };
  }

  if (rootFiles.has("package.json")) {
    return {
      manager: "npm",
      supported: true,
      hasLockfile: false,
      lockfileName: null,
      unsupportedReason: null,
    };
  }

  const normalizedHint = fallbackHint?.trim().toLowerCase();
  if (normalizedHint === "npm") {
    return {
      manager: "npm",
      supported: true,
      hasLockfile: false,
      lockfileName: null,
      unsupportedReason: null,
    };
  }
  if (normalizedHint === "pnpm" || normalizedHint === "yarn") {
    return {
      manager: normalizedHint,
      supported: false,
      hasLockfile: false,
      lockfileName: null,
      unsupportedReason: `Only npm is currently supported for isolated dependency installation (project uses ${normalizedHint}).`,
    };
  }

  return {
    manager: null,
    supported: false,
    hasLockfile: false,
    lockfileName: null,
    unsupportedReason: null,
  };
}

/**
 * Computes a deterministic cache key for dependency installation based on
 * declared dependency maps, lockfile content, and Node.js major version.
 * Different dependency configurations NEVER share the same cache entry.
 */
export function computeDependencyCacheKey(
  files: ManifestFileInput[]
): string | null {
  const manifest = inspectPackageManifest(files);
  if (!manifest.exists || !manifest.valid) {
    return null;
  }

  const lockFile = files.find((f) => {
    const p = normalizeFilePath(f.path).toLowerCase();
    return p === "package-lock.json" || p === "npm-shrinkwrap.json";
  });

  const nodeMajor = process.versions.node.split(".")[0] || "0";
  const canonicalPayload = JSON.stringify({
    nodeMajor,
    platform: process.platform,
    arch: process.arch,
    dependencies: sortRecordKeys(manifest.dependencies),
    devDependencies: sortRecordKeys(manifest.devDependencies),
    optionalDependencies: sortRecordKeys(manifest.optionalDependencies),
    lockHash: lockFile
      ? crypto.createHash("sha256").update(lockFile.content).digest("hex")
      : null,
  });

  return crypto
    .createHash("sha256")
    .update(canonicalPayload)
    .digest("hex")
    .slice(0, 24);
}

function sortRecordKeys(rec: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(rec).sort()) {
    out[key] = rec[key];
  }
  return out;
}

/**
 * Returns the validated isolated dependency cache path outside PATCH's repo.
 */
export async function getDependencyCachePaths(cacheKey: string): Promise<{
  cacheRoot: string;
  cacheDir: string;
  nodeModulesDir: string;
  metaPath: string;
}> {
  if (!/^[a-f0-9]{24}$/.test(cacheKey)) {
    throw new Error("Invalid dependency cache key.");
  }
  const baseTmp = await fs.realpath(os.tmpdir());
  const cacheRoot = path.join(baseTmp, DEP_CACHE_DIR_NAME);
  const cacheDir = path.join(cacheRoot, cacheKey);
  const nodeModulesDir = path.join(cacheDir, "node_modules");
  const metaPath = path.join(cacheDir, DEP_META_FILENAME);

  const rootWithSep = cacheRoot.endsWith(path.sep)
    ? cacheRoot
    : `${cacheRoot}${path.sep}`;
  if (!path.resolve(cacheDir).startsWith(rootWithSep)) {
    throw new Error("Dependency cache path escaped cache root.");
  }

  return { cacheRoot, cacheDir, nodeModulesDir, metaPath };
}

/**
 * Checks whether a verified reusable `node_modules` exists for the cache key.
 * Validates metadata against current Node major version, platform, and architecture.
 */
export async function isDependencyCacheReady(
  cacheKey: string | null
): Promise<boolean> {
  if (!cacheKey) return false;
  try {
    const { nodeModulesDir, metaPath } = await getDependencyCachePaths(cacheKey);
    const [nmStat, rawMeta] = await Promise.all([
      fs.stat(/*turbopackIgnore: true*/ nodeModulesDir),
      fs.readFile(/*turbopackIgnore: true*/ metaPath, "utf8"),
    ]);
    if (!nmStat.isDirectory()) return false;
    const meta = JSON.parse(rawMeta) as {
      cacheKey?: string;
      status?: string;
      nodeVersion?: string;
      platform?: string;
      arch?: string;
    };
    if (meta.cacheKey !== cacheKey || meta.status !== "installed") {
      return false;
    }
    const currentNodeMajor = process.versions.node.split(".")[0] || "0";
    if (
      typeof meta.nodeVersion === "string" &&
      meta.nodeVersion.split(".")[0] !== currentNodeMajor
    ) {
      return false;
    }
    if (meta.platform && meta.platform !== process.platform) {
      return false;
    }
    if (meta.arch && meta.arch !== process.arch) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Materializes a cached `node_modules` directory into `targetDir` as a REAL
 * directory tree backed by hardlinks (falling back to file copy when hardlinks
 * are unsupported, e.g. cross-device `EXDEV` or `EMLINK`).
 *
 * Why NOT a Windows directory junction / symlink?
 * Next.js 16 Turbopack enforces a strict filesystem-root boundary at the
 * temporary workspace root and refuses to resolve `node_modules` when its
 * realpath points outside `patch-exec-<uuid>` (e.g. into `patch-dep-cache`).
 * Real directories + hardlinks keep zero extra disk overhead on NTFS/POSIX
 * while ensuring every resolved path stays strictly inside `workspaceRoot`.
 */
async function materializeNodeModulesTree(
  sourceDir: string,
  targetDir: string
): Promise<void> {
  await fs.mkdir(targetDir, { recursive: true, mode: 0o700 });
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });

  // Process entries in bounded batches to avoid exhausting file descriptors
  // on Windows when materializing large dependency trees.
  const BATCH_SIZE = 32;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (entry) => {
        const srcPath = path.join(sourceDir, entry.name);
        const dstPath = path.join(targetDir, entry.name);

        if (entry.isDirectory()) {
          await materializeNodeModulesTree(srcPath, dstPath);
          return;
        }

        if (entry.isSymbolicLink()) {
          try {
            const rawTarget = await fs.readlink(srcPath);
            // Resolve symlinks inside node_modules safely; never preserve
            // broken links that escape the cache directory.
            await fs.symlink(rawTarget, dstPath);
          } catch {
            await fs.copyFile(srcPath, dstPath).catch(() => undefined);
          }
          return;
        }

        try {
          await fs.link(srcPath, dstPath);
        } catch (err) {
          const code = (err as NodeJS.ErrnoException)?.code;
          if (
            code === "EXDEV" ||
            code === "EPERM" ||
            code === "EACCES" ||
            code === "EMLINK" ||
            code === "ENOSYS"
          ) {
            await fs.copyFile(srcPath, dstPath);
          } else {
            throw err;
          }
        }
      })
    );
  }
}

/**
 * Materializes verified cached `node_modules` into an isolated workspace as a
 * real directory tree backed by hardlinks (with copy fallback).
 * Ensures Next.js Turbopack and other bundlers resolve all packages strictly
 * inside `workspaceRoot`, while keeping the shared cache isolated and intact.
 * Never copies or references PATCH's own repository `node_modules`.
 */
export async function linkCachedNodeModules(
  workspaceRoot: string,
  cacheKey: string
): Promise<boolean> {
  const ready = await isDependencyCacheReady(cacheKey);
  if (!ready) return false;

  const { nodeModulesDir } = await getDependencyCachePaths(cacheKey);
  const targetDir = path.join(workspaceRoot, "node_modules");

  try {
    await fs.lstat(targetDir);
    return true;
  } catch {
    // target does not exist yet
  }

  try {
    await materializeNodeModulesTree(nodeModulesDir, targetDir);
    return true;
  } catch {
    await fs.rm(targetDir, { recursive: true, force: true }).catch(() => undefined);
    return false;
  }
}

/**
 * Removes ONLY the `node_modules` junction/symlink inside a temporary workspace
 * without deleting the underlying cached `node_modules` directory.
 */
export async function unlinkWorkspaceNodeModules(
  workspaceRoot: string
): Promise<void> {
  const targetLink = path.join(workspaceRoot, "node_modules");
  try {
    const stat = await fs.lstat(targetLink);
    if (stat.isSymbolicLink()) {
      await fs.unlink(targetLink);
    }
  } catch {
    // absent or already removed
  }
}

/**
 * Promotes verified `node_modules` installed inside a temporary workspace into
 * the content-addressed cache directory safely under a per-key lock.
 * Writes into a staging directory first and writes metadata LAST so partial or
 * concurrent writes can never produce a falsely valid cache entry.
 */
export async function saveWorkspaceNodeModulesToCache(
  workspaceRoot: string,
  cacheKey: string,
  metadata?: { installedBy?: string; lockfileUsed?: boolean; verifiedCount?: number }
): Promise<boolean> {
  const sourceNm = path.join(workspaceRoot, "node_modules");
  try {
    const stat = await fs.lstat(sourceNm);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return false;
    }

    return await withDependencyCacheLock(cacheKey, async () => {
      const { cacheDir, nodeModulesDir, metaPath } =
        await getDependencyCachePaths(cacheKey);
      const stagingDir = path.join(
        cacheDir,
        `.staging-${crypto.randomUUID()}`
      );
      const backupDir = path.join(
        cacheDir,
        `.backup-${crypto.randomUUID()}`
      );

      await fs.mkdir(cacheDir, { recursive: true, mode: 0o700 });

      try {
        // Stage the verified node_modules inside cacheDir first
        try {
          await fs.rename(sourceNm, stagingDir);
        } catch {
          await fs.cp(sourceNm, stagingDir, { recursive: true });
        }

        // Invalidate prior metadata before swapping so no reader sees a partial entry
        await fs.rm(metaPath, { force: true }).catch(() => undefined);

        // Move existing node_modules aside if present, then swap staging into place
        let hadBackup = false;
        try {
          await fs.lstat(nodeModulesDir);
          await fs.rename(nodeModulesDir, backupDir);
          hadBackup = true;
        } catch {
          // no existing node_modules
        }

        try {
          await fs.rename(stagingDir, nodeModulesDir);
        } catch (swapErr) {
          if (hadBackup) {
            await fs.rename(backupDir, nodeModulesDir).catch(() => undefined);
          }
          throw swapErr;
        }

        // Write metadata LAST so readers only observe "installed" after swap succeeds
        await fs.writeFile(
          metaPath,
          JSON.stringify(
            {
              cacheKey,
              status: "installed",
              nodeVersion: process.versions.node,
              platform: process.platform,
              arch: process.arch,
              installedAt: new Date().toISOString(),
              ...(metadata ?? {}),
            },
            null,
            2
          ),
          { encoding: "utf8", mode: 0o600 }
        );

        if (hadBackup) {
          await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
        }

        return true;
      } catch {
        await fs.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
        return false;
      }
    });
  } catch {
    return false;
  }
}

/**
 * Strips inline TOML comments outside single/double quoted strings.
 */
function stripTomlComment(line: string): string {
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote === '"') {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
      }
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#") {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Unquotes a single TOML basic ("...") or literal ('...') string.
 */
function parseTomlStringValue(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return null;
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    const inner = trimmed.slice(1, -1);
    return inner.replace(/\\(["\\ntr])/g, (_, ch: string) => {
      switch (ch) {
        case "n":
          return "\n";
        case "t":
          return "\t";
        case "r":
          return "\r";
        default:
          return ch;
      }
    });
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1);
  }
  return null;
}

/**
 * Parses a TOML string array value (e.g. `["pytest>=8.0", 'ruff']`),
 * returning the parsed items and whether the closing bracket was encountered.
 */
function parseTomlStringArray(raw: string): {
  items: string[];
  complete: boolean;
  error: string | null;
} {
  const startIdx = raw.indexOf("[");
  if (startIdx === -1) {
    return { items: [], complete: false, error: "Expected '[' to start array." };
  }
  const items: string[] = [];
  let i = startIdx + 1;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  let token = "";
  let inToken = false;

  while (i < raw.length) {
    const ch = raw[i];
    if (quote === '"') {
      if (escaped) {
        token += ch === "n" ? "\n" : ch === "t" ? "\t" : ch === "r" ? "\r" : ch;
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        quote = null;
        if (inToken) {
          items.push(token.trim());
          token = "";
          inToken = false;
        }
      } else {
        token += ch;
      }
      i += 1;
      continue;
    }
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
        if (inToken) {
          items.push(token.trim());
          token = "";
          inToken = false;
        }
      } else {
        token += ch;
      }
      i += 1;
      continue;
    }
    if (ch === "#") {
      // Skip inline comment until newline
      const nl = raw.indexOf("\n", i);
      if (nl === -1) break;
      i = nl + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      token = "";
      inToken = true;
      i += 1;
      continue;
    }
    if (ch === "]") {
      return { items: items.filter(Boolean), complete: true, error: null };
    }
    if (ch === "," || /\s/.test(ch)) {
      i += 1;
      continue;
    }
    return {
      items: [],
      complete: true,
      error: `Unexpected token in TOML array near "${raw.slice(i, i + 16)}".`,
    };
  }

  return { items, complete: false, error: null };
}

/**
 * Safely parses `pyproject.toml` without executing any Python code.
 * Extracts `[project].name`, `[project].requires-python`,
 * `[project].dependencies`, and `[project.optional-dependencies]`.
 */
export function parsePyprojectToml(content: string): ParsedPyprojectToml {
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  let currentSection = "";
  let name: string | null = null;
  let requiresPython: string | null = null;
  const dependencies: string[] = [];
  const optionalDependencies: Record<string, string[]> = {};
  let hasBuildSystem = false;

  for (let i = 0; i < lines.length; i++) {
    const withoutComment = stripTomlComment(lines[i]).trim();
    if (!withoutComment) continue;

    // Section header `[...]`
    if (withoutComment.startsWith("[") && withoutComment.endsWith("]")) {
      const inner = withoutComment.slice(1, -1).trim();
      if (!inner || inner.includes("[") || inner.includes("]")) {
        return {
          exists: true,
          valid: false,
          error: `Invalid TOML section header at line ${i + 1}: ${withoutComment}`,
          name: null,
          requiresPython: null,
          dependencies: [],
          optionalDependencies: {},
          hasBuildSystem: false,
        };
      }
      currentSection = inner;
      if (currentSection === "build-system") {
        hasBuildSystem = true;
      }
      continue;
    }

    const eqIdx = withoutComment.indexOf("=");
    if (eqIdx === -1) {
      return {
        exists: true,
        valid: false,
        error: `Invalid TOML syntax at line ${i + 1}: expected key = value.`,
        name: null,
        requiresPython: null,
        dependencies: [],
        optionalDependencies: {},
        hasBuildSystem,
      };
    }

    const key = withoutComment.slice(0, eqIdx).trim().replace(/^["']|["']$/g, "");
    let rawVal = withoutComment.slice(eqIdx + 1).trim();

    if (currentSection === "project") {
      if (key === "name") {
        const parsed = parseTomlStringValue(rawVal);
        if (parsed !== null) name = parsed;
      } else if (key === "requires-python") {
        const parsed = parseTomlStringValue(rawVal);
        if (parsed !== null) requiresPython = parsed;
      } else if (key === "dependencies") {
        if (!rawVal.startsWith("[")) {
          return {
            exists: true,
            valid: false,
            error: `[project].dependencies must be an array (line ${i + 1}).`,
            name,
            requiresPython,
            dependencies: [],
            optionalDependencies,
            hasBuildSystem,
          };
        }
        let arrResult = parseTomlStringArray(rawVal);
        while (!arrResult.complete && i + 1 < lines.length) {
          i += 1;
          rawVal += `\n${lines[i]}`;
          arrResult = parseTomlStringArray(rawVal);
        }
        if (!arrResult.complete || arrResult.error) {
          return {
            exists: true,
            valid: false,
            error:
              arrResult.error ??
              `Unterminated [project].dependencies array at line ${i + 1}.`,
            name,
            requiresPython,
            dependencies: [],
            optionalDependencies,
            hasBuildSystem,
          };
        }
        dependencies.push(...arrResult.items);
      }
    } else if (currentSection === "project.optional-dependencies") {
      if (!rawVal.startsWith("[")) {
        return {
          exists: true,
          valid: false,
          error: `[project.optional-dependencies].${key} must be an array (line ${i + 1}).`,
          name,
          requiresPython,
          dependencies,
          optionalDependencies,
          hasBuildSystem,
        };
      }
      let arrResult = parseTomlStringArray(rawVal);
      while (!arrResult.complete && i + 1 < lines.length) {
        i += 1;
        rawVal += `\n${lines[i]}`;
        arrResult = parseTomlStringArray(rawVal);
      }
      if (!arrResult.complete || arrResult.error) {
        return {
          exists: true,
          valid: false,
          error:
            arrResult.error ??
            `Unterminated optional-dependencies.${key} array at line ${i + 1}.`,
          name,
          requiresPython,
          dependencies,
          optionalDependencies,
          hasBuildSystem,
        };
      }
      optionalDependencies[key] = arrResult.items;
    }
  }

  return {
    exists: true,
    valid: true,
    error: null,
    name,
    requiresPython,
    dependencies,
    optionalDependencies,
    hasBuildSystem,
  };
}

/**
 * Safely parses `requirements.txt` without executing any code.
 * Handles comments, blank lines, line continuations, and constraint options.
 */
export function parseRequirementsTxt(content: string): ParsedRequirementsTxt {
  const rawLines = content.replace(/^\uFEFF/, "").split(/\r?\n/);
  const logicalLines: string[] = [];
  let pending = "";

  for (const rawLine of rawLines) {
    const trimmedRight = rawLine.trimEnd();
    if (trimmedRight.endsWith("\\")) {
      pending += trimmedRight.slice(0, -1).trim() + " ";
      continue;
    }
    logicalLines.push((pending + rawLine.trimStart()).trim());
    pending = "";
  }
  if (pending.trim()) {
    logicalLines.push(pending.trim());
  }

  const dependencies: string[] = [];
  const constraints: string[] = [];
  const options: string[] = [];

  for (const rawLine of logicalLines) {
    // Strip inline comments preceded by whitespace (pip requirement rule)
    let line = rawLine;
    const hashMatch = line.match(/(?:^|\s)#/);
    if (hashMatch && hashMatch.index !== undefined) {
      line = line.slice(0, hashMatch.index).trim();
    }
    if (!line) continue;

    if (line.startsWith("-c ") || line.startsWith("--constraint ")) {
      constraints.push(line);
      continue;
    }
    if (line.startsWith("-")) {
      options.push(line);
      continue;
    }
    dependencies.push(line);
  }

  return {
    exists: true,
    valid: true,
    error: null,
    dependencies,
    constraints,
    options,
  };
}

/**
 * Finds and parses root `pyproject.toml` and/or `requirements.txt` from a list
 * of persisted project files. Never executes Python code.
 */
export function inspectPythonManifest(
  files: ManifestFileInput[]
): ParsedPythonManifest {
  const pyprojectFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "pyproject.toml"
  );
  const requirementsFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "requirements.txt"
  );

  if (!pyprojectFile && !requirementsFile) {
    return {
      exists: false,
      valid: false,
      error: null,
      manifestType: null,
      name: null,
      requiresPython: null,
      dependencies: [],
      optionalDependencies: {},
      devDependencies: [],
      selectedExtras: [],
      requirementsDependencies: [],
      requirementsConstraints: [],
      declaredDependencyCount: 0,
      recommendedInstallArgs: null,
      recommendedInstallCommand: null,
    };
  }

  const manifestType: "pyproject.toml" | "requirements.txt" | "both" =
    pyprojectFile && requirementsFile
      ? "both"
      : pyprojectFile
        ? "pyproject.toml"
        : "requirements.txt";

  const parsedPyproject = pyprojectFile
    ? parsePyprojectToml(pyprojectFile.content)
    : null;
  const parsedRequirements = requirementsFile
    ? parseRequirementsTxt(requirementsFile.content)
    : null;

  if (parsedPyproject && !parsedPyproject.valid) {
    return {
      exists: true,
      valid: false,
      error: parsedPyproject.error ?? "pyproject.toml could not be parsed.",
      manifestType,
      name: null,
      requiresPython: null,
      dependencies: [],
      optionalDependencies: {},
      devDependencies: [],
      selectedExtras: [],
      requirementsDependencies: parsedRequirements?.dependencies ?? [],
      requirementsConstraints: parsedRequirements?.constraints ?? [],
      declaredDependencyCount: 0,
      recommendedInstallArgs: null,
      recommendedInstallCommand: null,
    };
  }

  const dependencies = parsedPyproject?.dependencies ?? [];
  const optionalDependencies = parsedPyproject?.optionalDependencies ?? {};
  const devDependencies = optionalDependencies.dev ?? [];
  const selectedExtras = devDependencies.length > 0 ? ["dev"] : [];
  const requirementsDependencies = parsedRequirements?.dependencies ?? [];
  const requirementsConstraints = parsedRequirements?.constraints ?? [];

  const uniquePackages = new Set<string>([
    ...dependencies,
    ...devDependencies,
    ...requirementsDependencies,
  ]);

  let recommendedInstallArgs: string[] | null = null;
  if (pyprojectFile) {
    if (selectedExtras.includes("dev")) {
      recommendedInstallArgs = ["-m", "pip", "install", "-e", ".[dev]"];
    } else {
      recommendedInstallArgs = ["-m", "pip", "install", "-e", "."];
    }
  } else if (requirementsFile) {
    recommendedInstallArgs = ["-m", "pip", "install", "-r", "requirements.txt"];
  }

  const recommendedInstallCommand = recommendedInstallArgs
    ? `python ${recommendedInstallArgs.join(" ")}`
    : null;

  return {
    exists: true,
    valid: true,
    error: null,
    manifestType,
    name: parsedPyproject?.name ?? null,
    requiresPython: parsedPyproject?.requiresPython ?? null,
    dependencies,
    optionalDependencies,
    devDependencies,
    selectedExtras,
    requirementsDependencies,
    requirementsConstraints,
    declaredDependencyCount: uniquePackages.size,
    recommendedInstallArgs,
    recommendedInstallCommand,
  };
}

/**
 * Independently detects Node.js and Python runtimes from root manifest files.
 */
export function detectProjectRuntimes(
  files: ManifestFileInput[]
): DetectedProjectRuntimes {
  const rootFiles = new Set(
    files
      .map((f) => normalizeFilePath(f.path))
      .filter((p) => !p.includes("/"))
      .map((p) => p.toLowerCase())
  );

  const hasNode =
    rootFiles.has("package.json") ||
    rootFiles.has("package-lock.json") ||
    rootFiles.has("pnpm-lock.yaml") ||
    rootFiles.has("yarn.lock");
  const hasPython =
    rootFiles.has("pyproject.toml") || rootFiles.has("requirements.txt");

  if (hasNode && hasPython) {
    return { hasNode: true, hasPython: true, mode: "mixed" };
  }
  if (hasPython) {
    return { hasNode: false, hasPython: true, mode: "python" };
  }
  if (hasNode) {
    return { hasNode: true, hasPython: false, mode: "node" };
  }
  return { hasNode: false, hasPython: false, mode: "none" };
}

/**
 * Extracts `major.minor` from a Python version string (e.g. `"Python 3.13.5"` -> `"3.13"`).
 */
export function extractPythonMajorMinor(
  versionString: string | null | undefined
): string | null {
  if (!versionString) return null;
  const match = versionString.match(/(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}` : null;
}

/**
 * Returns the isolated venv Scripts/bin directory path for the given platform.
 */
export function getVenvScriptsDir(
  venvDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  return platform === "win32"
    ? path.win32.join(venvDir, "Scripts")
    : path.posix.join(venvDir, "bin");
}

/**
 * Returns the isolated venv Python executable path for the given platform.
 */
export function getVenvPythonExecutable(
  venvDir: string,
  platform: NodeJS.Platform = process.platform
): string {
  return platform === "win32"
    ? path.win32.join(venvDir, "Scripts", "python.exe")
    : path.posix.join(venvDir, "bin", "python");
}

/**
 * Computes a deterministic cache key for a Python project's isolated venv.
 * Accounts for manifest contents, requirements/lock contents, Python major.minor,
 * OS platform, architecture, selected extras, and install configuration.
 */
export function computePythonDependencyCacheKey(
  files: ManifestFileInput[],
  options?: {
    pythonVersion?: string | null;
    platform?: NodeJS.Platform;
    arch?: string;
    extras?: string[];
  }
): string | null {
  const manifest = inspectPythonManifest(files);
  if (!manifest.exists || !manifest.valid) {
    return null;
  }

  const pyprojectFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "pyproject.toml"
  );
  const requirementsFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "requirements.txt"
  );
  const constraintsFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "constraints.txt"
  );
  const uvLockFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "uv.lock"
  );
  const poetryLockFile = files.find(
    (f) => normalizeFilePath(f.path).toLowerCase() === "poetry.lock"
  );

  const pythonMajorMinor =
    extractPythonMajorMinor(options?.pythonVersion) ?? "unknown";
  const platform = options?.platform ?? process.platform;
  const arch = options?.arch ?? process.arch;
  const extras = Array.from(
    new Set(options?.extras ?? manifest.selectedExtras)
  ).sort();

  const sha256 = (value: string) =>
    crypto.createHash("sha256").update(value.replace(/\r\n/g, "\n")).digest("hex");

  const canonicalPayload = JSON.stringify({
    runtime: "python",
    pythonMajorMinor,
    platform,
    arch,
    extras,
    installArgs: manifest.recommendedInstallArgs,
    pyprojectHash: pyprojectFile ? sha256(pyprojectFile.content) : null,
    requirementsHash: requirementsFile ? sha256(requirementsFile.content) : null,
    constraintsHash: constraintsFile ? sha256(constraintsFile.content) : null,
    lockHash: uvLockFile
      ? sha256(uvLockFile.content)
      : poetryLockFile
        ? sha256(poetryLockFile.content)
        : null,
  });

  return crypto
    .createHash("sha256")
    .update(canonicalPayload)
    .digest("hex")
    .slice(0, 24);
}

/**
 * Returns the validated isolated Python venv cache paths inside PATCH's shared
 * `patch-dep-cache` root outside the database and repository.
 */
export async function getPythonDependencyCachePaths(
  cacheKey: string,
  platform: NodeJS.Platform = process.platform
): Promise<{
  cacheRoot: string;
  cacheDir: string;
  venvDir: string;
  pythonExecutable: string;
  metaPath: string;
}> {
  const { cacheRoot, cacheDir, metaPath } = await getDependencyCachePaths(cacheKey);
  const venvDir = path.join(cacheDir, "venv");
  const pythonExecutable = getVenvPythonExecutable(venvDir, platform);
  return { cacheRoot, cacheDir, venvDir, pythonExecutable, metaPath };
}

/**
 * Checks whether a verified reusable Python venv exists for the cache key.
 * Rejects incomplete, corrupted, or version/platform-incompatible cache entries.
 */
export async function isPythonDependencyCacheReady(
  cacheKey: string | null,
  options?: {
    pythonVersion?: string | null;
    platform?: NodeJS.Platform;
    arch?: string;
  }
): Promise<boolean> {
  if (!cacheKey) return false;
  const platform = options?.platform ?? process.platform;
  const arch = options?.arch ?? process.arch;
  const expectedMajorMinor = extractPythonMajorMinor(options?.pythonVersion);

  try {
    const { venvDir, pythonExecutable, metaPath } =
      await getPythonDependencyCachePaths(cacheKey, platform);
    const [venvStat, pyStat, cfgStat, rawMeta] = await Promise.all([
      fs.stat(venvDir),
      fs.stat(pythonExecutable),
      fs.stat(path.join(venvDir, "pyvenv.cfg")),
      fs.readFile(metaPath, "utf8"),
    ]);
    if (!venvStat.isDirectory() || !pyStat.isFile() || !cfgStat.isFile()) {
      return false;
    }

    const meta = JSON.parse(rawMeta) as {
      cacheKey?: string;
      runtime?: string;
      status?: string;
      pythonMajorMinor?: string;
      platform?: string;
      arch?: string;
    };

    if (
      meta.cacheKey !== cacheKey ||
      meta.runtime !== "python" ||
      meta.status !== "installed"
    ) {
      return false;
    }
    if (meta.platform && meta.platform !== platform) {
      return false;
    }
    if (meta.arch && meta.arch !== arch) {
      return false;
    }
    if (
      expectedMajorMinor &&
      meta.pythonMajorMinor &&
      meta.pythonMajorMinor !== expectedMajorMinor
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Atomically promotes a verified staging Python virtual environment into the
 * shared content-addressed cache under a per-key lock.
 * Invalidates metadata before swap and writes metadata LAST so partial or
 * concurrent writes can never produce a falsely valid cache entry.
 */
export async function promotePythonVenvToCache(
  stagingVenvDir: string,
  cacheKey: string,
  metadata?: {
    pythonVersion?: string | null;
    extras?: string[];
    installedBy?: string;
    verifiedCount?: number;
    manifestType?: string | null;
  }
): Promise<boolean> {
  try {
    const stat = await fs.lstat(stagingVenvDir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return false;
    }
    const cfgStat = await fs.stat(path.join(stagingVenvDir, "pyvenv.cfg"));
    if (!cfgStat.isFile()) {
      return false;
    }
    const pyExe = getVenvPythonExecutable(stagingVenvDir);
    const pyStat = await fs.stat(pyExe);
    if (!pyStat.isFile()) {
      return false;
    }

    return await withDependencyCacheLock(cacheKey, async () => {
      const { cacheDir, venvDir, metaPath } =
        await getPythonDependencyCachePaths(cacheKey);
      const backupDir = path.join(cacheDir, `.backup-${crypto.randomUUID()}`);

      await fs.mkdir(cacheDir, { recursive: true, mode: 0o700 });
      await fs.rm(metaPath, { force: true }).catch(() => undefined);

      let hadBackup = false;
      try {
        await fs.lstat(venvDir);
        await fs.rename(venvDir, backupDir);
        hadBackup = true;
      } catch {
        // no existing venv
      }

      try {
        try {
          await fs.rename(stagingVenvDir, venvDir);
        } catch {
          await fs.cp(stagingVenvDir, venvDir, { recursive: true });
          await fs.rm(stagingVenvDir, { recursive: true, force: true }).catch(() => undefined);
        }
      } catch (swapErr) {
        if (hadBackup) {
          await fs.rename(backupDir, venvDir).catch(() => undefined);
        }
        throw swapErr;
      }

      const pythonMajorMinor =
        extractPythonMajorMinor(metadata?.pythonVersion) ?? "unknown";

      await fs.writeFile(
        metaPath,
        JSON.stringify(
          {
            cacheKey,
            runtime: "python",
            status: "installed",
            pythonVersion: metadata?.pythonVersion ?? null,
            pythonMajorMinor,
            platform: process.platform,
            arch: process.arch,
            extras: metadata?.extras ?? [],
            installedAt: new Date().toISOString(),
            installedBy: metadata?.installedBy ?? "python -m pip install",
            verifiedCount: metadata?.verifiedCount ?? 0,
            manifestType: metadata?.manifestType ?? null,
          },
          null,
          2
        ),
        { encoding: "utf8", mode: 0o600 }
      );

      if (hadBackup) {
        await fs.rm(backupDir, { recursive: true, force: true }).catch(() => undefined);
      }

      return true;
    });
  } catch {
    return false;
  }
}

/**
 * Removes a corrupted or incomplete Python cache entry safely.
 */
export async function invalidatePythonDependencyCache(
  cacheKey: string
): Promise<void> {
  try {
    await withDependencyCacheLock(cacheKey, async () => {
      const { venvDir, metaPath } = await getPythonDependencyCachePaths(cacheKey);
      await fs.rm(metaPath, { force: true }).catch(() => undefined);
      await fs.rm(venvDir, { recursive: true, force: true }).catch(() => undefined);
    });
  } catch {
    // best effort cleanup
  }
}

/**
 * Evaluates full Created Project execution readiness from authoritative DB files
 * and cached tree metadata without fabricating any missing files.
 * Detects Node.js and Python independently and preserves existing Node.js behavior.
 */
export async function evaluateProjectReadiness(input: {
  files: ManifestFileInput[];
  treeFileCount: number;
  packageManagerHint?: string | null;
  frameworkHint?: string | null;
  pythonVersion?: string | null;
}): Promise<ProjectExecutionReadiness> {
  const persistedFileCount = input.files.length;
  const manifest = inspectPackageManifest(input.files);
  const pm = detectPackageManagerFromFiles(input.files, input.packageManagerHint);
  const cacheKey = manifest.valid ? computeDependencyCacheKey(input.files) : null;
  const dependenciesInstalled =
    manifest.declaredDependencyCount === 0
      ? true
      : await isDependencyCacheReady(cacheKey);

  const runtimes = detectProjectRuntimes(input.files);
  const pythonManifest = inspectPythonManifest(input.files);
  const pythonCacheKey =
    pythonManifest.exists && pythonManifest.valid
      ? computePythonDependencyCacheKey(input.files, {
          pythonVersion: input.pythonVersion,
        })
      : null;
  const pythonDependenciesInstalled =
    !pythonManifest.exists
      ? true
      : pythonManifest.declaredDependencyCount === 0
        ? true
        : await isPythonDependencyCacheReady(pythonCacheKey, {
            pythonVersion: input.pythonVersion,
          });

  const pythonFields = pythonManifest.exists
    ? {
        hasPythonManifest: true,
        pythonManifestType: pythonManifest.manifestType,
        pythonManifestValid: pythonManifest.valid,
        pythonManifestError: pythonManifest.error,
        pythonVersion: input.pythonVersion ?? null,
        pythonDependenciesDeclared: pythonManifest.declaredDependencyCount,
        pythonOptionalDevDependencies: pythonManifest.devDependencies,
        pythonDependenciesInstalled,
        pythonDependencyCacheKey: pythonCacheKey,
        pythonInstallArgs: pythonManifest.recommendedInstallArgs,
        pythonInstallCommand: pythonManifest.recommendedInstallCommand,
      }
    : {
        hasPythonManifest: false,
        pythonManifestType: null,
        pythonManifestValid: null,
        pythonManifestError: null,
        pythonVersion: input.pythonVersion ?? null,
        pythonDependenciesDeclared: 0,
        pythonOptionalDevDependencies: [],
        pythonDependenciesInstalled: false,
        pythonDependencyCacheKey: null,
        pythonInstallArgs: null,
        pythonInstallCommand: null,
      };

  const expectsPython =
    runtimes.hasPython ||
    /python|pytest|django|flask|fastapi/i.test(input.frameworkHint ?? "");

  const expectsNodeManifest =
    Boolean(pm.manager === "npm" || pm.manager === "pnpm" || pm.manager === "yarn") ||
    (!expectsPython &&
      /next|react|node|vite|express/i.test(input.frameworkHint ?? ""));

  if (persistedFileCount === 0 && input.treeFileCount > 0) {
    return {
      status: "not_initialized",
      runtime: runtimes.mode,
      initialized: false,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: false,
      packageJsonValid: null,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: 0,
      dependenciesInstalled: false,
      dependencyCacheKey: null,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: `Project has ${input.treeFileCount} entries in its file tree, but 0 files are persisted in database storage. Re-create the project or save its files before executing commands.`,
    };
  }

  if (persistedFileCount === 0) {
    return {
      status: "not_initialized",
      runtime: runtimes.mode,
      initialized: false,
      persistedFileCount: 0,
      treeFileCount: input.treeFileCount,
      hasPackageJson: false,
      packageJsonValid: null,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: 0,
      dependenciesInstalled: false,
      dependencyCacheKey: null,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: "Project has no persisted files yet.",
    };
  }

  // Python-only project (no package.json)
  if (runtimes.mode === "python" && !manifest.exists) {
    if (!pythonManifest.valid) {
      return {
        status: "invalid_python_manifest",
        runtime: "python",
        initialized: true,
        persistedFileCount,
        treeFileCount: input.treeFileCount,
        hasPackageJson: false,
        packageJsonValid: null,
        packageManager: "pip",
        packageManagerSupported: true,
        hasLockfile: false,
        lockfileName: null,
        dependenciesDeclared: 0,
        dependenciesInstalled: false,
        dependencyCacheKey: null,
        unsupportedPackageManagerReason: null,
        ...pythonFields,
        writesPersisted: false,
        message:
          pythonManifest.error ||
          "Python dependency manifest could not be parsed.",
      };
    }

    if (
      pythonManifest.declaredDependencyCount > 0 &&
      !pythonDependenciesInstalled
    ) {
      const extrasSuffix = pythonManifest.selectedExtras.length
        ? ` (including ${pythonManifest.selectedExtras.join(", ")} extras)`
        : "";
      return {
        status: "dependencies_not_installed",
        runtime: "python",
        initialized: true,
        persistedFileCount,
        treeFileCount: input.treeFileCount,
        hasPackageJson: false,
        packageJsonValid: null,
        packageManager: "pip",
        packageManagerSupported: true,
        hasLockfile: false,
        lockfileName: null,
        dependenciesDeclared: pythonManifest.declaredDependencyCount,
        dependenciesInstalled: false,
        dependencyCacheKey: pythonCacheKey,
        unsupportedPackageManagerReason: null,
        ...pythonFields,
        writesPersisted: false,
        message: `${pythonManifest.declaredDependencyCount} Python ${pythonManifest.declaredDependencyCount === 1 ? "dependency" : "dependencies"} declared in ${pythonManifest.manifestType}${extrasSuffix}, but the isolated virtual environment is not cached yet. Run "${pythonManifest.recommendedInstallCommand}" (requires approval) before running pytest.`,
      };
    }

    return {
      status: "ready",
      runtime: "python",
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: false,
      packageJsonValid: null,
      packageManager: "pip",
      packageManagerSupported: true,
      hasLockfile: false,
      lockfileName: null,
      dependenciesDeclared: pythonManifest.declaredDependencyCount,
      dependenciesInstalled: true,
      dependencyCacheKey: pythonCacheKey,
      unsupportedPackageManagerReason: null,
      ...pythonFields,
      writesPersisted: false,
      message:
        pythonManifest.declaredDependencyCount > 0
          ? `Python project initialized and ${pythonManifest.declaredDependencyCount} ${pythonManifest.declaredDependencyCount === 1 ? "dependency is" : "dependencies are"} cached in an isolated virtual environment.`
          : "Python project initialized and ready for execution.",
    };
  }

  if (expectsNodeManifest && !manifest.exists) {
    return {
      status: "missing_package_json",
      runtime: runtimes.mode,
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: false,
      packageJsonValid: null,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: 0,
      dependenciesInstalled: false,
      dependencyCacheKey: null,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: `package.json is missing from the project's persisted files (${persistedFileCount} files persisted). Create a valid package.json before running npm commands.`,
    };
  }

  if (manifest.exists && !manifest.valid) {
    return {
      status: "invalid_package_json",
      runtime: runtimes.mode,
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: true,
      packageJsonValid: false,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: 0,
      dependenciesInstalled: false,
      dependencyCacheKey: null,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: manifest.error || "package.json is invalid JSON.",
    };
  }

  if (!expectsNodeManifest && !manifest.exists) {
    return {
      status: "no_manifest_needed",
      runtime: runtimes.mode,
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: false,
      packageJsonValid: null,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: 0,
      dependenciesInstalled: true,
      dependencyCacheKey: null,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: "Project files are persisted and ready for supported commands.",
    };
  }

  const nodeMissing =
    manifest.declaredDependencyCount > 0 && !dependenciesInstalled;
  const pythonMissing =
    pythonManifest.exists &&
    pythonManifest.valid &&
    pythonManifest.declaredDependencyCount > 0 &&
    !pythonDependenciesInstalled;

  if (nodeMissing && pythonMissing) {
    return {
      status: "dependencies_not_installed",
      runtime: "mixed",
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: true,
      packageJsonValid: true,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: manifest.declaredDependencyCount,
      dependenciesInstalled: false,
      dependencyCacheKey: cacheKey,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: `${manifest.declaredDependencyCount} npm and ${pythonManifest.declaredDependencyCount} Python dependencies declared, but neither cache is ready yet.`,
    };
  }

  if (nodeMissing) {
    return {
      status: "dependencies_not_installed",
      runtime: runtimes.mode,
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: true,
      packageJsonValid: true,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: manifest.declaredDependencyCount,
      dependenciesInstalled: false,
      dependencyCacheKey: cacheKey,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: `${manifest.declaredDependencyCount} dependencies declared in package.json, but node_modules is not cached yet. Run "npm install" (requires approval) before building or linting.`,
    };
  }

  if (pythonMissing) {
    return {
      status: "dependencies_not_installed",
      runtime: runtimes.mode,
      initialized: true,
      persistedFileCount,
      treeFileCount: input.treeFileCount,
      hasPackageJson: true,
      packageJsonValid: true,
      packageManager: pm.manager,
      packageManagerSupported: pm.supported,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      dependenciesDeclared: manifest.declaredDependencyCount,
      dependenciesInstalled: false,
      dependencyCacheKey: cacheKey,
      unsupportedPackageManagerReason: pm.unsupportedReason,
      ...pythonFields,
      writesPersisted: false,
      message: `Node.js dependencies are ready, but ${pythonManifest.declaredDependencyCount} Python dependencies declared in ${pythonManifest.manifestType} are not cached yet. Run "${pythonManifest.recommendedInstallCommand}" (requires approval).`,
    };
  }

  return {
    status: "ready",
    runtime: runtimes.mode,
    initialized: true,
    persistedFileCount,
    treeFileCount: input.treeFileCount,
    hasPackageJson: true,
    packageJsonValid: true,
    packageManager: pm.manager,
    packageManagerSupported: pm.supported,
    hasLockfile: pm.hasLockfile,
    lockfileName: pm.lockfileName,
    dependenciesDeclared: manifest.declaredDependencyCount,
    dependenciesInstalled,
    dependencyCacheKey: cacheKey,
    unsupportedPackageManagerReason: pm.unsupportedReason,
    ...pythonFields,
    writesPersisted: false,
    message:
      manifest.declaredDependencyCount > 0
        ? pythonManifest.exists && pythonManifest.declaredDependencyCount > 0
          ? `Project initialized; ${manifest.declaredDependencyCount} npm and ${pythonManifest.declaredDependencyCount} Python dependencies are cached for execution.`
          : `Project initialized and ${manifest.declaredDependencyCount} dependencies are cached for execution.`
        : "Project initialized and ready for execution.",
  };
}
