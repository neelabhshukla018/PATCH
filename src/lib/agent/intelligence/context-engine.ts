import type { ProjectIntelligence } from "@/lib/codebase/types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";

export interface ContextLayerFreshness {
  scanId: string | null;
  scannedAt: string | null;
  isStale: boolean;
  staleReason: string | null;
  filesModifiedSinceScan: string[];
}

export interface TaskContextSnapshot {
  planId: string;
  title: string;
  status: string;
  completedTasks: string[];
  failedTasks: string[];
  pendingTasks: string[];
  modifiedFiles: string[];
  lastVerificationSummary: string | null;
}

export interface ExecutionContextSnapshot {
  executionId: string;
  status: string;
  currentTaskTitle: string | null;
  recentErrors: string[];
  recoveryAttempts: number;
}

export interface ConversationDecisionSnapshot {
  id: string;
  title: string;
  status: string;
  selectedOptionLabel: string | null;
  userResponse: string | null;
}

export interface MultiLayerContextBundle {
  freshness: ContextLayerFreshness;
  projectHighlights: string[];
  conversationDecisions: ConversationDecisionSnapshot[];
  activeTask: TaskContextSnapshot | null;
  activeExecution: ExecutionContextSnapshot | null;
  formattedSection: string;
  estimatedTokens: number;
}

