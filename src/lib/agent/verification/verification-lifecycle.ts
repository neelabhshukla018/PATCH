import type {
  VerificationCheckResultDTO,
  VerificationCheckStatus,
  VerificationRunStatus,
  VerificationRunSummaryDTO,
} from "@/lib/agent/verification/verification-types";

const ALLOWED_RUN_TRANSITIONS: Record<
  VerificationRunStatus,
  ReadonlySet<VerificationRunStatus>
> = {
  pending: new Set(["planning", "ready", "blocked", "cancelled", "failed"]),
  planning: new Set(["ready", "blocked", "cancelled", "failed"]),
  ready: new Set(["running", "blocked", "cancelled", "failed"]),
  running: new Set([
    "passed",
    "partially_passed",
    "failed",
    "cancelled",
    "timed_out",
    "blocked",
  ]),
  partially_passed: new Set([]),
  passed: new Set([]),
  failed: new Set([]),
  cancelled: new Set([]),
  timed_out: new Set([]),
  blocked: new Set([]),
};

export const TERMINAL_RUN_STATUSES: ReadonlySet<VerificationRunStatus> =
  new Set([
    "passed",
    "partially_passed",
    "failed",
    "cancelled",
    "timed_out",
    "blocked",
  ]);

export function canTransitionVerificationRun(
  from: VerificationRunStatus,
  to: VerificationRunStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_RUN_TRANSITIONS[from]?.has(to) ?? false;
}

export function isTerminalRunStatus(status: VerificationRunStatus): boolean {
  return TERMINAL_RUN_STATUSES.has(status);
}

export function isActiveRunStatus(status: VerificationRunStatus): boolean {
  return (
    status === "pending" ||
    status === "planning" ||
    status === "ready" ||
    status === "running"
  );
}

export function computeVerificationSummary(
  checks: Array<{
    status: VerificationCheckStatus;
    required: boolean;
    durationMs: number | null;
  }>,
  runDurationMs?: number | null
): VerificationRunSummaryDTO {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let cancelled = 0;
  let timedOut = 0;
  let notAvailable = 0;
  let blocked = 0;
  let running = 0;
  let pending = 0;
  let requiredTotal = 0;
  let requiredPassed = 0;
  let requiredFailed = 0;
  let requiredSkippedOrMissing = 0;

  for (const c of checks) {
    if (c.required) requiredTotal += 1;
    switch (c.status) {
      case "passed":
        passed += 1;
        if (c.required) requiredPassed += 1;
        break;
      case "failed":
        failed += 1;
        if (c.required) requiredFailed += 1;
        break;
      case "skipped":
        skipped += 1;
        if (c.required) requiredSkippedOrMissing += 1;
        break;
      case "cancelled":
        cancelled += 1;
        if (c.required) requiredSkippedOrMissing += 1;
        break;
      case "timed_out":
        timedOut += 1;
        if (c.required) requiredFailed += 1;
        break;
      case "not_available":
        notAvailable += 1;
        if (c.required) requiredSkippedOrMissing += 1;
        break;
      case "blocked":
        blocked += 1;
        if (c.required) requiredSkippedOrMissing += 1;
        break;
      case "running":
        running += 1;
        break;
      case "pending":
      case "ready":
      default:
        pending += 1;
        break;
    }
  }

  const computedDuration =
    runDurationMs ??
    checks.reduce((sum, c) => sum + (typeof c.durationMs === "number" ? c.durationMs : 0), 0);

  return {
    total: checks.length,
    passed,
    failed,
    skipped,
    cancelled,
    timedOut,
    notAvailable,
    blocked,
    running,
    pending,
    requiredTotal,
    requiredPassed,
    requiredFailed,
    requiredSkippedOrMissing,
    durationMs: checks.length > 0 ? computedDuration : 0,
  };
}

/**
 * Computes the honest overall verification run status.
 *
 * Strict invariants (prevent false-positive success):
 * 1. If the run was explicitly cancelled -> "cancelled".
 * 2. If any required check failed -> "failed".
 * 3. If any required check timed out -> "timed_out".
 * 4. If any check failed (even optional) -> "partially_passed" when required passed, else "failed".
 * 5. If any required check is skipped, not_available, cancelled, or blocked -> NEVER "passed"!
 *    Returns "blocked" if no checks passed at all, else "partially_passed".
 * 6. If zero checks exist -> "blocked" (cannot claim passed without running checks).
 * 7. Only returns "passed" when all required checks ran and exited with code 0.
 */
export function computeOverallVerificationStatus(input: {
  checks: Array<
    Pick<
      VerificationCheckResultDTO,
      "status" | "required" | "timedOut" | "cancelled"
    >
  >;
  runCancelled?: boolean;
}): VerificationRunStatus {
  const { checks, runCancelled } = input;

  if (checks.length === 0) {
    return runCancelled ? "cancelled" : "blocked";
  }

  if (runCancelled) {
    return "cancelled";
  }

  const anyRequiredFailed = checks.some((c) => c.required && c.status === "failed");
  if (anyRequiredFailed) {
    return "failed";
  }

  const anyRequiredTimedOut = checks.some(
    (c) => c.required && (c.status === "timed_out" || c.timedOut)
  );
  if (anyRequiredTimedOut) {
    return "timed_out";
  }

  const anyCancelled = checks.some((c) => c.status === "cancelled" || c.cancelled);
  if (anyCancelled) {
    const anyPassed = checks.some((c) => c.status === "passed");
    return anyPassed ? "partially_passed" : "cancelled";
  }

  const anyRequiredIncomplete = checks.some(
    (c) =>
      c.required &&
      (c.status === "skipped" ||
        c.status === "not_available" ||
        c.status === "blocked" ||
        c.status === "pending" ||
        c.status === "ready")
  );
  const anyOptionalFailed = checks.some(
    (c) => !c.required && (c.status === "failed" || c.status === "timed_out")
  );
  const anyPassed = checks.some((c) => c.status === "passed");

  if (anyRequiredIncomplete) {
    return anyPassed ? "partially_passed" : "blocked";
  }

  if (anyOptionalFailed) {
    return anyPassed ? "partially_passed" : "failed";
  }

  const allRequiredPassed = checks
    .filter((c) => c.required)
    .every((c) => c.status === "passed");

  if (allRequiredPassed && anyPassed) {
    return "passed";
  }

  if (anyPassed) {
    return "partially_passed";
  }

  return "blocked";
}
