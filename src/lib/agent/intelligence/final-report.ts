import {
  classifyCompletionStatus,
  type CompletionClassification,
} from "@/lib/agent/intelligence/change-aware-verifier";
import type { AgentVerificationStatus } from "@/lib/agent/engine/execution-types";

export interface Stage9DevelopmentReport {
  completionClassification: CompletionClassification;
  completionLabel: string;
  requestSummary: string;
  filesChanged: {
    created: string[];
    modified: string[];
    deleted: string[];
    total: number;
  };
  testResults: {
    passed: number;
    failed: number;
    skipped: number;
    notAvailable: number;
    total: number;
  };
  recoveryHistory: {
    totalRecoveryAttempts: number;
    retriedTasks: string[];
  };
  riskSummary: string[];
  remainingIssues: string[];
}

const COMPLETION_LABELS: Record<CompletionClassification, string> = {
  verified: "Successfully completed and verified",
  partially_verified: "Successfully completed but partially verified",
  completed_unverified: "Completed (verification not run or unavailable)",
  failed: "Failed",
  blocked: "Blocked awaiting user input",
};

/**
 * Generates an honest, evidence-backed Stage 9 development intelligence report
 * from real persisted execution, file operation, and verification records.
 */
export function buildStage9DevelopmentReport(input: {
  request: string;
  executionStatus: string;
  tasks: Array<{
    taskKey: string;
    title: string;
    status: string;
    recoveryAttempts: number;
    riskLevel: string;
    errorMessage: string | null;
  }>;
  filesCreated: string[];
  filesModified: string[];
  filesDeleted: string[];
  verifications: Array<{ status: AgentVerificationStatus; command: string }>;
  remainingIssues: string[];
}): Stage9DevelopmentReport {
  const tasksFailed = input.tasks.filter((t) => t.status === "failed").length;
  const tasksBlocked = input.tasks.filter(
    (t) => t.status === "blocked" || t.status === "awaiting_approval"
  ).length;

  const completionClassification = classifyCompletionStatus({
    executionStatus: input.executionStatus,
    tasksFailed,
    tasksBlocked,
    verifications: input.verifications,
  });

  const testResults = {
    passed: input.verifications.filter((v) => v.status === "passed").length,
    failed: input.verifications.filter((v) => v.status === "failed").length,
    skipped: input.verifications.filter((v) => v.status === "skipped").length,
    notAvailable: input.verifications.filter(
      (v) => v.status === "not_available"
    ).length,
    total: input.verifications.length,
  };

  const retriedTasks = input.tasks
    .filter((t) => t.recoveryAttempts > 0)
    .map((t) => `${t.taskKey} (${t.recoveryAttempts} attempt${t.recoveryAttempts === 1 ? "" : "s"})`);

  const totalRecoveryAttempts = input.tasks.reduce(
    (sum, t) => sum + t.recoveryAttempts,
    0
  );

  const riskSummary: string[] = [];
  const highRiskTasks = input.tasks.filter((t) => t.riskLevel === "high");
  if (highRiskTasks.length > 0) {
    riskSummary.push(
      `${highRiskTasks.length} high-risk task(s) involved in this execution.`
    );
  }
  if (testResults.notAvailable > 0 || testResults.skipped > 0) {
    riskSummary.push(
      `${testResults.notAvailable + testResults.skipped} verification check(s) were skipped or unavailable.`
    );
  }
  if (totalRecoveryAttempts > 0) {
    riskSummary.push(
      `${totalRecoveryAttempts} automated debugging/recovery attempt(s) occurred.`
    );
  }

  return {
    completionClassification,
    completionLabel: COMPLETION_LABELS[completionClassification],
    requestSummary: input.request.slice(0, 500),
    filesChanged: {
      created: input.filesCreated,
      modified: input.filesModified,
      deleted: input.filesDeleted,
      total:
        input.filesCreated.length +
        input.filesModified.length +
        input.filesDeleted.length,
    },
    testResults,
    recoveryHistory: {
      totalRecoveryAttempts,
      retriedTasks,
    },
    riskSummary,
    remainingIssues: input.remainingIssues,
  };
}