const SECRET_LIKE_LINE =
  /(?:api[_-]?key|secret|password|token|private[_-]?key|database_url)\s*[:=]\s*["']?[^\s"']{6,}/gi;

/**
 * Redacts potential secret values from context strings while preserving names.
 */
export function redactSecretsFromContext(text: string): string {
  return text.replace(SECRET_LIKE_LINE, (match) => {
    const idx = match.search(/[:=]/);
    if (idx === -1) return "[REDACTED]";
    return `${match.slice(0, idx + 1)} [REDACTED]`;
  });
}

/**
 * Detects whether the project's latest scan intelligence is stale relative
 * to recent file modifications recorded by Stage 5.
 */
export function detectContextFreshness(input: {
  intelligence: ProjectIntelligence | null;
  recentFileOperations: Array<{
    path: string;
    createdAt: Date | string;
    status: string;
  }>;
}): ContextLayerFreshness {
  const { intelligence, recentFileOperations } = input;
  if (!intelligence) {
    return {
      scanId: null,
      scannedAt: null,
      isStale: true,
      staleReason: "No codebase intelligence scan has been completed yet.",
      filesModifiedSinceScan: [],
    };
  }

  const scanTime = new Date(intelligence.scannedAt).getTime();
  const modifiedSince = new Set<string>();

  for (const op of recentFileOperations) {
    if (op.status !== "APPLIED" && op.status !== "ROLLED_BACK") continue;
    const opTime =
      op.createdAt instanceof Date
        ? op.createdAt.getTime()
        : new Date(op.createdAt).getTime();
    if (Number.isFinite(opTime) && Number.isFinite(scanTime) && opTime > scanTime) {
      modifiedSince.add(op.path);
    }
  }

  const filesModifiedSinceScan = Array.from(modifiedSince).sort();
  if (filesModifiedSinceScan.length > 0) {
    return {
      scanId: intelligence.scanId,
      scannedAt: intelligence.scannedAt,
      isStale: true,
      staleReason: `${filesModifiedSinceScan.length} file(s) were modified after the last scan. Refresh Intelligence for updated symbol/dependency data.`,
      filesModifiedSinceScan,
    };
  }

  return {
    scanId: intelligence.scanId,
    scannedAt: intelligence.scannedAt,
    isStale: false,
    staleReason: null,
    filesModifiedSinceScan: [],
  };
}

/**
 * Builds the Stage 9.2 structured multi-layer context bundle combining:
 * 1. Project Context (freshness, symbol highlights, env var NAMES, testing setup)
 * 2. Conversation Context (user-submitted decisions & constraints)
 * 3. Task Context (active plan progress, completed/failed tasks, modified files)
 * 4. Execution Context (active run status, recent errors, recovery attempts)
 *
 * Strictly budgeted and deduplicated; never exposes secret values.
 */
export function buildMultiLayerContextBundle(input: {
  query: string;
  intelligence: ProjectIntelligence | null;
  recentFileOperations?: Array<{
    path: string;
    createdAt: Date | string;
    status: string;
  }>;
  conversationDecisions?: ConversationDecisionSnapshot[];
  activeTask?: TaskContextSnapshot | null;
  activeExecution?: ExecutionContextSnapshot | null;
  maxTokens?: number;
}): MultiLayerContextBundle {
  const maxTokens = input.maxTokens ?? 1200;
  const freshness = detectContextFreshness({
    intelligence: input.intelligence,
    recentFileOperations: input.recentFileOperations ?? [],
  });

  const projectHighlights: string[] = [];
  if (input.intelligence) {
    const { symbolIndex, envVariableNames, testingInfrastructure } =
      input.intelligence;

    if (symbolIndex && symbolIndex.totalSymbols > 0) {
      const graph = createRelationshipGraph(input.intelligence);
      const tokens = input.query
        .toLowerCase()
        .split(/[^a-z0-9_]+/)
        .filter((t) => t.length >= 3);
      const matchedSymbols = new Map<string, string>();
      for (const tok of tokens.slice(0, 6)) {
        for (const sym of graph.searchSymbols(tok, 8)) {
          if (!matchedSymbols.has(`${sym.path}:${sym.name}`)) {
            matchedSymbols.set(
              `${sym.path}:${sym.name}`,
              `${sym.kind} ${sym.name} (${sym.path}:${sym.line})`
            );
          }
          if (matchedSymbols.size >= 15) break;
        }
        if (matchedSymbols.size >= 15) break;
      }

      if (matchedSymbols.size > 0) {
        projectHighlights.push(
          `Relevant Symbols: ${Array.from(matchedSymbols.values()).join("; ")}`
        );
      } else {
        projectHighlights.push(
          `Symbol Index: ${symbolIndex.totalSymbols} symbols indexed across ${symbolIndex.astParsedFiles} AST-parsed file(s)`
        );
      }
    }

    if (envVariableNames && envVariableNames.length > 0) {
      projectHighlights.push(
        `Referenced Env Vars (names only, no values): ${envVariableNames
          .slice(0, 25)
          .map((e) => e.name)
          .join(", ")}`
      );
    }

    if (testingInfrastructure) {
      const parts: string[] = [];
      if (testingInfrastructure.frameworks.length > 0) {
        parts.push(`frameworks=[${testingInfrastructure.frameworks.join(", ")}]`);
      }
      parts.push(`testFiles=${testingInfrastructure.testFiles.length}`);
      const scriptNames = Object.keys(testingInfrastructure.testScripts);
      if (scriptNames.length > 0) {
        parts.push(`scripts=[${scriptNames.join(", ")}]`);
      }
      projectHighlights.push(`Testing Setup: ${parts.join(", ")}`);
    }
  }

  const lines: string[] = ["[STAGE 9 MULTI-LAYER CONTEXT]"];

  if (freshness.isStale) {
    lines.push(`Context Freshness: STALE — ${freshness.staleReason}`);
    if (freshness.filesModifiedSinceScan.length > 0) {
      lines.push(
        `Modified Since Scan: ${freshness.filesModifiedSinceScan.slice(0, 12).join(", ")}`
      );
    }
  } else {
    lines.push(`Context Freshness: CURRENT (scan ${freshness.scanId})`);
  }

  for (const h of projectHighlights) {
    lines.push(h);
  }

  const decisions = (input.conversationDecisions ?? []).slice(0, 8);
  if (decisions.length > 0) {
    lines.push("Conversation Decisions:");
    for (const d of decisions) {
      const outcome = d.selectedOptionLabel
        ? `selected="${d.selectedOptionLabel}"`
        : d.userResponse
          ? `response="${d.userResponse.slice(0, 100)}"`
          : `status=${d.status}`;
      lines.push(`  - ${d.title}: ${outcome}`);
    }
  }

  if (input.activeTask) {
    const t = input.activeTask;
    lines.push(
      `Active Task Plan: "${t.title}" (status=${t.status}; completed=${t.completedTasks.length}; failed=${t.failedTasks.length}; pending=${t.pendingTasks.length})`
    );
    if (t.failedTasks.length > 0) {
      lines.push(`  Failed Tasks: ${t.failedTasks.slice(0, 5).join(", ")}`);
    }
    if (t.modifiedFiles.length > 0) {
      lines.push(`  Modified Files: ${t.modifiedFiles.slice(0, 10).join(", ")}`);
    }
    if (t.lastVerificationSummary) {
      lines.push(`  Last Verification: ${t.lastVerificationSummary}`);
    }
  }

  if (input.activeExecution) {
    const ex = input.activeExecution;
    lines.push(
      `Active Execution: ${ex.executionId} (status=${ex.status}; recoveryAttempts=${ex.recoveryAttempts}${ex.currentTaskTitle ? `; currentTask="${ex.currentTaskTitle}"` : ""})`
    );
    if (ex.recentErrors.length > 0) {
      lines.push(`  Recent Errors: ${ex.recentErrors.slice(0, 3).join(" | ")}`);
    }
  }

  let formattedSection = redactSecretsFromContext(lines.join("\n"));
  const maxChars = maxTokens * 4;
  if (formattedSection.length > maxChars) {
    formattedSection = `${formattedSection.slice(0, maxChars)}\n[...multi-layer context truncated to budget...]`;
  }

  return {
    freshness,
    projectHighlights,
    conversationDecisions: decisions,
    activeTask: input.activeTask ?? null,
    activeExecution: input.activeExecution ?? null,
    formattedSection,
    estimatedTokens: Math.ceil(formattedSection.length / 4),
  };
}
