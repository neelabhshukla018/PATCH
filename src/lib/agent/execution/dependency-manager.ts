import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ProjectExecutionReadiness } from "@/lib/agent/execution/execution-types";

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
  manager: "npm" | "pnpm" | "yarn" | null;
  supported: boolean;
  hasLockfile: boolean;
  lockfileName: string | null;
  unsupportedReason: string | null;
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
      fs.stat(nodeModulesDir),
      fs.readFile(metaPath, "utf8"),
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
 * Evaluates full Created Project execution readiness from authoritative DB files
 * and cached tree metadata without fabricating any missing files.
 */
export async function evaluateProjectReadiness(input: {
  files: ManifestFileInput[];
  treeFileCount: number;
  packageManagerHint?: string | null;
  frameworkHint?: string | null;
}): Promise<ProjectExecutionReadiness> {
  const persistedFileCount = input.files.length;
  const manifest = inspectPackageManifest(input.files);
  const pm = detectPackageManagerFromFiles(input.files, input.packageManagerHint);
  const cacheKey = manifest.valid ? computeDependencyCacheKey(input.files) : null;
  const dependenciesInstalled =
    manifest.declaredDependencyCount === 0
      ? true
      : await isDependencyCacheReady(cacheKey);

  const expectsNodeManifest =
    Boolean(pm.manager === "npm" || pm.manager === "pnpm" || pm.manager === "yarn") ||
    /next|react|node|vite|express/i.test(input.frameworkHint ?? "");

  if (persistedFileCount === 0 && input.treeFileCount > 0) {
    return {
      status: "not_initialized",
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
      writesPersisted: false,
      message: `Project has ${input.treeFileCount} entries in its file tree, but 0 files are persisted in database storage. Re-create the project or save its files before executing commands.`,
    };
  }

  if (persistedFileCount === 0) {
    return {
      status: "not_initialized",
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
      writesPersisted: false,
      message: "Project has no persisted files yet.",
    };
  }

  if (expectsNodeManifest && !manifest.exists) {
    return {
      status: "missing_package_json",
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
      writesPersisted: false,
      message: `package.json is missing from the project's persisted files (${persistedFileCount} files persisted). Create a valid package.json before running npm commands.`,
    };
  }

  if (manifest.exists && !manifest.valid) {
    return {
      status: "invalid_package_json",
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
      writesPersisted: false,
      message: manifest.error || "package.json is invalid JSON.",
    };
  }

  if (!expectsNodeManifest && !manifest.exists) {
    return {
      status: "no_manifest_needed",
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
      writesPersisted: false,
      message: "Project files are persisted and ready for supported commands.",
    };
  }

  if (manifest.declaredDependencyCount > 0 && !dependenciesInstalled) {
    return {
      status: "dependencies_not_installed",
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
      writesPersisted: false,
      message: `${manifest.declaredDependencyCount} dependencies declared in package.json, but node_modules is not cached yet. Run "npm install" (requires approval) before building or linting.`,
    };
  }

  return {
    status: "ready",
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
    writesPersisted: false,
    message:
      manifest.declaredDependencyCount > 0
        ? `Project initialized and ${manifest.declaredDependencyCount} dependencies are cached for execution.`
        : "Project initialized and ready for execution.",
  };
}
