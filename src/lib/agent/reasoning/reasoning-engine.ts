import type { ProjectIntelligence } from "@/lib/codebase/types";
import type {
  AgentContextSummary,
  AgentReasoningResult,
  ClassifiedIntent,
  RetrievedFileSnippet,
} from "@/lib/agent/types";
import type { UnifiedProjectSession } from "@/lib/projects/types";

export interface RunReasoningInput {
  intent: ClassifiedIntent;
  session: UnifiedProjectSession;
  intelligence: ProjectIntelligence | null;
  retrievedSnippets: RetrievedFileSnippet[];
  contextSummary: AgentContextSummary;
}

/**
 * Structured internal reasoning workflow (Steps 1–8).
 * Produces concise, auditable findings without exposing private chain-of-thought.
 */
export function runAgentReasoning(
  input: RunReasoningInput
): AgentReasoningResult {
  const { intent, session, intelligence, retrievedSnippets, contextSummary } =
    input;

  const evidenceSummary: string[] = [];
  const identifiedRisks: string[] = [];
  const missingInformation: string[] = [...intent.missingInformation];
  const limitations: string[] = [...contextSummary.limitations];

  // Step 2: Scan status check
  if (intelligence) {
    evidenceSummary.push(
      `Loaded Stage 2 scan (${intelligence.completeness}) covering ${intelligence.statistics.totalFilesIndexed} files (${intelligence.statistics.filesAnalyzedForContent} content-analyzed).`
    );
    if (intelligence.completeness !== "complete") {
      missingInformation.push(
        `Project scan completeness is "${intelligence.completeness}". Some imports or files may not have been analyzed.`
      );
    }
  } else {
    evidenceSummary.push(
      `No Stage 2 intelligence scan is available yet. Using Stage 1 structure snapshot (${session.structure.totalFiles} files).`
    );
    missingInformation.push(
      "Run a Codebase Scan for full import graph, dependency, and entry-point evidence."
    );
  }

  // Step 4: Retrieved file evidence
  const retrievedCount = retrievedSnippets.filter(
    (s) => s.retrievalStatus === "retrieved" || s.retrievalStatus === "truncated"
  ).length;
  evidenceSummary.push(
    `Retrieved ${retrievedCount} of ${retrievedSnippets.length} candidate source file(s) from ${session.source} storage.`
  );

  // Step 5: Layer identification
  const relevantArchitectureLayers =
    intent.relevantLayers.length > 0
      ? intent.relevantLayers
      : (intelligence?.architecture.layers.slice(0, 4).map((l) => l.id) ?? []);

  // Step 6 & 7: Source-specific risks and missing info
  if (session.source === "local" && contextSummary.sourceStatus === "needs_reconnect") {
    identifiedRisks.push(
      "Browser local folder handle is not currently attached; answers cannot inspect live local source contents until reconnected."
    );
  }
  if (session.source === "github") {
    identifiedRisks.push(
      "GitHub repository access is strictly read-only. Future edits cannot be pushed from PATCH Stage 3."
    );
  }
  if (session.source === "created") {
    evidenceSummary.push(
      "Created project uses PATCH database-backed virtual storage (ProjectFile), not a local filesystem directory."
    );
  }
  if (intent.relevantLayers.includes("auth")) {
    identifiedRisks.push(
      "Authentication changes carry security risks (session handling, token expiration, access control)."
    );
  }
  if (intent.relevantLayers.includes("database")) {
    identifiedRisks.push(
      "Database schema changes require careful migrations and backward compatibility checks."
    );
  }
  if (contextSummary.budget.filesTruncated > 0) {
    missingInformation.push(
      `${contextSummary.budget.filesTruncated} retrieved file(s) were truncated to fit the context token budget.`
    );
  }
  if (contextSummary.missingFiles.length > 0) {
    missingInformation.push(
      `${contextSummary.missingFiles.length} candidate file(s) could not be retrieved (${contextSummary.missingFiles.slice(0, 4).join(", ")}).`
    );
  }

  // Step 8: Decide whether to emit a structured implementation plan
  const shouldProducePlan =
    intent.requiresCodeChange ||
    intent.category === "feature_request" ||
    intent.category === "planning_request" ||
    intent.category === "refactoring";

  return {
    intent,
    evidenceSummary,
    relevantArchitectureLayers,
    identifiedRisks: Array.from(new Set(identifiedRisks)),
    limitations: Array.from(new Set(limitations)),
    missingInformation: Array.from(new Set(missingInformation)),
    shouldProducePlan,
    contextSummary,
  };
}
