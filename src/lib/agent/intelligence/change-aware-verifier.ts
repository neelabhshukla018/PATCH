import type { ProjectIntelligence } from "@/lib/codebase/types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import type { AgentVerificationStatus } from "@/lib/agent/engine/execution-types";

export interface ChangeAwareTestPlan {
  changedFiles: string[];
  recommendedTestFiles: string[];
  recommendedChecks: string[];
  riskLevel: "low" | "medium" | "high";
  reason: string;
}

export type CompletionClassification =
  | "verified"
  | "partially_verified"
  | "completed_unverified"
  | "failed"
  | "blocked";

/**
 * Selects relevant test files and verification checks based on the actual
 * project intelligence graph and the list of changed files.
 */
export function buildChangeAwareTestPlan(input: {
  intelligence: ProjectIntelligence | null;
  changedFiles: string[];
}): ChangeAwareTestPlan {
  const { intelligence, changedFiles } = input;
  if (!intelligence || changedFiles.length === 0) {
    return {
      changedFiles,
      recommendedTestFiles: [],
      recommendedChecks: [],
      riskLevel: changedFiles.length > 3 ? "medium" : "low",
      reason: intelligence
        ? "No modified files recorded for targeted test selection."
        : "No project intelligence scan available; using default verification discovery.",
    };
  }

  const graph = createRelationshipGraph(intelligence);
  const impact = graph.traceImpact(changedFiles);
  const recommendedChecks: string[] = [];
  const scripts = intelligence.availableScripts ?? {};

  if (scripts.typecheck) recommendedChecks.push("typecheck");
  if (scripts.lint) recommendedChecks.push("lint");
  if (
    impact.affectedTests.length > 0 ||
    (scripts.test && !/no test specified/i.test(scripts.test.command))
  ) {
    recommendedChecks.push("test");
  }
  if (impact.riskLevel === "high" && scripts.build) {
    recommendedChecks.push("build");
  }

  const reason =
    impact.affectedTests.length > 0
      ? `Selected ${impact.affectedTests.length} test file(s) related to ${changedFiles.length} changed file(s) (risk: ${impact.riskLevel}).`
      : `No direct test files mapped via the dependency graph; risk level is ${impact.riskLevel}.`;

  return {
    changedFiles,
    recommendedTestFiles: impact.affectedTests,
    recommendedChecks,
    riskLevel: impact.riskLevel,
    reason,
  };
}

/**
 * Strictly classifies overall completion status so unverified or failed work
 * is NEVER falsely reported as verified.
 */
export function classifyCompletionStatus(input: {
  executionStatus: string;
  tasksFailed: number;
  tasksBlocked: number;
  verifications: Array<{ status: AgentVerificationStatus }>;
}): CompletionClassification {
  if (input.tasksFailed > 0 || input.executionStatus === "failed") {
    return "failed";
  }
  if (input.executionStatus === "awaiting_approval" || input.tasksBlocked > 0) {
    return "blocked";
  }

  const anyFailed = input.verifications.some((v) => v.status === "failed");
  if (anyFailed) return "failed";

  const passedCount = input.verifications.filter((v) => v.status === "passed").length;
  const skippedOrMissingCount = input.verifications.filter(
    (v) => v.status === "skipped" || v.status === "not_available" || v.status === "pending"
  ).length;

  if (passedCount > 0 && skippedOrMissingCount === 0) {
    return "verified";
  }
  if (passedCount > 0 && skippedOrMissingCount > 0) {
    return "partially_verified";
  }
  return "completed_unverified";
}
