import type {
  ImpactAnalysisReport,
  ProjectIntelligence,
} from "@/lib/codebase/types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";

/**
 * Generates an evidence-based impact analysis report for a list of target files
 * or a free-text topic/request before generating or approving a plan.
 */
export function runImpactAnalysis(input: {
  intelligence: ProjectIntelligence;
  targetFiles?: string[];
  topic?: string;
}): ImpactAnalysisReport {
  const graph = createRelationshipGraph(input.intelligence);
  const targets = new Set<string>();

  for (const rawPath of input.targetFiles ?? []) {
    const trimmed = rawPath.trim().replace(/^\/+/, "");
    if (trimmed) targets.add(trimmed);
  }

  if (input.topic && input.topic.trim()) {
    for (const rel of graph.findRelatedFilesByTopic(input.topic, 12)) {
      targets.add(rel);
    }
  }

  return graph.traceImpact(Array.from(targets));
}

/**
 * Formats an ImpactAnalysisReport into a compact text block suitable for
 * inclusion in Gemini planning prompts.
 */
export function formatImpactSummaryForPrompt(
  report: ImpactAnalysisReport
): string {
  const lines: string[] = [
    `[IMPACT ANALYSIS — risk=${report.riskLevel.toUpperCase()}]`,
    `Target Files (${report.targetFiles.length}): ${report.targetFiles.slice(0, 12).join(", ") || "none"}`,
  ];

  if (report.isEntryPoint) {
    lines.push("Entry-point status: application entry point");
  }
  if (report.riskExplanation) {
    lines.push(`Risk explanation: ${report.riskExplanation}`);
  }
  if (report.directImporters.length > 0) {
    lines.push(
      `Direct Importers (${report.directImporters.length}): ${report.directImporters.slice(0, 10).join(", ")}`
    );
  }
  if (report.transitiveDependents.length > 0) {
    lines.push(
      `Transitive Dependents (${report.transitiveDependents.length}): ${report.transitiveDependents
        .slice(0, 10)
        .map((d) => `${d.path} (depth ${d.depth})`)
        .join(", ")}`
    );
  }
  if (report.affectedApiRoutes.length > 0) {
    lines.push(
      `Affected API Routes: ${report.affectedApiRoutes
        .slice(0, 8)
        .map((r) => `${r.methods.join(",") || "ALL"} ${r.routePath}`)
        .join(", ")}`
    );
  }
  if (report.affectedDatabaseSchemas.length > 0) {
    lines.push(
      `Affected DB Schemas: ${report.affectedDatabaseSchemas
        .map((s) => `${s.path} (${s.kind})`)
        .join(", ")}`
    );
  }
  if (report.affectedTests.length > 0) {
    lines.push(
      `Affected Tests (${report.affectedTests.length}): ${report.affectedTests.slice(0, 8).join(", ")}`
    );
  }
  if (report.potentialBreakingChanges.length > 0) {
    lines.push("Potential Breaking Changes:");
    for (const bc of report.potentialBreakingChanges) {
      lines.push(`  - ${bc}`);
    }
  }
  if (report.verificationStrategy.length > 0) {
    lines.push("Recommended Verification:");
    for (const step of report.verificationStrategy) {
      lines.push(`  - ${step}`);
    }
  }

  return lines.join("\n");
}
