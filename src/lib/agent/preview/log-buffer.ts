import { scrubSecretsFromOutput } from "@/lib/agent/execution/command-policy";
import {
  MAX_PREVIEW_LOG_BYTES,
  MAX_PREVIEW_LOG_LINES,
  type PreviewLogEntry,
} from "@/lib/agent/preview/preview-types";

export interface BoundedLogBufferSnapshot {
  logs: PreviewLogEntry[];
  lastSeq: number;
  truncated: boolean;
  totalBytes: number;
}

/**
 * Bounded in-memory log buffer for a persistent preview server.
 * Scrubs known secrets and credential patterns before storing or returning any line.
 */
export class BoundedPreviewLogBuffer {
  private readonly maxLines: number;
  private readonly maxBytes: number;
  private entries: Array<PreviewLogEntry & { bytes: number }> = [];
  private totalBytes = 0;
  private nextSeq = 1;
  private truncated = false;
  private partialRemainder: Record<"stdout" | "stderr", string> = {
    stdout: "",
    stderr: "",
  };

  constructor(
    maxLines = MAX_PREVIEW_LOG_LINES,
    maxBytes = MAX_PREVIEW_LOG_BYTES
  ) {
    this.maxLines = Math.max(10, maxLines);
    this.maxBytes = Math.max(1024, maxBytes);
  }

  /**
   * Appends a raw chunk from stdout or stderr, splitting safely into lines.
   */
  appendChunk(stream: "stdout" | "stderr", rawChunk: string): void {
    if (!rawChunk) return;
    const combined = this.partialRemainder[stream] + rawChunk;
    const normalized = combined.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const parts = normalized.split("\n");
    this.partialRemainder[stream] = parts.pop() ?? "";

    for (const part of parts) {
      if (part.length > 0) {
        this.pushLine(stream, part);
      }
    }

    // Flush overly long partial line so interactive prompts/errors aren't hidden forever
    if (this.partialRemainder[stream].length > 2048) {
      this.pushLine(stream, this.partialRemainder[stream]);
      this.partialRemainder[stream] = "";
    }
  }

  /**
   * Flushes any trailing partial lines (e.g. on process exit).
   */
  flush(): void {
    for (const stream of ["stdout", "stderr"] as const) {
      const rem = this.partialRemainder[stream];
      if (rem.length > 0) {
        this.pushLine(stream, rem);
        this.partialRemainder[stream] = "";
      }
    }
  }

  /**
   * Appends a structured system lifecycle message.
   */
  appendSystem(message: string): void {
    const trimmed = message.trim();
    if (!trimmed) return;
    this.pushLine("system", trimmed);
  }

  private pushLine(
    stream: "stdout" | "stderr" | "system",
    rawLine: string
  ): void {
    const scrubbed = scrubSecretsFromOutput(rawLine);
    const bytes = Buffer.byteLength(scrubbed, "utf8");
    const entry: PreviewLogEntry & { bytes: number } = {
      seq: this.nextSeq++,
      stream,
      line: scrubbed,
      timestamp: new Date().toISOString(),
      bytes,
    };

    this.entries.push(entry);
    this.totalBytes += bytes;

    while (
      this.entries.length > this.maxLines ||
      (this.totalBytes > this.maxBytes && this.entries.length > 1)
    ) {
      const removed = this.entries.shift();
      if (removed) {
        this.totalBytes = Math.max(0, this.totalBytes - removed.bytes);
        this.truncated = true;
      }
    }
  }

  getSince(afterSeq = 0, limit = 200): BoundedLogBufferSnapshot {
    const clampedLimit = Math.min(Math.max(limit, 1), this.maxLines);
    const filtered =
      afterSeq > 0
        ? this.entries.filter((e) => e.seq > afterSeq)
        : this.entries;
    const sliced =
      filtered.length > clampedLimit
        ? filtered.slice(filtered.length - clampedLimit)
        : filtered;

    return {
      logs: sliced.map(({ seq, stream, line, timestamp }) => ({
        seq,
        stream,
        line,
        timestamp,
      })),
      lastSeq: this.nextSeq - 1,
      truncated: this.truncated,
      totalBytes: this.totalBytes,
    };
  }

  getRecentText(maxLines = 80): string {
    const snap = this.getSince(0, maxLines);
    return snap.logs.map((l) => l.line).join("\n");
  }

  clear(): void {
    this.entries = [];
    this.totalBytes = 0;
    this.truncated = false;
    this.partialRemainder = { stdout: "", stderr: "" };
  }
}
