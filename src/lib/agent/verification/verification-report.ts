import {
  computeOverallVerificationStatus,
  computeVerificationSummary,
} from "@/lib/agent/verification/verification-lifecycle";
import type {
  BaselineAvailabilityStatus,
  VerificationAdapterCapability,
  VerificationCheckResultDTO,
  VerificationReportDTO,
  VerificationReportFailureEntry,
  VerificationRunStatus,
} from "@/lib/agent/verification/verification-types";

export function buildVerificationReport(input: {
  runId: string;
  projectId: string;
  changeSetId: string | null;
  checks: VerificationCheckResultDTO[];
  affectedFiles: string[];
  affectedModules: string[];
  baselineStatus: BaselineAvailabilityStatus;
  baselineRunId: string | null;
  baselineSource: string | null;
  baselineRecordedAt: string | null;
  capability: VerificationAdapterCapability;
  runCancelled?: boolean;
  overallStatusOverride?: VerificationRunStatus;
  durationMs?: number | null;
}): VerificationReportDTO {
  const summary = computeVerificationSummary(input.checks, input.durationMs);
  const overallStatus =
    input.overallStatusOverride ??
    computeOverallVerificationStatus({
      checks: input.checks,
      runCancelled: input.runCancelled,
    });

  const checksExecuted: VerificationReportDTO["checksExecuted"] = [];
  const checksNotExecuted: VerificationReportDTO["checksNotExecuted"] = [];

  const newFailures: VerificationReportFailureEntry[] = [];
  const preExistingFailures: VerificationReportFailureEntry[] = [];
  const possiblyRelatedRegressions: VerificationReportFailureEntry[] = [];
  const unknownFailures: VerificationReportFailureEntry[] = [];

  for (const c of input.checks) {
    if (
      c.status === "passed" ||
      c.status === "failed" ||
      c.status === "timed_out"
    ) {
      checksExecuted.push({
        checkKey: c.checkKey,
        name: c.name,
        category: c.category,
        command: c.displayCommand,
        status: c.status,
        required: c.required,
        durationMs: c.durationMs,
        exitCode: c.exitCode,
      });
    } else {
      checksNotExecuted.push({
        checkKey: c.checkKey,
        name: c.name,
        category: c.category,
        command: c.displayCommand,
        status: c.status,
        required: c.required,
        reason: c.summary || c.errorMessage || `Status: ${c.status}`,
      });
    }

    if (c.status === "failed" || c.status === "timed_out") {
      const fa = c.failureAnalysis;
      const entry: VerificationReportFailureEntry = {
        checkKey: c.checkKey,
        checkName: c.name,
        command: c.displayCommand,
        category: c.category,
        required: c.required,
        errorCategory: fa?.errorCategory ?? (c.timedOut ? "timeout" : "unknown"),
        classification: fa?.classification ?? "unknown_origin",
        summary: fa?.summary ?? c.summary ?? `${c.name} failed.`,
        failedTests: fa?.failedTests ?? [],
        relevantFiles: fa?.relevantFiles ?? [],
        relatedChangedFiles: fa?.relatedChangedFiles ?? [],
        evidence: fa?.evidence ?? [],
      };

      switch (entry.classification) {
        case "new_failure":
          newFailures.push(entry);
          break;
        case "pre_existing_failure":
          preExistingFailures.push(entry);
          break;
        case "possibly_related_regression":
          possiblyRelatedRegressions.push(entry);
          break;
        case "unknown_origin":
        default:
          unknownFailures.push(entry);
          break;
      }
    }
  }

  const baselineNotes: string[] = [];
  const regressionAttributionLimited =
    input.baselineStatus === "missing" || input.baselineStatus === "incomplete";

  if (input.baselineStatus === "missing") {
    baselineNotes.push(
      "No baseline verification run was available; failures cannot be proven pre-existing."
    );
  } else if (input.baselineStatus === "incomplete") {
    baselineNotes.push(
      "Baseline verification run is incomplete; regression attribution is limited."
    );
  } else if (input.baselineStatus === "available" && input.baselineRunId) {
    baselineNotes.push(
      `Compared against baseline run ${input.baselineRunId}${input.baselineRecordedAt ? ` (${input.baselineRecordedAt})` : ""}.`
    );
  }

  const recommendations: string[] = [];
  if (newFailures.length > 0) {
    recommendations.push(
      `Resolve ${newFailures.length} new failure(s) before merging or marking the Change Set ready.`
    );
  }
  if (possiblyRelatedRegressions.length > 0) {
    recommendations.push(
      `Review ${possiblyRelatedRegressions.length} possibly related regression(s) against the modified files.`
    );
  }
  if (preExistingFailures.length > 0) {
    recommendations.push(
      `${preExistingFailures.length} failure(s) matched verified baseline evidence and should be tracked separately rather than ignored.`
    );
  }
  if (unknownFailures.length > 0 && regressionAttributionLimited) {
    recommendations.push(
      "Run a clean baseline verification on the unmodified branch to improve regression attribution."
    );
  }
  if (summary.requiredSkippedOrMissing > 0) {
    recommendations.push(
      `${summary.requiredSkippedOrMissing} required check(s) were skipped, cancelled, or unavailable. Run them before treating this change as verified.`
    );
  }
  if (summary.timedOut > 0) {
    recommendations.push(
      `${summary.timedOut} check(s) timed out. Inspect for slow commands, hanging handles, or increase timeout if justified.`
    );
  }
  if (!input.capability.canExecuteServerSide) {
    recommendations.push(...input.capability.limitations);
  }
  if (
    overallStatus === "passed" &&
    recommendations.length === 0 &&
    summary.total > 0
  ) {
    recommendations.push(
      "All scheduled verification checks passed with exit code 0."
    );
  }

  return {
    runId: input.runId,
    projectId: input.projectId,
    changeSetId: input.changeSetId,
    overallStatus,
    summary,
    checksExecuted,
    checksNotExecuted,
    newFailures,
    preExistingFailures,
    possiblyRelatedRegressions,
    unknownFailures,
    baseline: {
      status: input.baselineStatus,
      baselineRunId: input.baselineRunId,
      source: input.baselineSource,
      recordedAt: input.baselineRecordedAt,
      regressionAttributionLimited,
      notes: baselineNotes,
    },
    affectedFiles: input.affectedFiles,
    affectedModules: input.affectedModules,
    capability: input.capability,
    recommendations,
    generatedAt: new Date().toISOString(),
  };
}
