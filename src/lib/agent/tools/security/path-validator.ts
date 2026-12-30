import { normalizeRelativePath } from "@/lib/projects/security";
import { FileOperationError } from "@/lib/agent/tools/types/file-operation-types";

export interface PathValidationResult {
  valid: boolean;
  normalizedPath: string | null;
  error?: string;
}

/**
 * Runtime-agnostic relative path validator for all Stage 5 file operations.
 * Blocks absolute paths, Windows drive letters, URL schemes, `..` / `.`
 * traversal, null bytes, control characters, and overly long paths.
 */
export function validateRelativeProjectPath(raw: string): PathValidationResult {
  if (typeof raw !== "string") {
    return { valid: false, normalizedPath: null, error: "Path must be a string." };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, normalizedPath: null, error: "Path cannot be empty." };
  }

  // Reject absolute POSIX/UNC paths
  if (trimmed.startsWith("/") || trimmed.startsWith("\\\\")) {
    return {
      valid: false,
      normalizedPath: null,
      error: "Absolute paths are not allowed. Use a relative path inside the project root.",
    };
  }

  // Reject Windows drive letters (e.g. C:\foo) and URI schemes (e.g. file://)
  if (/^[a-zA-Z]:[\\/]/.test(trimmed) || /^[a-zA-Z]+:\/\//.test(trimmed)) {
    return {
      valid: false,
      normalizedPath: null,
      error: "Absolute drive or URI paths are not allowed.",
    };
  }

  // Reject null bytes and ASCII control characters
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      valid: false,
      normalizedPath: null,
      error: "Path contains invalid control characters.",
    };
  }

  // Reject raw traversal segments before normalization
  const rawSegments = trimmed.replace(/\\/g, "/").split("/");
  for (const segment of rawSegments) {
    if (segment === "..") {
      return {
        valid: false,
        normalizedPath: null,
        error: "Path traversal ('..') is not allowed.",
      };
    }
  }

  const normalized = normalizeRelativePath(trimmed);
  if (!normalized) {
    return {
      valid: false,
      normalizedPath: null,
      error: "Invalid relative file path.",
    };
  }

  return { valid: true, normalizedPath: normalized };
}

export function assertValidRelativePath(raw: string): string {
  const result = validateRelativeProjectPath(raw);
  if (!result.valid || !result.normalizedPath) {
    throw new FileOperationError(
      "INVALID_PATH",
      result.error ?? "Invalid relative file path.",
      400
    );
  }
  return result.normalizedPath;
}

/**
 * Returns true if `candidatePath` equals `dirPath` or is nested inside it.
 */
export function isPathInsideDirectory(candidatePath: string, dirPath: string): boolean {
  if (candidatePath === dirPath) return true;
  const prefix = dirPath.endsWith("/") ? dirPath : `${dirPath}/`;
  return candidatePath.startsWith(prefix);
}
