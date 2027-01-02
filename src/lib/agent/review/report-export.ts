import { redactReviewValue } from "@/lib/agent/review/review-redaction";
import type { EngineeringReportDTO } from "@/lib/agent/review/review-types";

export interface ExportedEngineeringReportJSON {
  exportSchemaVersion: "10.7.0";
  authoritative: boolean;
  staleWarning: string | null;
  reportId: string;
  version: number;
  projectId: string;
  generatedAt: string;
  readinessStatus: EngineeringReportDTO["readinessStatus"];
  isStale: boolean;
  staleReason: string | null;
  sourceFingerprint: string;
  summary: EngineeringReportDTO["summary"];
  readiness: EngineeringReportDTO["readiness"];
  changeSummary: EngineeringReportDTO["changeSummary"];
  reviewAudit: EngineeringReportDTO["reviewAudit"];
  verificationAudit: EngineeringReportDTO["verificationAudit"];
  recoveryAudit: EngineeringReportDTO["recoveryAudit"];
  securityFindings: EngineeringReportDTO["securityFindings"];
  limitations: string[];
  evidence: EngineeringReportDTO["evidence"];
}

export function exportReportAsJSON(report: EngineeringReportDTO): ExportedEngineeringReportJSON {
  const authoritative =
    !report.isStale && report.readinessStatus !== "INCOMPLETE" && report.evidence.length > 0;
  const staleWarning = report.isStale
    ? `This report (v${report.version}) is STALE and should not be treated as authoritative. ${report.staleReason ?? "Source evidence changed after generation."}`
    : null;

  const payload: ExportedEngineeringReportJSON = {
    exportSchemaVersion: "10.7.0",
    authoritative,
    staleWarning,
    reportId: report.id,
    version: report.version,
    projectId: report.projectId,
    generatedAt: report.generatedAt,
    readinessStatus: report.readinessStatus,
    isStale: report.isStale,
    staleReason: report.staleReason,
    sourceFingerprint: report.sourceFingerprint,
    summary: report.summary,
    readiness: report.readiness,
    changeSummary: report.changeSummary,
    reviewAudit: report.reviewAudit,
    verificationAudit: report.verificationAudit,
    recoveryAudit: report.recoveryAudit,
    securityFindings: report.securityFindings,
    limitations: report.limitations,
    evidence: report.evidence,
  };

  return redactReviewValue(payload);
}

