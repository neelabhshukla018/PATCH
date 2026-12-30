import type {
  DiffHunk,
  DiffLine,
  FileDiffResult,
} from "@/lib/agent/tools/diff/diff-types";

function splitLines(content: string): string[] {
  if (content === "") return [];
  return content.replace(/\r\n/g, "\n").split("\n");
}

/**
 * Computes line-level edit operations using LCS DP for small/medium files
 * and a fast prefix/suffix trim + bounded diff for large files so the UI
 * stays responsive without freezing.
 */
function computeLineOps(
  oldLines: string[],
  newLines: string[]
): Array<{ type: "context" | "add" | "remove"; line: string }> {
  // Fast common prefix / suffix trimming
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > prefix &&
    newEnd > prefix &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const result: Array<{ type: "context" | "add" | "remove"; line: string }> = [];

  for (let i = 0; i < prefix; i++) {
    result.push({ type: "context", line: oldLines[i] });
  }

  const a = oldLines.slice(prefix, oldEnd);
  const b = newLines.slice(prefix, newEnd);

  if (a.length === 0) {
    for (const line of b) result.push({ type: "add", line });
  } else if (b.length === 0) {
    for (const line of a) result.push({ type: "remove", line });
  } else if (a.length * b.length > 250_000) {
    // Safety bound for very large changed regions: emit clean remove/add block
    for (const line of a) result.push({ type: "remove", line });
    for (const line of b) result.push({ type: "add", line });
  } else {
    const m = a.length;
    const n = b.length;
    const dp: Uint32Array[] = Array.from(
      { length: m + 1 },
      () => new Uint32Array(n + 1)
    );

    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        if (a[i] === b[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) {
        result.push({ type: "context", line: a[i] });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({ type: "remove", line: a[i] });
        i += 1;
      } else {
        result.push({ type: "add", line: b[j] });
        j += 1;
      }
    }
    while (i < m) {
      result.push({ type: "remove", line: a[i] });
      i += 1;
    }
    while (j < n) {
      result.push({ type: "add", line: b[j] });
      j += 1;
    }
  }

  for (let i = oldEnd; i < oldLines.length; i++) {
    result.push({ type: "context", line: oldLines[i] });
  }

  return result;
}

