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
}
