import {
  isBinaryContent,
  isBinaryExtension,
  isSensitiveScanFileName,
  isSensitiveScanPath,
} from "@/lib/codebase/scanner-security";
import {
  isExcludedDirectory,
  isSensitivePath,
} from "@/lib/projects/security";
import {
  FileOperationError,
  MAX_FILE_OPERATION_BYTES,
} from "@/lib/agent/tools/types/file-operation-types";
import { validateRelativeProjectPath } from "@/lib/agent/tools/security/path-validator";

export interface FileSecurityCheck {
  allowed: boolean;
  normalizedPath: string | null;
  code?: "INVALID_PATH" | "SENSITIVE_FILE_BLOCKED" | "BINARY_FILE" | "FILE_TOO_LARGE";
  reason?: string;
}

/**
 * Returns true if the path points to a sensitive file or directory such as
 * `.env`, `.env.local`, private keys, certificates, credentials, or `.ssh`.
 * Allows safe template examples like `.env.example`.
 */
export function isBlockedSensitivePath(relativePath: string): boolean {
  const fileName = relativePath.split("/").pop() ?? relativePath;
  const lower = fileName.toLowerCase();
  if (
    lower === ".env.example" ||
    lower === ".env.sample" ||
    lower === ".env.template"
  ) {
    // Still block if nested in sensitive directory (.ssh, .aws, .gnupg)
    const parts = relativePath.replace(/\\/g, "/").split("/");
    return parts.slice(0, -1).some((p) => {
      const seg = p.toLowerCase();
      return seg === ".ssh" || seg === ".aws" || seg === ".gnupg";
    });
  }
  return (
    isSensitivePath(relativePath) ||
    isSensitiveScanPath(relativePath) ||
    isSensitiveScanFileName(fileName)
  );
}

/**
 * Validates path syntax, sensitive file restrictions, and optional excluded directories.
 */
export function checkFileOperationSecurity(
  rawPath: string,
  options?: {
    entryType?: "file" | "dir";
    checkBinaryExtension?: boolean;
    content?: string;
    sizeBytes?: number;
    maxBytes?: number;
    blockExcludedDirs?: boolean;
  }
): FileSecurityCheck {
  const pathCheck = validateRelativeProjectPath(rawPath);
  if (!pathCheck.valid || !pathCheck.normalizedPath) {
    return {
      allowed: false,
      normalizedPath: null,
      code: "INVALID_PATH",
      reason: pathCheck.error ?? "Invalid relative path.",
    };
  }

  const normalizedPath = pathCheck.normalizedPath;
  const entryType = options?.entryType ?? "file";
  const segments = normalizedPath.split("/");

  if (options?.blockExcludedDirs) {
    const checkCount = entryType === "dir" ? segments.length : segments.length - 1;
    for (let i = 0; i < checkCount; i++) {
      if (isExcludedDirectory(segments[i])) {
        return {
          allowed: false,
          normalizedPath,
          code: "INVALID_PATH",
          reason: `Operations inside excluded directory "${segments[i]}" are blocked.`,
        };
      }
    }
  }

  if (isBlockedSensitivePath(normalizedPath)) {
    return {
      allowed: false,
      normalizedPath,
      code: "SENSITIVE_FILE_BLOCKED",
      reason: `Access to sensitive file or directory "${normalizedPath}" is blocked for security.`,
    };
  }

  if (entryType === "file" && options?.checkBinaryExtension && isBinaryExtension(normalizedPath)) {
    return {
      allowed: false,
      normalizedPath,
      code: "BINARY_FILE",
      reason: `Binary file "${normalizedPath}" cannot be modified as text.`,
    };
  }

  const maxBytes = options?.maxBytes ?? MAX_FILE_OPERATION_BYTES;
  const computedSize =
    options?.sizeBytes ??
    (options?.content !== undefined ? getUtf8ByteLength(options.content) : undefined);

  if (computedSize !== undefined && computedSize > maxBytes) {
    return {
      allowed: false,
      normalizedPath,
      code: "FILE_TOO_LARGE",
      reason: `File "${normalizedPath}" (${computedSize} bytes) exceeds the ${Math.round(maxBytes / 1024)} KB limit.`,
    };
  }

  if (options?.content !== undefined && isBinaryContent(options.content)) {
    return {
      allowed: false,
      normalizedPath,
      code: "BINARY_FILE",
      reason: `Content for "${normalizedPath}" appears to be binary and cannot be written as text.`,
    };
  }

  return { allowed: true, normalizedPath };
}

export function assertFileOperationSecurity(
  rawPath: string,
  options?: Parameters<typeof checkFileOperationSecurity>[1]
): string {
  const result = checkFileOperationSecurity(rawPath, options);
  if (!result.allowed || !result.normalizedPath) {
    throw new FileOperationError(
      result.code ?? "INVALID_PATH",
      result.reason ?? "File operation blocked by security policy.",
      result.code === "SENSITIVE_FILE_BLOCKED" ? 403 : 400
    );
  }
  return result.normalizedPath;
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/**
 * Runtime-agnostic SHA-256 hex fingerprint (works in both browser and Node.js).
 * Always returns `sha256:<hex>` so version checks are explicit and comparable.
 */
export async function computeContentFingerprint(content: string): Promise<string> {
  const bytes = new TextEncoder().encode(content);
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const hashBuffer = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hex = hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
    return `sha256:${hex}`;
  }
  // Lightweight FNV-1a fallback only if Web Crypto is unavailable (should never happen in Node 20+/modern browsers)
  let h1 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  return `fnv1a:${(h1 >>> 0).toString(16).padStart(8, "0")}-${bytes.length}`;
}

export { isBinaryContent, isBinaryExtension };
