import type {
  ChangeSetConflict,
  ChangeSetImpactSummary,
  ChangeSetOperation,
} from "@/lib/agent/changes/change-set-types";
import type {
  FileRiskAssessment,
  FileRiskLevel,
  RiskFinding,
} from "@/lib/agent/changes/review-types";

const RISK_RANK: Record<FileRiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

function elevateRisk(current: FileRiskLevel, candidate: FileRiskLevel): FileRiskLevel {
  return RISK_RANK[candidate] > RISK_RANK[current] ? candidate : current;
}

function isTestFilePath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    /(^|\/)(__tests__|tests|test|spec)\//.test(lower) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(lower) ||
    /_test\.(go|py)$/.test(lower)
  );
}

/**
 * Computes an evidence-based risk assessment for a single Change Set item.
 *
 * Explicitly separates:
 * - `confirmed`: directly observed from Stage 10.1 impact analysis, Stage 10.3
 *   conflict detection, diff stats, or security checks.
 * - `inferred`: heuristic warnings based on file path/category (never used to
 *   auto-reject harmless changes).
 */
export function assessFileRisk(input: {
  path: string;
  newPath: string | null;
  operation: ChangeSetOperation;
  addedLines: number;
  removedLines: number;
  taskKey: string | null;
  planTitle: string | null;
  isSensitive: boolean;
  isBinary: boolean;
  impactSummary: ChangeSetImpactSummary | null;
  conflicts: ChangeSetConflict[];
}): FileRiskAssessment {
  const findings: RiskFinding[] = [];
  let level: FileRiskLevel = "low";
  const target = input.newPath ?? input.path;
  const lower = target.toLowerCase();
  const isTestFile = isTestFilePath(input.path);

  const push = (finding: RiskFinding) => {
    findings.push(finding);
    level = elevateRisk(level, finding.severity);
  };

  // 1. Confirmed conflict/validation findings (Stage 10.3)
  const blockingConflicts = input.conflicts.filter((c) => c.severity === "blocking");
  const warningConflicts = input.conflicts.filter((c) => c.severity === "warning");

  if (blockingConflicts.length > 0) {
    push({
      code: "BLOCKING_CONFLICT",
      severity: "critical",
      source: "confirmed",
      message: `${blockingConflicts.length} blocking conflict(s) detected: ${blockingConflicts[0].message}`,
    });
  } else if (warningConflicts.length > 0) {
    push({
      code: "VALIDATION_WARNING",
      severity: "medium",
      source: "confirmed",
      message: `${warningConflicts.length} validation warning(s): ${warningConflicts[0].message}`,
    });
  }

  // 2. Confirmed sensitive path block
  if (input.isSensitive) {
    push({
      code: "SENSITIVE_FILE",
      severity: "critical",
      source: "confirmed",
      message: "Path matches sensitive/secret file protection rules; content preview is redacted.",
    });
  }

  // 3. Confirmed Stage 10.1 impact evidence
  const impact = input.impactSummary;
  const matchedImporters = impact
    ? impact.directImporters.filter(
        (imp) => imp.length > 0
      )
    : [];
  const matchedRoutes = impact?.affectedApiRoutes ?? [];
  const matchedSchemas = impact?.affectedDatabaseSchemas ?? [];
  const matchedTests = impact?.affectedTests ?? [];

  const fileInTargetImpact = Boolean(
    impact &&
      (impact.targetFiles.includes(input.path) ||
        (input.newPath && impact.targetFiles.includes(input.newPath)))
  );

  if (fileInTargetImpact && matchedImporters.length > 0) {
    push({
      code: "AFFECTED_DEPENDENTS",
      severity: matchedImporters.length >= 5 ? "high" : "medium",
      source: "confirmed",
      message: `Change Set impacts ${matchedImporters.length} direct importer(s) in the project dependency graph.`,
    });
  }

  if (input.operation === "delete" && !isTestFile) {
    push({
      code: "FILE_DELETION",
      severity: "high",
      source: "confirmed",
      message: "Destructive deletion removes this file from the workspace (requires confirmation).",
    });
  }

  const totalChanged = input.addedLines + input.removedLines;
  if (totalChanged >= 250) {
    push({
      code: "LARGE_MODIFICATION",
      severity: totalChanged >= 600 ? "high" : "medium",
      source: "confirmed",
      message: `Large change (${input.addedLines} added, ${input.removedLines} removed lines) warrants careful review.`,
    });
  }

  if (input.isBinary) {
    push({
      code: "BINARY_CHANGE",
      severity: "medium",
      source: "confirmed",
      message: "Binary file change cannot be inspected line by line; verify metadata and hashes.",
    });
  }

  // 4. Inferred domain heuristics (never auto-reject; clearly marked inferred)
  if (
    /(^|\/)(auth|login|session|permission|rbac|oauth|middleware|security)\b/.test(lower) &&
    !isTestFile
  ) {
    push({
      code: "AUTH_AREA",
      severity: "medium",
      source: "inferred",
      message: "File path suggests authentication, authorization, or security-sensitive logic.",
    });
  }

  if (/(\.prisma$|\/migrations\/|schema\.sql$)/.test(lower)) {
    push({
      code: "DATABASE_SCHEMA",
      severity: "high",
      source: "inferred",
      message: "Database schema or migration file change — check backward compatibility and data safety.",
    });
  }

  if (/(^|\/)api\/|route\.[cm]?[jt]s$/.test(lower) && !isTestFile) {
    push({
      code: "API_CONTRACT",
      severity: "medium",
      source: "inferred",
      message: "API route file — verify request/response contract and authorization checks.",
    });
  }

  if (
    /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml|cargo\.toml|go\.mod)$/.test(
      lower
    )
  ) {
    push({
      code: "DEPENDENCY_CHANGE",
      severity: "medium",
      source: "inferred",
      message: "Dependency manifest or lockfile modification.",
    });
  }

  if (
    /(^|\/)(next\.config|tsconfig|eslint\.config|prisma\.config|dockerfile|\.github\/)/.test(
      lower
    )
  ) {
    push({
      code: "CONFIG_CHANGE",
      severity: "medium",
      source: "inferred",
      message: "Project build, tooling, or runtime configuration change.",
    });
  }

  if (
    !isTestFile &&
    input.operation !== "delete" &&
    impact &&
    fileInTargetImpact &&
    matchedTests.length === 0
  ) {
    push({
      code: "NO_TESTS_MAPPED",
      severity: "low",
      source: "inferred",
      message: "No affected tests were linked in the latest Stage 10.1 impact scan.",
    });
  }

  const validationState: FileRiskAssessment["validationState"] =
    blockingConflicts.length > 0
      ? "conflict"
      : warningConflicts.length > 0
        ? "warning"
        : "clean";

  return {
    level,
    findings,
    directImporters: fileInTargetImpact ? matchedImporters : [],
    affectedApiRoutes: fileInTargetImpact ? matchedRoutes : [],
    affectedDatabaseSchemas: fileInTargetImpact ? matchedSchemas : [],
    affectedTests: fileInTargetImpact ? matchedTests : [],
    relatedTaskKey: input.taskKey,
    relatedPlanTitle: input.planTitle,
    validationState,
  };
}
