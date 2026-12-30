import {
  EXCLUDED_DIRECTORIES,
  isExcludedDirectory as isStage1ExcludedDir,
  isSensitiveFileName as isStage1SensitiveFile,
  isSensitivePath as isStage1SensitivePath,
  normalizeRelativePath,
} from "@/lib/projects/security";

export { normalizeRelativePath };

/**
 * Additional generated/vendor directories excluded specifically during
 * codebase intelligence scanning on top of Stage 1 security exclusions.
 */
export const SCANNER_EXCLUDED_DIRECTORIES = new Set([
  ...EXCLUDED_DIRECTORIES,
  "vendor",
  ".pnp",
  "__snapshots__",
  ".mypy_cache",
  ".pytest_cache",
  ".ruff_cache",
  ".gradle",
  ".dart_tool",
  "Pods",
  "DerivedData",
  "bin",
  "obj",
]);

/**
 * Additional sensitive file patterns beyond Stage 1 security helpers.
 */
const EXTRA_SENSITIVE_PATTERNS: RegExp[] = [
  /^credentials([._-].+)?\.json$/i,
  /^secrets?([._-].+)?\.(json|ya?ml|toml|ini|txt)$/i,
  /^.*token.*\.(txt|json|key|dat)$/i,
  /^.*private[_-]?key.*$/i,
  /^.*service[_-]?account.*\.json$/i,
  /^keystore\..+$/i,
  /^google-services\.json$/i,
  /^googleservice-info\.plist$/i,
  /^\.env\..+$/i,
];

const SAFE_ENV_EXAMPLES = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
]);

const EXTRA_SENSITIVE_EXTENSIONS = new Set([
  "crt",
  "cer",
  "der",
  "csr",
  "rsa",
  "dsa",
  "ecdsa",
  "ed25519",
  "gpg",
  "pgp",
  "token",
]);

export const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "tiff",
  "tif",
  "avif",
  "heic",
  "heif",
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "aac",
  "m4a",
  "mp4",
  "mov",
  "webm",
  "avi",
  "mkv",
  "exe",
  "dll",
  "so",
  "dylib",
  "wasm",
  "bin",
  "dat",
  "db",
  "sqlite",
  "sqlite3",
  "pyc",
  "pyo",
  "class",
  "jar",
  "war",
  "ear",
  "o",
  "a",
  "lib",
  "obj",
  "pdb",
  "lockb",
  "ico",
  "icns",
  "psd",
  "ai",
  "sketch",
  "fig",
  "docx",
  "xlsx",
  "pptx",
]);

export function isScannerExcludedDirectory(dirName: string): boolean {
  if (!dirName) return false;
  return isStage1ExcludedDir(dirName) || SCANNER_EXCLUDED_DIRECTORIES.has(dirName);
}

export function isSensitiveScanFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  if (!lower) return false;
  if (SAFE_ENV_EXAMPLES.has(lower)) return false;
  if (isStage1SensitiveFile(lower)) return true;

  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx !== -1) {
    const ext = lower.slice(dotIdx + 1);
    if (EXTRA_SENSITIVE_EXTENSIONS.has(ext)) return true;
  }

  for (const pattern of EXTRA_SENSITIVE_PATTERNS) {
    if (pattern.test(lower)) return true;
  }

  return false;
}

export function isSensitiveScanPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) return false;

  const fileName = segments[segments.length - 1];
  if (SAFE_ENV_EXAMPLES.has(fileName.toLowerCase())) {
    // Still check parent directories for .ssh/.aws/.gnupg
    for (let i = 0; i < segments.length - 1; i++) {
      const seg = segments[i].toLowerCase();
      if (seg === ".ssh" || seg === ".gnupg" || seg === ".aws") return true;
    }
    return false;
  }

  if (isStage1SensitivePath(normalized)) return true;
  return isSensitiveScanFileName(fileName);
}

export interface PathExclusionCheck {
  excluded: boolean;
  reason?: string;
}

export function checkScanPathSafety(
  rawPath: string,
  entryType: "file" | "dir" = "file"
): PathExclusionCheck & { normalizedPath: string | null } {
  const normalizedPath = normalizeRelativePath(rawPath);
  if (!normalizedPath) {
    return {
      normalizedPath: null,
      excluded: true,
      reason: "Invalid or unsafe path (traversal, absolute, or drive-letter path blocked).",
    };
  }

  const segments = normalizedPath.split("/");
  const checkDirCount = entryType === "dir" ? segments.length : segments.length - 1;
  for (let i = 0; i < checkDirCount; i++) {
    const seg = segments[i];
    if (isScannerExcludedDirectory(seg)) {
      return {
        normalizedPath,
        excluded: true,
        reason: `Excluded directory: ${seg}`,
      };
    }
    const lower = seg.toLowerCase();
    if (lower === ".ssh" || lower === ".gnupg" || lower === ".aws") {
      return {
        normalizedPath,
        excluded: true,
        reason: `Sensitive directory blocked: ${seg}`,
      };
    }
  }

  if (entryType === "file") {
    const fileName = segments[segments.length - 1];
    if (isSensitiveScanFileName(fileName)) {
      return {
        normalizedPath,
        excluded: true,
        reason: `Sensitive file blocked: ${fileName}`,
      };
    }
  }

  return { normalizedPath, excluded: false };
}

export function isBinaryExtension(filePath: string): boolean {
  const name = filePath.split("/").pop() ?? filePath;
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx === -1) return false;
  return BINARY_EXTENSIONS.has(name.slice(dotIdx + 1).toLowerCase());
}

export function isBinaryContent(content: string): boolean {
  if (!content) return false;
  const sampleLen = Math.min(content.length, 4096);
  let suspicious = 0;
  for (let i = 0; i < sampleLen; i++) {
    const code = content.charCodeAt(i);
    if (code === 0) return true;
    // Control chars other than tab (9), LF (10), CR (13), form feed (12)
    if (code < 9 || (code > 13 && code < 32)) {
      suspicious += 1;
    }
  }
  return suspicious / sampleLen > 0.1;
}

export function countLinesSafe(content: string): number {
  if (!content) return 0;
  let count = 1;
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10) count += 1;
  }
  return count;
}

export function isWithinSizeLimit(
  size: number | undefined,
  maxBytes: number
): boolean {
  if (size === undefined || size === null) return true;
  if (!Number.isFinite(size) || size < 0) return false;
  return size <= maxBytes;
}
