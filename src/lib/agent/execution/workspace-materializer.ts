import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { validateRelativeProjectPath } from "@/lib/agent/tools/security/path-validator";
import { isBlockedSensitivePath } from "@/lib/agent/tools/security/file-security";
import {
  computeDependencyCacheKey,
  computePythonDependencyCacheKey,
  detectPackageManagerFromFiles,
  getPythonDependencyCachePaths,
  inspectPackageManifest,
  inspectPythonManifest,
  isPythonDependencyCacheReady,
  linkCachedNodeModules,
  unlinkWorkspaceNodeModules,
} from "@/lib/agent/execution/dependency-manager";
import {
  ExecutionError,
  MAX_MATERIALIZED_FILES,
  MAX_MATERIALIZED_TOTAL_BYTES,
  type PreparedWorkspace,
} from "@/lib/agent/execution/execution-types";

export interface MaterializableFile {
  path: string;
  content: string;
  size?: number;
}

const TEMP_ROOT_PREFIX = "patch-exec-";

/**
 * Materializes ONLY the required database-backed project files into an isolated
 * temporary directory under `os.tmpdir()`.
 *
 * Security guarantees:
 * - Never writes inside the production application directory.
 * - Strictly resolves and checks every target path against `rootDir`.
 * - Skips sensitive files (`.env`, private keys, credentials, `.ssh`).
 * - Never fabricates missing source files or `package.json`.
 * - Enforces file count and total byte caps.
 * - Unlinks any cached `node_modules` junction/symlink before deleting `rootDir`
 *   so the shared content-addressed cache is never corrupted or deleted.
 * - Returns an idempotent `cleanup()` function.
 */
