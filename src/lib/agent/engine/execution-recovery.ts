import { isDestructiveRiskCategory } from "@/lib/agent/engine/execution-policy";
import type { OperationRiskCategory } from "@/lib/agent/engine/execution-types";
import {
  diagnoseExecutionErrors,
  formatDiagnosisForRecovery,
  type RootCauseDiagnosis,
} from "@/lib/agent/intelligence/error-intelligence";

export interface RetryDecisionInput {
  attemptCount: number;
  recoveryAttempts: number;
  maxAutoRecoveryAttempts: number;
  maxTotalAttemptsPerTask: number;
  wasCancelled: boolean;
  lastRiskCategory?: OperationRiskCategory;
  errorCode?: string | null;
}

export interface RetryDecision {
  shouldAutoRetry: boolean;
  requiresRenewedApproval: boolean;
  reason: string;
}

const NON_RETRYABLE_ERROR_CODES = new Set([
  "POLICY_BLOCKED",
  "EXECUTION_NOT_SUPPORTED",
  "BRIDGE_REQUIRED",
  "CANCELLED",
  "DAG_CYCLE_DETECTED",
  "UNAUTHORIZED",
]);

/**
 * Evaluates whether a failed task is eligible for an automatic bounded recovery attempt.
 * Enforces:
 * - No unlimited retries.
 * - Never retry after cancellation.
 * - Never auto-retry destructive operations without renewed approval.
 */
export function evaluateTaskRecoveryPolicy(
  input: RetryDecisionInput
): RetryDecision {
  if (input.wasCancelled) {
    return {
      shouldAutoRetry: false,
      requiresRenewedApproval: false,
      reason: "Execution was cancelled by user.",
    };
  }

  if (input.errorCode && NON_RETRYABLE_ERROR_CODES.has(input.errorCode)) {
    return {
      shouldAutoRetry: false,
      requiresRenewedApproval: false,
      reason: `Error code "${input.errorCode}" is not eligible for automatic retry.`,
    };
  }

  if (input.lastRiskCategory && isDestructiveRiskCategory(input.lastRiskCategory)) {
    return {
      shouldAutoRetry: false,
      requiresRenewedApproval: true,
      reason: "Destructive operations cannot be automatically retried without renewed user approval.",
    };
  }

  if (input.recoveryAttempts >= input.maxAutoRecoveryAttempts) {
    return {
      shouldAutoRetry: false,
      requiresRenewedApproval: false,
      reason: `Maximum automatic recovery attempts (${input.maxAutoRecoveryAttempts}) reached.`,
    };
  }

  if (input.attemptCount >= input.maxTotalAttemptsPerTask) {
    return {
      shouldAutoRetry: false,
      requiresRenewedApproval: false,
      reason: `Maximum total execution attempts (${input.maxTotalAttemptsPerTask}) reached.`,
    };
  }

  return {
    shouldAutoRetry: true,
    requiresRenewedApproval: false,
    reason: `Eligible for recovery attempt ${input.recoveryAttempts + 1} of ${input.maxAutoRecoveryAttempts}.`,
  };
}

export interface CompletedMutationRecord {
  toolName: string;
  filePath: string | null;
  status: "completed";
}

export type RecoveryFailureKind =
  | "tool_operation_failed"
  | "mutation_succeeded_verification_failed"
  | "unrelated_test_failure"
  | "implementation_failure";

function normalizePathForMatch(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").toLowerCase();
}

/**
 * Classifies a failed attempt into one of four distinct recovery scenarios:
 * 1. Tool operation failed.
 * 2. File mutation succeeded but verification failed.
 * 3. Verification failed because of an unrelated test.
 * 4. Genuine implementation failure.
 */
export function classifyRecoveryFailureKind(input: {
  changesApplied: boolean;
  verificationFailed: boolean;
  diagnosis: RootCauseDiagnosis;
  completedMutations?: CompletedMutationRecord[];
  taskRelevantFiles?: string[];
}): RecoveryFailureKind {
  const hasMutations =
    input.changesApplied || (input.completedMutations?.length ?? 0) > 0;

  if (input.verificationFailed) {
    if (input.diagnosis.primaryCategory === "test") {
      const failingTestFiles = input.diagnosis.errors
        .filter((e) => e.category === "test" && e.file)
        .map((e) => normalizePathForMatch(e.file!));

      if (failingTestFiles.length > 0) {
        const touchedPaths = new Set<string>();
        for (const m of input.completedMutations ?? []) {
          if (m.filePath) touchedPaths.add(normalizePathForMatch(m.filePath));
        }
        for (const f of input.taskRelevantFiles ?? []) {
          if (f) touchedPaths.add(normalizePathForMatch(f));
        }

        const overlapsTouched = failingTestFiles.some((testFile) => {
          for (const touched of touchedPaths) {
            if (
              testFile === touched ||
              testFile.endsWith(`/${touched}`) ||
              touched.endsWith(`/${testFile}`)
            ) {
              return true;
            }
          }
          return false;
        });

        if (!overlapsTouched && touchedPaths.size > 0) {
          return "unrelated_test_failure";
        }
      }
    }

    return hasMutations
      ? "mutation_succeeded_verification_failed"
      : "implementation_failure";
  }

  return hasMutations ? "implementation_failure" : "tool_operation_failed";
}

