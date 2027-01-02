import { truncateAndScrubOutput } from "@/lib/agent/engine/execution-logger";
import type { ProjectIntelligence } from "@/lib/codebase/types";
import {
  analyzeVerificationFailure,
  type BaselineRunContext,
} from "@/lib/agent/verification/verification-failure-analyzer";
import type {
  PlannedVerificationCheck,
  VerificationCheckStatus,
  VerificationFailureAnalysisDTO,
} from "@/lib/agent/verification/verification-types";

export interface CheckExecutionCommandOutcome {
  commandExecutionId?: string | null;
  status: "completed" | "failed" | "timed_out" | "cancelled" | "not_available";
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  errorMessage?: string | null;
}

export interface ScheduledCheckOutcome {
  checkKey: string;
  commandExecutionId: string | null;
  status: VerificationCheckStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number;
  timedOut: boolean;
  cancelled: boolean;
  failureAnalysis: VerificationFailureAnalysisDTO | null;
  summary: string;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string;
}

export type CheckCommandExecutor = (
  check: PlannedVerificationCheck,
  signal: AbortSignal
) => Promise<CheckExecutionCommandOutcome>;

export interface ScheduleVerificationOptions {
  checks: PlannedVerificationCheck[];
  maxConcurrency?: number;
  planApproved?: boolean;
  signal?: AbortSignal;
  changedFiles?: string[];
  affectedModules?: string[];
  intelligence?: ProjectIntelligence | null;
  baseline?: BaselineRunContext | null;
  maxOutputBytes?: number;
  executeCheck: CheckCommandExecutor;
  onCheckStart?: (check: PlannedVerificationCheck) => Promise<void> | void;
  onCheckComplete?: (
    check: PlannedVerificationCheck,
    outcome: ScheduledCheckOutcome
  ) => Promise<void> | void;
}

const DEFAULT_MAX_OUTPUT_CHARS = 16_000;

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const safeLimit = Math.max(1, Math.min(4, limit));
  let index = 0;

  async function next(): Promise<void> {
    while (index < items.length) {
      const current = index++;
      await worker(items[current]);
    }
  }

  const runners = Array.from(
    { length: Math.min(safeLimit, items.length) },
    () => next()
  );
  await Promise.all(runners);
}

/**
 * Executes planned verification checks in dependency order (`parallelGroup` / `dependsOn`).
 * Independent checks in the same group may run in parallel up to `maxConcurrency`.
 * Never marks a failed, timed-out, cancelled, or skipped required check as passed.
 */
