import type { DiffStatsDTO } from "@/lib/agent/tools/types/file-operation-types";

export type DiffLineType = "context" | "add" | "remove";

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLineNumber: number | null;
  newLineNumber: number | null;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export type SideBySideRowKind = "context" | "add" | "remove" | "modify";

export interface SideBySideRow {
  kind: SideBySideRowKind;
  oldLineNumber: number | null;
  oldContent: string | null;
  newLineNumber: number | null;
  newContent: string | null;
}

export interface SideBySideHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  rows: SideBySideRow[];
}

export interface FileDiffResult {
  operation: "create_file" | "edit_file" | "delete_file" | "rename_file";
  path: string;
  newPath?: string;
  originalContent: string;
  proposedContent: string;
  hasChanges: boolean;
  unifiedDiff: string;
  hunks: DiffHunk[];
  stats: DiffStatsDTO;
  /** True when the file is detected as binary (content is never emitted as diff lines). */
  isBinary?: boolean;
  /** True when diff generation was truncated due to configured size/line limits. */
  truncated?: boolean;
  /** Human-readable explanation when full diff is unavailable or truncated. */
  truncationReason?: string;
  /** Original and proposed byte sizes when known. */
  originalSize?: number | null;
  proposedSize?: number | null;
}