const FAILURE_KIND_GUIDANCE: Record<RecoveryFailureKind, string> = {
  tool_operation_failed:
    "Failure kind: TOOL OPERATION FAILED. Inspect the error and adjust arguments or prerequisites before retrying.",
  mutation_succeeded_verification_failed:
    "Failure kind: FILE MUTATION SUCCEEDED, VERIFICATION FAILED. Your earlier file change is already applied. Do NOT recreate or erase it; inspect the verification failure and apply only the minimal fix needed.",
  unrelated_test_failure:
    "Failure kind: VERIFICATION FAILED DUE TO AN UNRELATED TEST. Do NOT silently modify unrelated files or repeat already-applied changes. Inspect whether the failure is outside task scope and report it honestly.",
  implementation_failure:
    "Failure kind: IMPLEMENTATION FAILURE. Inspect the current state of the files and apply a minimal, targeted fix without repeating completed operations.",
};

/**
 * Formats error context with Stage 9.5 structured root-cause diagnosis
 * and Stage 8.3 mutation-aware guidance sent back to Gemini for a bounded corrective attempt.
 */
export function buildRecoveryContextPrompt(input: {
  taskTitle: string;
  attempt: number;
  errorMessage: string;
  verificationOutput?: string;
  verificationStdout?: string;
  verificationFailed?: boolean;
  changesApplied?: boolean;
  completedMutations?: CompletedMutationRecord[];
  taskRelevantFiles?: string[];
  failureKind?: RecoveryFailureKind;
  recentlyModifiedFiles?: string[];
  previousFailureSignatures?: string[];
}): string {
  const diagnosis: RootCauseDiagnosis = diagnoseExecutionErrors({
    errorMessage: input.errorMessage,
    stdout: input.verificationStdout,
    stderr: input.verificationOutput,
    recentlyModifiedFiles: input.recentlyModifiedFiles,
    previousFailureSignatures: input.previousFailureSignatures,
  });

  const mutations = input.completedMutations ?? [];
  const hasMutations = Boolean(input.changesApplied) || mutations.length > 0;
  const failureKind =
    input.failureKind ??
    classifyRecoveryFailureKind({
      changesApplied: Boolean(input.changesApplied),
      verificationFailed: Boolean(input.verificationFailed),
      diagnosis,
      completedMutations: mutations,
      taskRelevantFiles: input.taskRelevantFiles ?? input.recentlyModifiedFiles,
    });

  const parts = [
    `PREVIOUS ATTEMPT #${input.attempt} FAILED for task "${input.taskTitle}".`,
    FAILURE_KIND_GUIDANCE[failureKind],
    formatDiagnosisForRecovery(diagnosis),
  ];

  if (hasMutations) {
    const mutationLines =
      mutations.length > 0
        ? mutations.map(
            (m) =>
              `- ${m.toolName} (${m.filePath ?? "unknown path"}) — status: ${m.status}`
          )
        : ["- One or more file mutations were already applied in an earlier attempt (status: completed)."];

    parts.push(
      [
        "COMPLETED MUTATIONS (ALREADY APPLIED — DO NOT REPEAT):",
        ...mutationLines,
        "IMPORTANT RECOVERY RULES:",
        "- Do NOT repeat any successful operation listed above.",
        "- If a requested file already exists because an earlier attempt created it, inspect it with read_file instead of recreating it with create_file.",
        "- Do NOT silently modify unrelated files to fix an unrelated verification failure.",
        "- Preserve existing approval and security restrictions.",
      ].join("\n")
    );
  } else {
    parts.push(
      [
        "IMPORTANT RECOVERY RULES:",
        "- Do NOT silently modify unrelated files to fix an unrelated verification failure.",
        "- Preserve existing approval and security restrictions.",
      ].join("\n")
    );
  }

  if (input.verificationOutput) {
    parts.push(`Verification output:\n${input.verificationOutput.slice(0, 3000)}`);
  }

  parts.push(
    "Analyze the diagnosed root cause and propose a minimal, safe corrective action. Do not repeat the exact same failing call blindly."
  );
  return parts.join("\n\n");
}
