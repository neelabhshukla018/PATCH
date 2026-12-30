/**
 * Shared, runtime-agnostic security helpers for project paths and sensitive files.
 * Safe to import from both browser components and server-side route handlers.
 */

export const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  ".turbo",
  ".vercel",
  ".cache",
  "out",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  ".idea",
  ".parcel-cache",
  ".svelte-kit",
  ".nuxt",
]);

const SENSITIVE_FILE_ALLOWLIST = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);

const PRIVATE_KEY_FILENAMES = new Set([
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "id_ecdsa_sk",
  "id_ed25519_sk",
  "credentials",
  "credentials.json",
  "service-account.json",
  "secrets.json",
  ".npmrc",
  ".pypirc",
  ".netrc",
  ".htpasswd",
]);

const PRIVATE_KEY_EXTENSIONS = new Set([
  "pem",
  "key",
  "p12",
  "pfx",
  "jks",
  "keystore",
  "kdbx",
  "ppk",
]);

const SENSITIVE_DIRECTORY_NAMES = new Set([".ssh", ".gnupg", ".aws"]);

export function isExcludedDirectory(dirName: string): boolean {
  return EXCLUDED_DIRECTORIES.has(dirName);
}

/**
 * Returns true if the given filename may contain secrets, private keys,
 * environment values, or credentials and must never be read or indexed.
 */
export function isSensitiveFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  if (!lower) return false;
  if (SENSITIVE_FILE_ALLOWLIST.has(lower)) return false;
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  if (PRIVATE_KEY_FILENAMES.has(lower)) return true;

  const dotIndex = lower.lastIndexOf(".");
  if (dotIndex !== -1) {
    const ext = lower.slice(dotIndex + 1);
    if (PRIVATE_KEY_EXTENSIONS.has(ext)) return true;
  }

  return false;
}

/**
 * Returns true if any segment of a relative path points to a sensitive
 * directory (e.g. `.ssh`) or sensitive file (e.g. `.env`, `id_rsa`, `*.pem`).
 */
export function isSensitivePath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean);
  if (segments.length === 0) return false;

  for (let i = 0; i < segments.length - 1; i++) {
    if (SENSITIVE_DIRECTORY_NAMES.has(segments[i].toLowerCase())) {
      return true;
    }
  }

  return isSensitiveFileName(segments[segments.length - 1]);
}

/**
 * Normalizes and validates a relative project path.
 * Rejects path traversal (`..`, `.`), null bytes, control characters,
 * Windows drive letters (`C:\`), and excessively long paths.
 */
export function normalizeRelativePath(raw: string): string | null {
  if (typeof raw !== "string") return null;

  // Reject Windows drive-letter absolute paths like C:\foo or C:/foo
  if (/^[a-zA-Z]:[\\/]/.test(raw.trim())) return null;

  const normalized = raw
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/")
    .trim();

  if (!normalized || normalized.length > 500) return null;

  const segments = normalized.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") return null;
    if (/[\x00-\x1f\x7f]/.test(segment)) return null;
  }

  return segments.join("/");
}

/**
 * Validates that a local folder reference is a plain folder name and does not
 * contain directory separators, traversal segments, or control characters.
 */
export function isSafeLocalFolderName(name: string): boolean {
  if (typeof name !== "string") return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 255) return false;
  if (trimmed === "." || trimmed === "..") return false;
  if (/[\\/]/.test(trimmed)) return false;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false;
  if (/^[a-zA-Z]:/.test(trimmed)) return false;
  return true;
}
