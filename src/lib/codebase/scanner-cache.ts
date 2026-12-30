import type { FileInventoryEntry, ScannableFileEntry } from "@/lib/codebase/types";

/**
 * Deterministic, runtime-agnostic FNV-1a 64-bit-like hex hash suitable for
 * both Node.js and browser environments (no node:crypto import required).
 */
export function computeDeterministicHash(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const part1 = (h2 >>> 0).toString(16).padStart(8, "0");
  const part2 = (h1 >>> 0).toString(16).padStart(8, "0");
  return `${part1}${part2}`;
}

/**
 * Computes a snapshot hash from accessible file paths, sizes, and SHAs.
 * Allows incremental scans to detect unchanged repositories quickly.
 */
export function computeSnapshotHash(
  entries: ScannableFileEntry[] | FileInventoryEntry[],
  sourceRevision?: string | null
): string {
  const parts = entries
    .map((entry) => `${entry.path}|${entry.size ?? ""}|${entry.sha ?? ""}`)
    .sort();
  if (sourceRevision) {
    parts.unshift(`rev:${sourceRevision}`);
  }
  return computeDeterministicHash(parts.join("\n"));
}

export interface FileCacheEntry {
  content: string;
  sha?: string;
  size: number;
  cachedAt: number;
}

const DEFAULT_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 500;

/**
 * Lightweight bounded in-memory file content cache keyed by
 * `projectId:branchOrRev:path` to avoid repeatedly downloading unchanged
 * GitHub files during rapid rescans.
 */
class ScannerFileCache {
  private readonly store = new Map<string, FileCacheEntry>();

  private makeKey(
    projectId: string,
    path: string,
    revision?: string | null
  ): string {
    return `${projectId}:${revision ?? "head"}:${path}`;
  }

  get(
    projectId: string,
    path: string,
    options?: { revision?: string | null; expectedSha?: string }
  ): FileCacheEntry | null {
    const key = this.makeKey(projectId, path, options?.revision);
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() - entry.cachedAt > DEFAULT_CACHE_TTL_MS) {
      this.store.delete(key);
      return null;
    }
    if (options?.expectedSha && entry.sha && entry.sha !== options.expectedSha) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  set(
    projectId: string,
    path: string,
    value: { content: string; sha?: string; size: number },
    revision?: string | null
  ): void {
    if (this.store.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) this.store.delete(oldestKey);
    }
    const key = this.makeKey(projectId, path, revision);
    this.store.set(key, {
      content: value.content,
      sha: value.sha,
      size: value.size,
      cachedAt: Date.now(),
    });
  }

  clearProject(projectId: string): void {
    const prefix = `${projectId}:`;
    for (const key of Array.from(this.store.keys())) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }
}

export const scannerFileCache = new ScannerFileCache();