export function exportReportAsMarkdown(report: EngineeringReportDTO): string {
  const safe = exportReportAsJSON(report);
  const lines: string[] = [];

  lines.push(`# PATCH Engineering Review Report — v${safe.version}`);
  lines.push("");
  lines.push(`- **Report ID:** \`${safe.reportId}\``);
  lines.push(`- **Project ID:** \`${safe.projectId}\``);
  lines.push(`- **Generated:** ${safe.generatedAt}`);
  lines.push(`- **Readiness:** **${safe.readinessStatus}**`);
  lines.push(`- **Authoritative:** ${safe.authoritative ? "Yes" : "No"}`);
  lines.push(`- **Source Fingerprint:** \`${safe.sourceFingerprint.slice(0, 16)}\``);
  lines.push("");

  if (safe.staleWarning) {
    lines.push(`> **WARNING — STALE REPORT:** ${safe.staleWarning}`);
    lines.push("");
  }

  lines.push("## 1. Executive Summary");
  lines.push("");
  lines.push(`- **Requested:** ${safe.summary.whatWasRequested}`);
  lines.push(`- **Planned:** ${safe.summary.whatWasPlanned}`);
  lines.push(`- **Decisions:** ${safe.summary.userDecisionsSummary}`);
  lines.push(`- **Files Changed:** ${safe.summary.filesChangedCount}`);
  lines.push(`- **Review Outcome:** ${safe.summary.reviewOutcome}`);
  lines.push(`- **Verification Outcome:** ${safe.summary.verificationOutcome}`);
  lines.push(`- **Regressions Detected:** ${safe.summary.regressionsDetected ? "Yes" : "No"}`);
  lines.push(`- **Recovery Required:** ${safe.summary.recoveryRequired ? "Yes" : "No"}`);
  lines.push("");

  lines.push("## 2. Readiness Reasons & Blockers");
  lines.push("");
  if (safe.readiness.reasons.length === 0) {
    lines.push("No blockers, warnings, or limitations recorded.");
  } else {
    for (const r of safe.readiness.reasons) {
      const refs = r.evidenceIds.length ? ` (evidence: ${r.evidenceIds.join(", ")})` : "";
      lines.push(`- **[${r.severity.toUpperCase()}] \`${r.code}\` (${r.dimension}):** ${r.message}${refs}`);
    }
  }
  lines.push("");

  lines.push("## 3. Change Summary");
  lines.push("");
  lines.push(`- Created: ${safe.changeSummary.filesCreated.length}`);
  lines.push(`- Modified: ${safe.changeSummary.filesModified.length}`);
  lines.push(`- Deleted: ${safe.changeSummary.filesDeleted.length}`);
  lines.push(`- Renamed: ${safe.changeSummary.filesRenamed.length}`);
  lines.push(`- Risk Classification: **${safe.changeSummary.riskClassification.toUpperCase()}**`);
  if (safe.changeSummary.sensitivePaths.length > 0) {
    lines.push(`- Sensitive Paths: ${safe.changeSummary.sensitivePaths.map((p) => `\`${p}\``).join(", ")}`);
  }
  if (safe.changeSummary.unknownOriginPaths.length > 0) {
    lines.push(`- Unknown Origin Paths: ${safe.changeSummary.unknownOriginPaths.map((p) => `\`${p}\``).join(", ")}`);
  }
  lines.push("");

  lines.push("## 4. Review & Approval Audit");
  lines.push("");
  lines.push(`- Status: **${safe.reviewAudit.status}**`);
  lines.push(`- Required Approval Present: ${safe.reviewAudit.requiredApprovalPresent ? "Yes" : "No"}`);
  lines.push(
    `- Comments: ${safe.reviewAudit.comments.total} total (${safe.reviewAudit.comments.unresolved} unresolved, ${safe.reviewAudit.comments.blockingUnresolved} blocking, ${safe.reviewAudit.comments.outdated} outdated)`
  );
  lines.push(`- Pending Approvals: ${safe.reviewAudit.pendingApprovals.length}`);
  lines.push(`- Skipped Decisions: ${safe.reviewAudit.skippedDecisions.length}`);
  lines.push("");

  lines.push("## 5. Verification Audit");
  lines.push("");
  lines.push(`- Outcome: **${safe.verificationAudit.outcome}**`);
  lines.push(`- Executed: ${safe.verificationAudit.executedChecks} / ${safe.verificationAudit.selectedChecks}`);
  lines.push(`- Passed: ${safe.verificationAudit.passedChecks} | Failed: ${safe.verificationAudit.failedChecks} | Timed Out: ${safe.verificationAudit.timedOutChecks}`);
  lines.push(`- Skipped: ${safe.verificationAudit.skippedChecks} | Cancelled: ${safe.verificationAudit.cancelledChecks} | Unavailable: ${safe.verificationAudit.unavailableChecks}`);
  lines.push(`- Baseline Status: ${safe.verificationAudit.baselineStatus}`);
  if (safe.verificationAudit.outcome === "unavailable" || safe.verificationAudit.outcome === "missing") {
    lines.push("- _Note: Unavailable or missing verification is distinct from passed or failed evidence._");
  }
  lines.push("");

  lines.push("## 6. Recovery Audit");
  lines.push("");
  lines.push(`- Recovery Required: ${safe.recoveryAudit.recoveryRequired ? "Yes" : "No"}`);
  if (safe.recoveryAudit.recoveryRequired) {
    lines.push(`- Partial Recovery: ${safe.recoveryAudit.partialRecovery ? "Yes" : "No"}`);
    lines.push(`- Unresolved Conflicts: ${safe.recoveryAudit.hasUnresolvedConflicts ? "Yes" : "No"}`);
    lines.push(`- Post-Recovery Verification: **${safe.recoveryAudit.postRecoveryVerificationStatus}**`);
    lines.push(`- Files Restored: ${safe.recoveryAudit.filesRestored.length}`);
    lines.push(`- Files Not Restored: ${safe.recoveryAudit.filesNotRestored.length}`);
  }
  lines.push("");

  if (safe.limitations.length > 0) {
    lines.push("## 7. Limitations");
    lines.push("");
    for (const l of safe.limitations) {
      lines.push(`- ${l}`);
    }
    lines.push("");
  }

  lines.push("## 8. Evidence References");
  lines.push("");
  if (safe.evidence.length === 0) {
    lines.push("No evidence items recorded.");
  } else {
    for (const ev of safe.evidence.slice(0, 100)) {
      lines.push(`- \`${ev.id}\` [${ev.sourceSystem}] **${ev.type}** (${ev.status}, ${ev.quality}) — ${ev.summary}`);
    }
    if (safe.evidence.length > 100) {
      lines.push(`- _...and ${safe.evidence.length - 100} more evidence item(s)._`);
    }
  }
  lines.push("");

  return lines.join("\n");
}
