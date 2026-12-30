import type { ExecutionProgressStage } from "@/lib/agent/execution/execution-types";

export interface ParsedNpmProgressSignal {
  stage: ExecutionProgressStage;
  label: string;
  detail?: string;
}

/**
 * Conservatively classifies a single line of real npm stdout/stderr output.
 * Returns null when the line does not reliably indicate a known phase.
 * Never fabricates percentages or claims individual downloads unless npm printed them.
 */
export function classifyNpmOutputLine(
  rawLine: string
): ParsedNpmProgressSignal | null {
  const line = rawLine.trim();
  if (!line) return null;

  // Real npm resolution/idealTree signals
  if (/^npm (?:verb|timing|info)\s+.*idealTree/i.test(line)) {
    return {
      stage: "resolving",
      label: "Resolving package dependency tree…",
    };
  }

  // Real npm HTTP fetch / tarball download signals
  if (/^npm http fetch\s+/i.test(line)) {
    return {
      stage: "downloading",
      label: "Downloading packages from registry…",
    };
  }

  // Real npm reify / extraction / linking signals
  if (/^npm (?:verb|timing|info)\s+.*reify:/i.test(line)) {
    return {
      stage: "installing",
      label: "Installing packages into workspace…",
    };
  }

  // Reliable npm summary lines emitted on completion
  const addedMatch = line.match(
    /^added\s+(\d+)\s+packages?(?:\s+in\s+(.+))?$/i
  );
  if (addedMatch) {
    return {
      stage: "verifying",
      label: `npm added ${addedMatch[1]} package${addedMatch[1] === "1" ? "" : "s"}${
        addedMatch[2] ? ` in ${addedMatch[2]}` : ""
      }. Verifying dependencies…`,
      detail: line,
    };
  }

  if (/^up to date(?:\s+in\s+.+)?$/i.test(line)) {
    return {
      stage: "verifying",
      label: "Dependencies are up to date. Verifying workspace…",
      detail: line,
    };
  }

  return null;
}

/**
 * Builds a line-buffered parser over streaming npm chunks so split lines
 * across TCP/pipe chunks are still classified accurately.
 */
export function createNpmOutputProgressParser(
  onSignal: (signal: ParsedNpmProgressSignal) => void
): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let remainder = "";
  const seenStages = new Set<ExecutionProgressStage>();

  const handleLine = (line: string) => {
    const signal = classifyNpmOutputLine(line);
    if (!signal) return;
    // Emit each distinct inferred phase transition once to avoid spamming chat.
    if (seenStages.has(signal.stage)) return;
    seenStages.add(signal.stage);
    onSignal(signal);
  };

  return {
    push(chunk: string) {
      if (!chunk) return;
      const combined = remainder + chunk;
      const lines = combined.split(/\r?\n/);
      remainder = lines.pop() ?? "";
      for (const line of lines) {
        handleLine(line);
      }
    },
    flush() {
      if (remainder.trim()) {
        handleLine(remainder);
      }
      remainder = "";
    },
  };
}

/**
 * Conservatively classifies a single line of real pip stdout/stderr output.
 * Returns null when the line does not reliably indicate a known phase.
 */
export function classifyPipOutputLine(
  rawLine: string
): ParsedNpmProgressSignal | null {
  const line = rawLine.trim();
  if (!line) return null;

  if (/^(?:Collecting|Obtaining file:\/\/)/i.test(line)) {
    return {
      stage: "resolving",
      label: "Resolving Python package dependencies…",
    };
  }

  if (/^Downloading\s+/i.test(line)) {
    return {
      stage: "downloading",
      label: "Downloading Python packages…",
    };
  }

  if (/^Installing collected packages:/i.test(line)) {
    return {
      stage: "installing",
      label: "Installing Python packages into isolated virtual environment…",
    };
  }

  if (/^Successfully installed\s+/i.test(line)) {
    return {
      stage: "verifying",
      label: "Packages installed. Verifying isolated virtual environment…",
      detail: line.slice(0, 120),
    };
  }

  return null;
}

/**
 * Builds a line-buffered parser over streaming pip output chunks.
 */
export function createPipOutputProgressParser(
  onSignal: (signal: ParsedNpmProgressSignal) => void
): {
  push: (chunk: string) => void;
  flush: () => void;
} {
  let remainder = "";
  const seenStages = new Set<ExecutionProgressStage>();

  const handleLine = (line: string) => {
    const signal = classifyPipOutputLine(line);
    if (!signal) return;
    if (seenStages.has(signal.stage)) return;
    seenStages.add(signal.stage);
    onSignal(signal);
  };

  return {
    push(chunk: string) {
      if (!chunk) return;
      const combined = remainder + chunk;
      const lines = combined.split(/\r?\n/);
      remainder = lines.pop() ?? "";
      for (const line of lines) {
        handleLine(line);
      }
    },
    flush() {
      if (remainder.trim()) {
        handleLine(remainder);
      }
      remainder = "";
    },
  };
}
