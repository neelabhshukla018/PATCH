import type { ProjectIntelligence } from "@/lib/codebase/types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import { diagnoseExecutionErrors } from "@/lib/agent/intelligence/error-intelligence";
import type {
  BaselineAvailabilityStatus,
  VerificationFailureAnalysisDTO,
  VerificationFailureClassification,
} from "@/lib/agent/verification/verification-types";

export interface BaselineCheckEvidence {
  checkKey: string;
  status: string;
  failureSignature?: string | null;
  failedTests?: string[];
}

export interface BaselineRunContext {
  status: BaselineAvailabilityStatus;
  baselineRunId: string | null;
  source: string | null;
  recordedAt: string | null;
  checks: BaselineCheckEvidence[];
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

function extractFailedTestNames(stdout: string, stderr: string): string[] {
  const combined = `${stderr}\n${stdout}`;
  const names = new Set<string>();
  for (const rawLine of combined.split(/\r?\n/)) {
    const line = rawLine.trim();
    const nodeMatch = line.match(/^[✖×]\s+(.+?)(?:\s+\(\d+(?:\.\d+)?ms\))?$/);
    if (nodeMatch && !/^failing tests:$/i.test(nodeMatch[1].trim())) {
      names.add(nodeMatch[1].trim());
      continue;
    }
    const jestMatch = line.match(/^(?:●|FAIL|FAILED)\s+(.+)$/);
    if (jestMatch) {
      names.add(jestMatch[1].trim().slice(0, 180));
      continue;
    }
    const pytestMatch = line.match(/^FAILED\s+([^\s]+::[^\s]+)/);
    if (pytestMatch) {
      names.add(pytestMatch[1].trim());
    }
  }
  return Array.from(names).slice(0, 30);
}

/**
 * Analyzes a failed verification check using Stage 9 error intelligence,
 * Stage 9.1 dependency graph, and strict baseline-aware regression rules.
 *
 * Honesty rules:
 * - Never claims a failure is pre-existing without verified baseline evidence.
 * - Never treats missing or incomplete baseline as a passing baseline.
 * - Never claims textual similarity proves causality.
 */
export function analyzeVerificationFailure(input: {
  checkKey: string;
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  errorMessage?: string | null;
  timedOut?: boolean;
  changedFiles?: string[];
  affectedModules?: string[];
  intelligence?: ProjectIntelligence | null;
  baseline?: BaselineRunContext | null;
}): VerificationFailureAnalysisDTO {
  const changedFiles = (input.changedFiles ?? []).map(normalizePath);
  const changedSet = new Set(changedFiles);

  const diagnosis = diagnoseExecutionErrors({
    errorMessage:
      input.errorMessage ||
      (input.timedOut
        ? `Check "${input.command}" timed out.`
        : `Check "${input.command}" exited with code ${input.exitCode ?? "unknown"}.`),
    stdout: input.stdout,
    stderr: input.stderr,
    recentlyModifiedFiles: changedFiles,
  });

  const failedTests = extractFailedTestNames(input.stdout, input.stderr);
  const errorFiles = Array.from(
    new Set(
      diagnosis.errors
        .map((e) => (e.file ? normalizePath(e.file) : null))
        .filter((f): f is string => Boolean(f))
    )
  );

  // Determine related changed files via exact match or dependency graph (not guesswork)
  const relatedChanged = new Set<string>();
  const evidence: string[] = [];
  const limitations: string[] = [];

  for (const ef of errorFiles) {
    if (changedSet.has(ef)) {
      relatedChanged.add(ef);
      evidence.push(`Error directly references changed file "${ef}".`);
    }
  }

  if (input.intelligence && changedFiles.length > 0 && errorFiles.length > 0) {
    const graph = createRelationshipGraph(input.intelligence);
    const impact = graph.traceImpact(changedFiles);
    const impactedSet = new Set(
      [
        ...impact.directImporters,
        ...impact.transitiveDependents.map((d) => d.path),
        ...impact.affectedTests,
      ].map(normalizePath)
    );
    for (const ef of errorFiles) {
      if (!changedSet.has(ef) && impactedSet.has(ef)) {
        evidence.push(
          `Error file "${ef}" depends on or tests a changed file according to the dependency graph.`
        );
        for (const dep of graph.getDependenciesOf(ef)) {
          const normDep = normalizePath(dep);
          if (changedSet.has(normDep)) relatedChanged.add(normDep);
        }
      }
    }
  } else if (errorFiles.length > 0 && !input.intelligence) {
    limitations.push(
      "No AST/dependency scan available; transitive dependency mapping could not be performed."
    );
  }

  if (errorFiles.length === 0) {
    limitations.push(
      "Failure output did not contain specific file paths; direct file attribution is unavailable."
    );
  }

  if (input.timedOut) {
    evidence.push(`Command "${input.command}" exceeded its timeout limit.`);
  } else if (input.exitCode !== null) {
    evidence.push(`Command "${input.command}" exited with code ${input.exitCode}.`);
  }

  // Baseline regression classification
  const baseline = input.baseline ?? {
    status: "missing",
    baselineRunId: null,
    source: null,
    recordedAt: null,
    checks: [],
  };

  let classification: VerificationFailureClassification = "unknown_origin";
  let matchedSignature = false;
  let verifiedBaseline = false;
  let baselineNote = "";

  if (baseline.status === "missing" || !baseline.baselineRunId) {
    classification = "unknown_origin";
    baselineNote =
      "No baseline verification run is available; regression attribution is limited.";
    limitations.push(baselineNote);
  } else if (baseline.status === "incomplete") {
    classification = "unknown_origin";
    baselineNote =
      "Baseline run is incomplete (cancelled, timed out, or missing checks); cannot reliably classify regression origin.";
    limitations.push(baselineNote);
  } else if (baseline.status === "not_applicable") {
    classification = "unknown_origin";
    baselineNote = "Baseline comparison is not applicable for this run.";
  } else {
    const baseCheck = baseline.checks.find((c) => c.checkKey === input.checkKey);
    if (!baseCheck) {
      classification = "unknown_origin";
      baselineNote = `Baseline run ${baseline.baselineRunId} did not include check "${input.checkKey}".`;
      limitations.push(baselineNote);
    } else if (baseCheck.status === "passed") {
      verifiedBaseline = true;
      classification =
        relatedChanged.size > 0 || errorFiles.length === 0
          ? "new_failure"
          : "possibly_related_regression";
      baselineNote = `Check "${input.checkKey}" passed in baseline run ${baseline.baselineRunId} (${baseline.recordedAt ?? "unknown time"}).`;
      evidence.push(baselineNote);
    } else if (baseCheck.status === "failed" || baseCheck.status === "timed_out") {
      const sigMatches =
        Boolean(baseCheck.failureSignature) &&
        baseCheck.failureSignature === diagnosis.failureSignature;
      const testOverlap =
        failedTests.length > 0 &&
        Array.isArray(baseCheck.failedTests) &&
        failedTests.some((t) => baseCheck.failedTests!.includes(t));

      if (sigMatches || testOverlap) {
        matchedSignature = true;
        verifiedBaseline = true;
        classification = "pre_existing_failure";
        baselineNote = `Matching failure evidence found in baseline run ${baseline.baselineRunId} (${baseline.recordedAt ?? "unknown time"}).`;
        evidence.push(baselineNote);
      } else {
        classification = "possibly_related_regression";
        baselineNote = `Check "${input.checkKey}" also failed in baseline run ${baseline.baselineRunId}, but the failure signature differs; cannot confirm it is pre-existing.`;
        evidence.push(baselineNote);
        limitations.push(baselineNote);
      }
    } else {
      classification = "unknown_origin";
      baselineNote = `Baseline check "${input.checkKey}" had non-definitive status "${baseCheck.status}".`;
      limitations.push(baselineNote);
    }
  }

  return {
    errorCategory: input.timedOut ? "timeout" : diagnosis.primaryCategory,
    classification,
    summary: input.timedOut
      ? `Check timed out: ${input.command}`
      : diagnosis.summary,
    failedTests,
    relevantFiles: errorFiles.slice(0, 20),
    relatedChangedFiles: Array.from(relatedChanged).slice(0, 20),
    affectedModules: input.affectedModules ?? [],
    evidence,
    limitations,
    failureSignature: diagnosis.failureSignature,
    sensitiveAreaAffected: diagnosis.shouldEscalate,
    baselineEvidence: {
      status: baseline.status,
      baselineRunId: baseline.baselineRunId,
      baselineRecordedAt: baseline.recordedAt,
      matchedSignature,
      verified: verifiedBaseline,
      note: baselineNote,
    },
  };
}