export async function materializeIsolatedWorkspace(
  files: MaterializableFile[],
  options?: { linkCachedDependencies?: boolean; pythonVersion?: string | null }
): Promise<PreparedWorkspace> {
  const execDirName = `${TEMP_ROOT_PREFIX}${crypto.randomUUID()}`;
  const baseTmp = await fs.realpath(os.tmpdir());
  const rootDir = path.join(baseTmp, execDirName);

  await fs.mkdir(rootDir, { recursive: true, mode: 0o700 });

  let cleaned = false;
  const cleanup = async (): Promise<void> => {
    if (cleaned) return;
    cleaned = true;
    try {
      await unlinkWorkspaceNodeModules(rootDir);
      await fs.rm(rootDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup; never throw during teardown
    }
  };

  let fileCount = 0;
  let totalBytes = 0;
  let skippedSensitiveCount = 0;
  let skippedLargeCount = 0;
  const writtenFiles: MaterializableFile[] = [];
  const rootFileNames: string[] = [];

  try {
    for (const file of files) {
      if (fileCount >= MAX_MATERIALIZED_FILES) {
        skippedLargeCount += 1;
        continue;
      }

      const pathCheck = validateRelativeProjectPath(file.path);
      if (!pathCheck.valid || !pathCheck.normalizedPath) {
        continue;
      }
      const relPath = pathCheck.normalizedPath;

      if (isBlockedSensitivePath(relPath)) {
        skippedSensitiveCount += 1;
        continue;
      }

      const contentBytes = Buffer.byteLength(file.content, "utf8");
      if (totalBytes + contentBytes > MAX_MATERIALIZED_TOTAL_BYTES) {
        skippedLargeCount += 1;
        continue;
      }

      const targetPath = path.resolve(rootDir, relPath);
      const rootWithSep = rootDir.endsWith(path.sep)
        ? rootDir
        : `${rootDir}${path.sep}`;
      if (!targetPath.startsWith(rootWithSep)) {
        throw new ExecutionError(
          "INVALID_WORKING_DIRECTORY",
          `Refused to materialize path outside isolated workspace: "${relPath}".`,
          400
        );
      }

      await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
      await fs.writeFile(targetPath, file.content, { encoding: "utf8", mode: 0o600 });

      fileCount += 1;
      totalBytes += contentBytes;
      writtenFiles.push({ path: relPath, content: file.content, size: contentBytes });
      if (!relPath.includes("/")) {
        rootFileNames.push(relPath);
      }
    }

    const manifest = inspectPackageManifest(writtenFiles);
    const pm = detectPackageManagerFromFiles(writtenFiles);
    const dependencyCacheKey = manifest.valid
      ? computeDependencyCacheKey(writtenFiles)
      : null;

    let hasNodeModules = false;
    if (
      options?.linkCachedDependencies !== false &&
      dependencyCacheKey &&
      manifest.declaredDependencyCount > 0
    ) {
      hasNodeModules = await linkCachedNodeModules(rootDir, dependencyCacheKey);
    }

    const pythonManifest = inspectPythonManifest(writtenFiles);
    const pythonDependencyCacheKey =
      pythonManifest.exists && pythonManifest.valid
        ? computePythonDependencyCacheKey(writtenFiles, {
            pythonVersion: options?.pythonVersion,
          })
        : null;
    let pythonHasVenv = false;
    let pythonVenvDir: string | null = null;
    let pythonExecutablePath: string | null = null;

    if (
      options?.linkCachedDependencies !== false &&
      pythonDependencyCacheKey &&
      pythonManifest.declaredDependencyCount > 0
    ) {
      const ready = await isPythonDependencyCacheReady(pythonDependencyCacheKey, {
        pythonVersion: options?.pythonVersion,
      });
      if (ready) {
        const paths = await getPythonDependencyCachePaths(pythonDependencyCacheKey);
        pythonHasVenv = true;
        pythonVenvDir = paths.venvDir;
        pythonExecutablePath = paths.pythonExecutable;
      }
    }

    return {
      rootDir,
      fileCount,
      totalBytes,
      skippedSensitiveCount,
      skippedLargeCount,
      rootFileNames: rootFileNames.sort(),
      hasPackageJson: manifest.exists,
      packageJsonValid: manifest.exists ? manifest.valid : null,
      packageJsonError: manifest.exists && !manifest.valid ? manifest.error : null,
      packageJsonScripts: Object.keys(manifest.scripts),
      dependenciesDeclared: manifest.declaredDependencyCount,
      packageManager: pm.manager,
      hasLockfile: pm.hasLockfile,
      lockfileName: pm.lockfileName,
      hasNodeModules,
      dependencyCacheKey,
      hasPythonManifest: pythonManifest.exists,
      pythonManifestType: pythonManifest.manifestType,
      pythonManifestValid: pythonManifest.exists ? pythonManifest.valid : null,
      pythonManifestError:
        pythonManifest.exists && !pythonManifest.valid
          ? pythonManifest.error
          : null,
      pythonDependenciesDeclared: pythonManifest.declaredDependencyCount,
      pythonOptionalDevDependencies: pythonManifest.devDependencies,
      pythonInstallArgs: pythonManifest.recommendedInstallArgs,
      pythonVersion: options?.pythonVersion ?? null,
      pythonHasVenv,
      pythonVenvDir,
      pythonExecutablePath,
      pythonDependencyCacheKey,
      cleanup,
    };
  } catch (error) {
    await cleanup();
    if (error instanceof ExecutionError) throw error;
    throw new ExecutionError(
      "WORKSPACE_PREPARATION_FAILED",
      "Unable to prepare isolated execution workspace.",
      500
    );
  }
}

/**
 * Resolves a validated relative working directory inside the prepared workspace
 * and verifies that it stays strictly inside `rootDir`.
 */
export async function resolveWorkspaceCwd(
  rootDir: string,
  relativeDir: string
): Promise<string> {
  const realRoot = await fs.realpath(rootDir);
  if (!relativeDir || relativeDir === ".") {
    return realRoot;
  }

  const candidate = path.resolve(realRoot, relativeDir);
  const rootWithSep = realRoot.endsWith(path.sep)
    ? realRoot
    : `${realRoot}${path.sep}`;

  if (candidate !== realRoot && !candidate.startsWith(rootWithSep)) {
    throw new ExecutionError(
      "INVALID_WORKING_DIRECTORY",
      "Requested working directory escapes the isolated workspace.",
      400
    );
  }

  const stat = await fs.stat(candidate).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new ExecutionError(
      "INVALID_WORKING_DIRECTORY",
      `Working directory "${relativeDir}" does not exist in this project.`,
      400
    );
  }

  const realCandidate = await fs.realpath(candidate);
  if (realCandidate !== realRoot && !realCandidate.startsWith(rootWithSep)) {
    throw new ExecutionError(
      "INVALID_WORKING_DIRECTORY",
      "Requested working directory escapes the isolated workspace.",
      400
    );
  }

  return realCandidate;
}
