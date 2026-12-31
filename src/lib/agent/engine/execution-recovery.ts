import { isDestructiveRiskCategory } from "@/lib/agent/engine/execution-policy";
import type { OperationRiskCategory } from "@/lib/agent/engine/execution-types";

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

/**
 * Formats error context sent back to Gemini for a bounded corrective attempt.
 */
export function buildRecoveryContextPrompt(input: {
  taskTitle: string;
  attempt: number;
  errorMessage: string;
  verificationOutput?: string;
}): string {
  const parts = [
    `PREVIOUS ATTEMPT #${input.attempt} FAILED for task "${input.taskTitle}".`,
    `Error: ${input.errorMessage}`,
  ];
  if (input.verificationOutput) {
    parts.push(`Verification output:\n${input.verificationOutput.slice(0, 4000)}`);
  }
  parts.push(
    "Analyze the failure cause and propose a minimal, safe corrective action. Do not repeat the exact same failing call blindly."
  );
  return parts.join("\n\n");
}