export async function executeVerificationSchedule(
  options: ScheduleVerificationOptions
): Promise<ScheduledCheckOutcome[]> {
  const {
    checks,
    maxConcurrency = 2,
    planApproved = false,
    signal,
    changedFiles = [],
    affectedModules = [],
    intelligence = null,
    baseline = null,
    maxOutputBytes = DEFAULT_MAX_OUTPUT_CHARS,
    executeCheck,
    onCheckStart,
    onCheckComplete,
  } = options;

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onParentAbort, { once: true });
  }

  const resultsByKey = new Map<string, ScheduledCheckOutcome>();
  const ordered = [...checks].sort(
    (a, b) => a.parallelGroup - b.parallelGroup || a.executionOrder - b.executionOrder
  );

  // Group by parallelGroup so dependencies always complete before dependents run
  const groups = new Map<number, PlannedVerificationCheck[]>();
  for (const check of ordered) {
    const arr = groups.get(check.parallelGroup) ?? [];
    arr.push(check);
    groups.set(check.parallelGroup, arr);
  }
  const sortedGroups = Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);

  try {
    for (const [, groupChecks] of sortedGroups) {
      await runWithConcurrency(groupChecks, maxConcurrency, async (check) => {
        const startedAtDate = new Date();
        const startedAt = startedAtDate.toISOString();

        // 1. Check cancellation before starting
        if (controller.signal.aborted) {
          const outcome: ScheduledCheckOutcome = {
            checkKey: check.checkKey,
            commandExecutionId: null,
            status: "cancelled",
            exitCode: null,
            stdout: "",
            stderr: "",
            stdoutTruncated: false,
            stderrTruncated: false,
            durationMs: 0,
            timedOut: false,
            cancelled: true,
            failureAnalysis: null,
            summary: `${check.name} was cancelled before execution.`,
            errorMessage: "Verification run was cancelled.",
            startedAt,
            completedAt: new Date().toISOString(),
          };
          resultsByKey.set(check.checkKey, outcome);
          await onCheckComplete?.(check, outcome);
          return;
        }

        // 2. Check approval requirement
        if (check.requiresApproval && !planApproved) {
          const outcome: ScheduledCheckOutcome = {
            checkKey: check.checkKey,
            commandExecutionId: null,
            status: "skipped",
            exitCode: null,
            stdout: "",
            stderr: "",
            stdoutTruncated: false,
            stderrTruncated: false,
            durationMs: 0,
            timedOut: false,
            cancelled: false,
            failureAnalysis: null,
            summary: `${check.name} skipped because command approval is required.`,
            errorMessage: null,
            startedAt,
            completedAt: new Date().toISOString(),
          };
          resultsByKey.set(check.checkKey, outcome);
          await onCheckComplete?.(check, outcome);
          return;
        }

        // 3. Check upstream dependencies
        const failedDeps = check.dependsOn.filter((depKey) => {
          const dep = resultsByKey.get(depKey);
          return (
            dep &&
            (dep.status === "failed" ||
              dep.status === "timed_out" ||
              dep.status === "cancelled" ||
              dep.status === "blocked")
          );
        });

        if (failedDeps.length > 0) {
          const outcome: ScheduledCheckOutcome = {
            checkKey: check.checkKey,
            commandExecutionId: null,
            status: "skipped",
            exitCode: null,
            stdout: "",
            stderr: "",
            stdoutTruncated: false,
            stderrTruncated: false,
            durationMs: 0,
            timedOut: false,
            cancelled: false,
            failureAnalysis: null,
            summary: `${check.name} skipped because prerequisite check(s) did not pass: ${failedDeps.join(", ")}.`,
            errorMessage: null,
            startedAt,
            completedAt: new Date().toISOString(),
          };
          resultsByKey.set(check.checkKey, outcome);
          await onCheckComplete?.(check, outcome);
          return;
        }

        // 4. Execute check
        await onCheckStart?.(check);
        let raw: CheckExecutionCommandOutcome;
        try {
          raw = await executeCheck(check, controller.signal);
        } catch (err) {
          const isAbort =
            controller.signal.aborted ||
            (err instanceof Error && err.name === "AbortError");
          const msg = err instanceof Error ? err.message : "Check execution failed.";
          raw = {
            commandExecutionId: null,
            status: isAbort ? "cancelled" : "not_available",
            exitCode: null,
            stdout: "",
            stderr: "",
            durationMs: Date.now() - startedAtDate.getTime(),
            errorMessage: msg,
          };
        }

        const safeOut = truncateAndScrubOutput(raw.stdout ?? "", maxOutputBytes);
        const safeErr = truncateAndScrubOutput(raw.stderr ?? "", maxOutputBytes);
        const durationMs = Math.max(
          0,
          raw.durationMs ?? Date.now() - startedAtDate.getTime()
        );
        const completedAt = new Date().toISOString();

        const isTimedOut = raw.status === "timed_out";
        const isCancelled = raw.status === "cancelled" || controller.signal.aborted;
        const isPassed = raw.status === "completed" && raw.exitCode === 0 && !isCancelled;
        const isUnavailable = raw.status === "not_available";

        let status: VerificationCheckStatus;
        if (isPassed) status = "passed";
        else if (isCancelled) status = "cancelled";
        else if (isTimedOut) status = "timed_out";
        else if (isUnavailable) status = "not_available";
        else status = "failed";

        const failureAnalysis =
          status === "failed" || status === "timed_out"
            ? analyzeVerificationFailure({
                checkKey: check.checkKey,
                command: check.displayCommand,
                exitCode: raw.exitCode,
                stdout: safeOut.value,
                stderr: safeErr.value,
                errorMessage: raw.errorMessage,
                timedOut: isTimedOut,
                changedFiles,
                affectedModules,
                intelligence,
                baseline,
              })
            : null;

        const summary = isPassed
          ? `${check.name} passed (exit 0) in ${durationMs}ms.`
          : isCancelled
            ? `${check.name} was cancelled after ${durationMs}ms.`
            : isTimedOut
              ? `${check.name} timed out after ${durationMs}ms (limit: ${Math.round(check.timeoutMs / 1000)}s).`
              : isUnavailable
                ? `${check.name} could not be executed: ${truncateAndScrubOutput(raw.errorMessage ?? "unavailable", 300).value}`
                : `${check.name} failed (exit ${raw.exitCode ?? "unknown"}) in ${durationMs}ms.`;

        const outcome: ScheduledCheckOutcome = {
          checkKey: check.checkKey,
          commandExecutionId: raw.commandExecutionId ?? null,
          status,
          exitCode: raw.exitCode,
          stdout: safeOut.value,
          stderr: safeErr.value,
          stdoutTruncated: safeOut.truncated,
          stderrTruncated: safeErr.truncated,
          durationMs,
          timedOut: isTimedOut,
          cancelled: isCancelled,
          failureAnalysis,
          summary,
          errorMessage: isPassed
            ? null
            : truncateAndScrubOutput(
                raw.errorMessage ?? (safeErr.value || summary),
                1000
              ).value,
          startedAt,
          completedAt,
        };

        resultsByKey.set(check.checkKey, outcome);
        await onCheckComplete?.(check, outcome);
      });
    }
  } finally {
    if (signal) signal.removeEventListener("abort", onParentAbort);
  }

  return ordered
    .map((c) => resultsByKey.get(c.checkKey))
    .filter((o): o is ScheduledCheckOutcome => Boolean(o));
}