function buildHunks(
  ops: Array<{ type: "context" | "add" | "remove"; line: string }>,
  contextRadius = 3
): DiffHunk[] {
  const linesWithNums: DiffLine[] = [];
  let oldNum = 1;
  let newNum = 1;

  for (const op of ops) {
    if (op.type === "context") {
      linesWithNums.push({
        type: "context",
        content: op.line,
        oldLineNumber: oldNum,
        newLineNumber: newNum,
      });
      oldNum += 1;
      newNum += 1;
    } else if (op.type === "remove") {
      linesWithNums.push({
        type: "remove",
        content: op.line,
        oldLineNumber: oldNum,
        newLineNumber: null,
      });
      oldNum += 1;
    } else {
      linesWithNums.push({
        type: "add",
        content: op.line,
        oldLineNumber: null,
        newLineNumber: newNum,
      });
      newNum += 1;
    }
  }

  const changedIndices: number[] = [];
  for (let i = 0; i < linesWithNums.length; i++) {
    if (linesWithNums[i].type !== "context") {
      changedIndices.push(i);
    }
  }

  if (changedIndices.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  let start = Math.max(0, changedIndices[0] - contextRadius);
  let end = Math.min(linesWithNums.length - 1, changedIndices[0] + contextRadius);

  for (let i = 1; i < changedIndices.length; i++) {
    const nextStart = Math.max(0, changedIndices[i] - contextRadius);
    const nextEnd = Math.min(
      linesWithNums.length - 1,
      changedIndices[i] + contextRadius
    );
    if (nextStart <= end + 1) {
      end = Math.max(end, nextEnd);
    } else {
      ranges.push([start, end]);
      start = nextStart;
      end = nextEnd;
    }
  }
  ranges.push([start, end]);

  return ranges.map(([rangeStart, rangeEnd]) => {
    const slice = linesWithNums.slice(rangeStart, rangeEnd + 1);
    const firstOld = slice.find((l) => l.oldLineNumber !== null)?.oldLineNumber ?? 0;
    const firstNew = slice.find((l) => l.newLineNumber !== null)?.newLineNumber ?? 0;
    const oldLinesCount = slice.filter((l) => l.type !== "add").length;
    const newLinesCount = slice.filter((l) => l.type !== "remove").length;

    return {
      oldStart: oldLinesCount === 0 ? 0 : firstOld,
      oldLines: oldLinesCount,
      newStart: newLinesCount === 0 ? 0 : firstNew,
      newLines: newLinesCount,
      lines: slice,
    };
  });
}

function formatUnifiedDiff(input: {
  operation: FileDiffResult["operation"];
  path: string;
  newPath?: string;
  hunks: DiffHunk[];
}): string {
  const oldHeader =
    input.operation === "create_file" ? "/dev/null" : `a/${input.path}`;
  const newHeader =
    input.operation === "delete_file"
      ? "/dev/null"
      : `b/${input.newPath || input.path}`;

  const lines: string[] = [];
  if (input.operation === "rename_file" && input.newPath) {
    lines.push(`rename from ${input.path}`);
    lines.push(`rename to ${input.newPath}`);
  }
  lines.push(`--- ${oldHeader}`);
  lines.push(`+++ ${newHeader}`);

  for (const hunk of input.hunks) {
    lines.push(
      `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`
    );
    for (const line of hunk.lines) {
      const prefix =
        line.type === "add" ? "+" : line.type === "remove" ? "-" : " ";
      lines.push(`${prefix}${line.content}`);
    }
  }

  return lines.join("\n");
}

export function generateFileDiff(input: {
  path: string;
  newPath?: string;
  operation?: FileDiffResult["operation"];
  originalContent?: string;
  proposedContent?: string;
  contextLines?: number;
}): FileDiffResult {
  const operation = input.operation ?? "edit_file";
  const originalContent =
    operation === "create_file" ? "" : (input.originalContent ?? "");
  const proposedContent =
    operation === "delete_file" ? "" : (input.proposedContent ?? "");

  const oldLines = splitLines(originalContent);
  const newLines = splitLines(proposedContent);
  const ops = computeLineOps(oldLines, newLines);
  const hunks = buildHunks(ops, input.contextLines ?? 3);

  let addedLines = 0;
  let removedLines = 0;
  for (const op of ops) {
    if (op.type === "add") addedLines += 1;
    else if (op.type === "remove") removedLines += 1;
  }

  // Approximate modified lines as paired remove/add lines inside hunks
  const modifiedLines = Math.min(addedLines, removedLines);
  const isRename =
    operation === "rename_file" &&
    Boolean(input.newPath) &&
    input.newPath !== input.path;
  const hasChanges =
    addedLines > 0 ||
    removedLines > 0 ||
    isRename ||
    (operation === "create_file" && originalContent !== proposedContent) ||
    operation === "delete_file";

  const unifiedDiff = hasChanges
    ? formatUnifiedDiff({
        operation,
        path: input.path,
        newPath: input.newPath,
        hunks,
      })
    : "";

  return {
    operation,
    path: input.path,
    ...(input.newPath ? { newPath: input.newPath } : {}),
    originalContent,
    proposedContent,
    hasChanges,
    unifiedDiff,
    hunks,
    stats: {
      addedLines,
      removedLines,
      modifiedLines,
      hunkCount: hunks.length,
      ...(operation === "create_file" ? { isNewFile: true } : {}),
      ...(operation === "delete_file" ? { isDeletedFile: true } : {}),
      ...(isRename ? { isRename: true } : {}),
    },
  };
}
