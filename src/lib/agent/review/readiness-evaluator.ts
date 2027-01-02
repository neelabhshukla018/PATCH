import type {
  EngineeringAggregationOutput,
} from "@/lib/agent/review/review-aggregator";
import type {
  EngineeringReadinessAssessment,
  EngineeringReadinessStatus,
  IntegrityDimensionResult,
  ReadinessReason,
} from "@/lib/agent/review/review-types";

const STATUS_SEVERITY: Record<EngineeringReadinessStatus, number> = {
  READY: 0,
  READY_WITH_LIMITATIONS: 1,
  INCOMPLETE: 2,
  NEEDS_ATTENTION: 3,
  BLOCKED: 4,
};

function worstStatus(statuses: EngineeringReadinessStatus[]): EngineeringReadinessStatus {
  let worst: EngineeringReadinessStatus = "READY";
  for (const s of statuses) {
    if (STATUS_SEVERITY[s] > STATUS_SEVERITY[worst]) worst = s;
  }
  return worst;
}

export interface EvaluateReadinessOptions {
  /**
   * When true (default), missing required approval blocks readiness if changes exist.
   */
  requireApproval?: boolean;
}

export function evaluateEngineeringReadiness(
  agg: EngineeringAggregationOutput,
  options: EvaluateReadinessOptions = {}
): EngineeringReadinessAssessment {
  const requireApproval = options.requireApproval ?? true;
  const reasons: ReadinessReason[] = [];
  const limitations: string[] = [...agg.limitations];
  const dimensions: IntegrityDimensionResult[] = [];

  const pushReason = (r: ReadinessReason) => {
    reasons.push(r);
  };

  // -------------------------------------------------------------------------
  // 1. Change Integrity
  // -------------------------------------------------------------------------
  const changeStatuses: EngineeringReadinessStatus[] = ["READY"];
  const changeReasonCodes: string[] = [];
  const changeEvIds = agg.changeSummary.entries.flatMap((e) => e.evidenceIds).slice(0, 12);

  if (agg.changeSummary.unknownOriginPaths.length > 0) {
    changeStatuses.push("READY_WITH_LIMITATIONS");
    changeReasonCodes.push("UNATTRIBUTED_CHANGES");
    pushReason({
      code: "UNATTRIBUTED_CHANGES",
      severity: "limitation",
      dimension: "change_integrity",
      message: `${agg.changeSummary.unknownOriginPaths.length} file change(s) have no linked Change Set or plan origin.`,
      evidenceIds: changeEvIds,
    });
  }
  if (!agg.changeSummary.diffStatsComplete && agg.changeSummary.entries.length > 0) {
    changeStatuses.push("READY_WITH_LIMITATIONS");
    changeReasonCodes.push("INCOMPLETE_DIFF_STATS");
    limitations.push("Line-level diff statistics were unavailable for some files.");
  }
  if (agg.changeSummary.unresolvedImpactWarnings.length > 0) {
    changeStatuses.push("NEEDS_ATTENTION");
    changeReasonCodes.push("UNRESOLVED_IMPACT_WARNINGS");
    pushReason({
      code: "UNRESOLVED_IMPACT_WARNINGS",
      severity: "warning",
      dimension: "change_integrity",
      message: `${agg.changeSummary.unresolvedImpactWarnings.length} unresolved impact-analysis warning(s) remain.`,
      evidenceIds: changeEvIds,
    });
  }
  const unassociated = agg.reviewAudit.unassociatedDecisions ?? [];
  if (unassociated.length > 0) {
    limitations.push(
      `${unassociated.length} historical decision(s) could not be reliably linked to the current workflow and were preserved for audit review.`
    );
  }
  const superseded = agg.reviewAudit.supersededDecisions ?? [];
  if (superseded.length > 0) {
    limitations.push(
      `${superseded.length} superseded historical decision(s) are preserved in audit evidence and excluded from active blockers.`
    );
  }
  if (agg.changeSummary.hashMismatches && agg.changeSummary.hashMismatches.length > 0) {
    changeStatuses.push("NEEDS_ATTENTION");
    changeReasonCodes.push("FILE_HASH_MISMATCH");
    pushReason({
      code: "FILE_HASH_MISMATCH",
      severity: "warning",
      dimension: "change_integrity",
      message: `${agg.changeSummary.hashMismatches.length} file hash mismatch(es) detected across sequential operations.`,
      evidenceIds: changeEvIds,
    });
  }
  const changeStatus = worstStatus(changeStatuses);
  dimensions.push({
    dimension: "change_integrity",
    status: changeStatus,
    reasonCodes: changeReasonCodes.length ? changeReasonCodes : ["CHANGES_CONSISTENT"],
    summary:
      changeStatus === "READY"
        ? `${agg.changeSummary.totalFilesChanged} file change(s) tracked consistently.`
        : `Change integrity status: ${changeStatus} (${changeReasonCodes.join(", ")}).`,
    evidenceIds: changeEvIds,
  });

  // -------------------------------------------------------------------------
  // 2. Review Integrity
  // -------------------------------------------------------------------------
  const reviewStatuses: EngineeringReadinessStatus[] = ["READY"];
  const reviewReasonCodes: string[] = [];
  const reviewEvIds = agg.reviewAudit.reviewerDecisions.map((d) => d.evidenceId).slice(0, 12);

  if (agg.reviewAudit.status === "rejected") {
    reviewStatuses.push("BLOCKED");
    reviewReasonCodes.push("REVIEW_REJECTED");
    const activeSources = agg.reviewAudit.activeRejectionSources ?? [];
    pushReason({
      code: "REVIEW_REJECTED",
      severity: "blocker",
      dimension: "review_integrity",
      message:
        activeSources.length > 0
          ? `An active review, plan, or decision was rejected (${activeSources.join(", ")}).`
          : "A review, plan, or decision was rejected.",
      evidenceIds: reviewEvIds,
    });
  } else if (agg.reviewAudit.status === "changes_requested") {
    reviewStatuses.push("NEEDS_ATTENTION");
    reviewReasonCodes.push("CHANGES_REQUESTED");
    pushReason({
      code: "CHANGES_REQUESTED",
      severity: "warning",
      dimension: "review_integrity",
      message: "A reviewer requested changes before readiness.",
      evidenceIds: reviewEvIds,
    });
  }
  if (agg.reviewAudit.comments.blockingUnresolved > 0) {
    reviewStatuses.push("BLOCKED");
    reviewReasonCodes.push("BLOCKING_REVIEW_COMMENTS");
    pushReason({
      code: "BLOCKING_REVIEW_COMMENTS",
      severity: "blocker",
      dimension: "review_integrity",
      message: `${agg.reviewAudit.comments.blockingUnresolved} unresolved blocking review comment(s) remain.`,
      evidenceIds: reviewEvIds,
    });
  } else if (agg.reviewAudit.comments.unresolved > 0) {
    reviewStatuses.push("NEEDS_ATTENTION");
    reviewReasonCodes.push("UNRESOLVED_REVIEW_COMMENTS");
    pushReason({
      code: "UNRESOLVED_REVIEW_COMMENTS",
      severity: "warning",
      dimension: "review_integrity",
      message: `${agg.reviewAudit.comments.unresolved} unresolved review comment(s) remain.`,
      evidenceIds: reviewEvIds,
    });
  }
  if (agg.reviewAudit.missingRequiredDecisions.length > 0) {
    reviewStatuses.push("BLOCKED");
    reviewReasonCodes.push("REQUIRED_DECISION_SKIPPED");
    pushReason({
      code: "REQUIRED_DECISION_SKIPPED",
      severity: "blocker",
      dimension: "review_integrity",
      message: `${agg.reviewAudit.missingRequiredDecisions.length} required approval decision(s) were skipped.`,
      evidenceIds: agg.reviewAudit.skippedDecisions.map((d) => d.evidenceId),
    });
  }
  if (
    requireApproval &&
    agg.changeSummary.totalFilesChanged > 0 &&
    !agg.reviewAudit.requiredApprovalPresent &&
    agg.reviewAudit.status !== "rejected"
  ) {
    reviewStatuses.push("BLOCKED");
    reviewReasonCodes.push("MISSING_REQUIRED_APPROVAL");
    pushReason({
      code: "MISSING_REQUIRED_APPROVAL",
      severity: "blocker",
      dimension: "review_integrity",
      message: "Required approval evidence is missing or still pending for the applied changes.",
      evidenceIds: agg.reviewAudit.pendingApprovals.map((p) => p.evidenceId),
    });
  }
  const reviewStatus = worstStatus(reviewStatuses);
  dimensions.push({
    dimension: "review_integrity",
    status: reviewStatus,
    reasonCodes: reviewReasonCodes.length ? reviewReasonCodes : ["REVIEW_APPROVED"],
    summary:
      reviewStatus === "READY"
        ? "Required review and approval evidence is present with no blocking comments."
        : `Review integrity status: ${reviewStatus} (${reviewReasonCodes.join(", ")}).`,
    evidenceIds: reviewEvIds,
  });

  // -------------------------------------------------------------------------
  // 3. Verification Integrity
  // -------------------------------------------------------------------------
  const verStatuses: EngineeringReadinessStatus[] = ["READY"];
  const verReasonCodes: string[] = [];
  const verEvIds = agg.verificationAudit.checks.map((c) => c.evidenceId).slice(0, 12);

  switch (agg.verificationAudit.outcome) {
    case "required_failed":
      verStatuses.push("NEEDS_ATTENTION");
      verReasonCodes.push("REQUIRED_VERIFICATION_FAILED");
      pushReason({
        code: "REQUIRED_VERIFICATION_FAILED",
        severity: "warning",
        dimension: "verification_integrity",
        message: `${agg.verificationAudit.requiredChecksFailed} required verification check(s) failed or timed out.`,
        evidenceIds: verEvIds,
      });
      break;
    case "required_not_executed":
    case "unavailable":
      verStatuses.push("INCOMPLETE");
      verReasonCodes.push("REQUIRED_VERIFICATION_UNAVAILABLE");
      pushReason({
        code: "REQUIRED_VERIFICATION_UNAVAILABLE",
        severity: "limitation",
        dimension: "verification_integrity",
        message: `${agg.verificationAudit.requiredChecksNotExecuted} required verification check(s) were skipped, cancelled, or unavailable.`,
        evidenceIds: verEvIds,
      });
      break;
    case "missing":
      verStatuses.push("INCOMPLETE");
      verReasonCodes.push("VERIFICATION_EVIDENCE_MISSING");
      pushReason({
        code: "VERIFICATION_EVIDENCE_MISSING",
        severity: "limitation",
        dimension: "verification_integrity",
        message: "No Stage 10.5 verification run evidence is linked to this operation.",
        evidenceIds: [],
      });
      break;
    case "optional_failed":
      verStatuses.push("READY_WITH_LIMITATIONS");
      verReasonCodes.push("OPTIONAL_VERIFICATION_FAILED");
      limitations.push("One or more optional verification checks failed.");
      pushReason({
        code: "OPTIONAL_VERIFICATION_FAILED",
        severity: "limitation",
        dimension: "verification_integrity",
        message: "All required checks passed, but optional checks failed.",
        evidenceIds: verEvIds,
      });
      break;
    case "all_required_passed":
      if (agg.verificationAudit.unavailableChecks > 0 || agg.verificationAudit.skippedChecks > 0) {
        verStatuses.push("READY_WITH_LIMITATIONS");
        verReasonCodes.push("OPTIONAL_CHECKS_UNAVAILABLE");
        limitations.push(
          `${agg.verificationAudit.unavailableChecks + agg.verificationAudit.skippedChecks} optional check(s) were skipped or unavailable.`
        );
      }
      break;
  }

  if (agg.verificationAudit.newFailures.length > 0) {
    verStatuses.push("NEEDS_ATTENTION");
    verReasonCodes.push("NEW_REGRESSION_DETECTED");
    pushReason({
      code: "NEW_REGRESSION_DETECTED",
      severity: "warning",
      dimension: "verification_integrity",
      message: `${agg.verificationAudit.newFailures.length} new failure(s)/regression(s) detected.`,
      evidenceIds: agg.verificationAudit.newFailures.map((f) => f.evidenceId),
    });
  }
  if (agg.verificationAudit.baselineAttributionLimited && agg.verificationAudit.runsCount > 0) {
    limitations.push("Baseline verification evidence is missing or incomplete; failure origin may be uncertain.");
  }
  const verStatus = worstStatus(verStatuses);
  dimensions.push({
    dimension: "verification_integrity",
    status: verStatus,
    reasonCodes: verReasonCodes.length ? verReasonCodes : ["VERIFICATION_PASSED"],
    summary:
      verStatus === "READY"
        ? "All required verification checks executed and passed."
        : `Verification integrity status: ${verStatus} (${verReasonCodes.join(", ")}).`,
    evidenceIds: verEvIds,
  });

  // -------------------------------------------------------------------------
  // 4. Recovery Integrity
  // -------------------------------------------------------------------------
  const recStatuses: EngineeringReadinessStatus[] = ["READY"];
  const recReasonCodes: string[] = [];
  const recEvIds = agg.recoveryAudit.runs.map((r) => r.evidenceId).slice(0, 12);

  if (agg.recoveryAudit.recoveryRequired) {
    if (agg.recoveryAudit.hasUnresolvedConflicts) {
      recStatuses.push("BLOCKED");
      recReasonCodes.push("RECOVERY_CONFLICT_UNRESOLVED");
      pushReason({
        code: "RECOVERY_CONFLICT_UNRESOLVED",
        severity: "blocker",
        dimension: "recovery_integrity",
        message: `${agg.recoveryAudit.conflicts.length || 1} unresolved recovery conflict(s) require manual resolution.`,
        evidenceIds: recEvIds,
      });
    }
    if (agg.recoveryAudit.hasFailedRecovery) {
      recStatuses.push("NEEDS_ATTENTION");
      recReasonCodes.push("RECOVERY_FAILED");
      pushReason({
        code: "RECOVERY_FAILED",
        severity: "warning",
        dimension: "recovery_integrity",
        message: "One or more recovery items failed or ended in an uncertain state.",
        evidenceIds: recEvIds,
      });
    }
    if (agg.recoveryAudit.partialRecovery) {
      recStatuses.push("NEEDS_ATTENTION");
      recReasonCodes.push("RECOVERY_PARTIAL");
      pushReason({
        code: "RECOVERY_PARTIAL",
        severity: "warning",
        dimension: "recovery_integrity",
        message: "Recovery was only partial; some files were not restored.",
        evidenceIds: recEvIds,
      });
    }
    if (agg.recoveryAudit.hasInterruptedRecovery) {
      recStatuses.push("NEEDS_ATTENTION");
      recReasonCodes.push("RECOVERY_INTERRUPTED");
      pushReason({
        code: "RECOVERY_INTERRUPTED",
        severity: "warning",
        dimension: "recovery_integrity",
        message: "Recovery involved an interrupted operation requiring verification.",
        evidenceIds: recEvIds,
      });
    }
    if (agg.recoveryAudit.postRecoveryVerificationStatus === "failed") {
      recStatuses.push("NEEDS_ATTENTION");
      recReasonCodes.push("POST_RECOVERY_VERIFICATION_FAILED");
      pushReason({
        code: "POST_RECOVERY_VERIFICATION_FAILED",
        severity: "warning",
        dimension: "recovery_integrity",
        message: "Post-recovery verification failed.",
        evidenceIds: recEvIds,
      });
    } else if (
      agg.recoveryAudit.postRecoveryVerificationStatus === "missing" ||
      agg.recoveryAudit.postRecoveryVerificationStatus === "pending"
    ) {
      recStatuses.push("INCOMPLETE");
      recReasonCodes.push("POST_RECOVERY_VERIFICATION_MISSING");
      pushReason({
        code: "POST_RECOVERY_VERIFICATION_MISSING",
        severity: "limitation",
        dimension: "recovery_integrity",
        message: `Post-recovery verification is ${agg.recoveryAudit.postRecoveryVerificationStatus}.`,
        evidenceIds: recEvIds,
      });
    }
  }
  const recStatus = worstStatus(recStatuses);
  dimensions.push({
    dimension: "recovery_integrity",
    status: recStatus,
    reasonCodes: recReasonCodes.length
      ? recReasonCodes
      : agg.recoveryAudit.recoveryRequired
        ? ["RECOVERY_VERIFIED"]
        : ["NO_RECOVERY_REQUIRED"],
    summary: agg.recoveryAudit.recoveryRequired
      ? `Recovery integrity status: ${recStatus} (${agg.recoveryAudit.recoveryCount} run(s)).`
      : "No recovery or rollback operations were required.",
    evidenceIds: recEvIds,
  });

  // -------------------------------------------------------------------------
  // 5. Security Integrity
  // -------------------------------------------------------------------------
  const secStatuses: EngineeringReadinessStatus[] = ["READY"];
  const secReasonCodes: string[] = [];
  const secEvIds = agg.securityFindings
    .map((f) => f.evidenceId)
    .filter((id): id is string => Boolean(id));

  for (const f of agg.securityFindings) {
    if (f.code === "SECURITY_CHECK_FAILED") {
      secStatuses.push("BLOCKED");
      secReasonCodes.push(f.code);
      pushReason({
        code: f.code,
        severity: "blocker",
        dimension: "security_integrity",
        message: f.message,
        evidenceIds: f.evidenceId ? [f.evidenceId] : [],
      });
    } else if (f.status === "missing_evidence") {
      secStatuses.push("INCOMPLETE");
      secReasonCodes.push(f.code);
      pushReason({
        code: f.code,
        severity: "limitation",
        dimension: "security_integrity",
        message: f.message,
        evidenceIds: f.evidenceId ? [f.evidenceId] : [],
      });
    } else if (f.status === "open") {
      secStatuses.push("NEEDS_ATTENTION");
      secReasonCodes.push(f.code);
      pushReason({
        code: f.code,
        severity: "warning",
        dimension: "security_integrity",
        message: f.message,
        evidenceIds: f.evidenceId ? [f.evidenceId] : [],
      });
    }
  }
  const secStatus = worstStatus(secStatuses);
  dimensions.push({
    dimension: "security_integrity",
    status: secStatus,
    reasonCodes: secReasonCodes.length ? secReasonCodes : ["NO_SECURITY_FINDINGS"],
    summary:
      secStatus === "READY"
        ? "No open security findings or unverified sensitive path changes."
        : `Security integrity status: ${secStatus} (${secReasonCodes.join(", ")}).`,
    evidenceIds: secEvIds,
  });

  // -------------------------------------------------------------------------
  // 6. Evidence Completeness
  // -------------------------------------------------------------------------
  const evStatuses: EngineeringReadinessStatus[] = ["READY"];
  const evReasonCodes: string[] = [];
  if (agg.evidence.length === 0) {
    evStatuses.push("INCOMPLETE");
    evReasonCodes.push("NO_EVIDENCE_RECORDS");
    pushReason({
      code: "NO_EVIDENCE_RECORDS",
      severity: "limitation",
      dimension: "evidence_completeness",
      message: "No persisted source records were found for this engineering operation.",
      evidenceIds: [],
    });
  } else if (agg.inconsistentTimestamps > 0) {
    evStatuses.push("READY_WITH_LIMITATIONS");
    evReasonCodes.push("INCONSISTENT_TIMESTAMPS");
  }
  const evStatus = worstStatus(evStatuses);
  dimensions.push({
    dimension: "evidence_completeness",
    status: evStatus,
    reasonCodes: evReasonCodes.length ? evReasonCodes : ["EVIDENCE_COMPLETE"],
    summary: `${agg.evidence.length} traceable evidence item(s) collected (completeness ratio ${agg.summary.evidenceCompletenessRatio}).`,
    evidenceIds: agg.evidence.slice(0, 8).map((e) => e.id),
  });

  // -------------------------------------------------------------------------
  // Overall Deterministic Status (score NEVER overrides blockers!)
  // -------------------------------------------------------------------------
  const overallStatus = worstStatus(dimensions.map((d) => d.status));
  const blockers = reasons.filter((r) => r.severity === "blocker");
  const warnings = reasons.filter((r) => r.severity === "warning");

  const readyCount = dimensions.filter((d) => d.status === "READY").length;
  const limCount = dimensions.filter((d) => d.status === "READY_WITH_LIMITATIONS").length;
  const rawScore = Math.round(((readyCount + limCount * 0.75) / dimensions.length) * 100);
  const supplementalScore = Math.max(0, Math.min(100, rawScore));

  return {
    status: overallStatus,
    supplementalScore,
    dimensions,
    reasons,
    blockers,
    warnings,
    limitations: Array.from(new Set(limitations)),
    evaluatedRulesVersion: "10.7.0",
  };
}
