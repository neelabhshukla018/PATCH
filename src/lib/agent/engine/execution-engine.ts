import "server-only";
import { prisma } from "@/lib/prisma";
import {
  deriveExecutionOutcome,
  isTerminalExecutionStatus,
} from "@/lib/agent/engine/execution-state";
import {
  findNewlyReadyTasks,
  findTransitiveDependents,
  selectNextRunnableTasks,
  type SchedulableTask,
} from "@/lib/agent/engine/task-scheduler";
import { executeSingleTask } from "@/lib/agent/engine/task-executor";
import { runTaskVerification } from "@/lib/agent/engine/verification-engine";
import {
  buildRecoveryContextPrompt,
  classifyRecoveryFailureKind,
  evaluateTaskRecoveryPolicy,
  type CompletedMutationRecord,
} from "@/lib/agent/engine/execution-recovery";
import { diagnoseExecutionErrors } from "@/lib/agent/intelligence/error-intelligence";
import { emitExecutionEvent } from "@/lib/agent/engine/execution-events";
import { logExecutionError, logExecutionInfo } from "@/lib/agent/engine/execution-logger";
import {
  buildAndSaveFinalReport,
  getOwnedAgentExecution,
} from "@/lib/agent/engine/execution-manager";
import {
  toDbExecStatus,
  toDbExecTaskStatus,
  toDbVerificationStatus,
} from "@/lib/agent/engine/execution-mappers";
import type { AgentExecutionDetailDTO, ExecutionTaskDTO } from "@/lib/agent/engine/execution-types";

interface ActiveRunHandle {
  controller: AbortController;
  startedAt: number;
}

const activeRuns =
  (globalThis as unknown as { __patchEngineActiveRuns?: Map<string, ActiveRunHandle> })
    .__patchEngineActiveRuns ?? new Map<string, ActiveRunHandle>();

(globalThis as unknown as { __patchEngineActiveRuns?: Map<string, ActiveRunHandle> })
  .__patchEngineActiveRuns = activeRuns;

export function isExecutionCurrentlyRunning(executionId: string): boolean {
  return activeRuns.has(executionId);
}

export function abortRunningExecution(executionId: string): boolean {
  const handle = activeRuns.get(executionId);
  if (!handle) return false;
  handle.controller.abort();
  return true;
}

function toSchedulable(tasks: ExecutionTaskDTO[]): SchedulableTask[] {
  return tasks.map((t) => ({
    id: t.id,
    taskKey: t.taskKey,
    dependencies: t.dependencies,
    relevantFilePaths: t.relevantFilePaths,
    status: t.status,
    executionOrder: t.executionOrder,
  }));
}

/**
 * Starts or resumes the asynchronous execution loop for an approved/paused/failed execution.
 * Returns immediately after kicking off the loop; progress is streamed via SSE.
 */
export async function startAgentExecutionLoop(input: {
  userId: string;
  projectId: string;
  executionId: string;
  approvedToolCallId?: string | null;
}): Promise<{ started: boolean; alreadyRunning?: boolean }> {
  if (activeRuns.has(input.executionId)) {
    return { started: false, alreadyRunning: true };
  }

  const execution = await getOwnedAgentExecution(
    input.userId,
    input.projectId,
    input.executionId
  );

  if (execution.status === "awaiting_approval") {
    throw new Error("Execution requires approval before starting.");
  }
  if (execution.status === "cancelled" || execution.status === "completed") {
    return { started: false };
  }

  const controller = new AbortController();
  activeRuns.set(input.executionId, {
    controller,
    startedAt: Date.now(),
  });

  const isResume =
    execution.status === "paused" ||
    execution.status === "failed" ||
    execution.status === "partially_completed";

  await prisma.agentExecution.update({
    where: { id: execution.id },
    data: {
      status: "RUNNING",
      startedAt: execution.startedAt ? new Date(execution.startedAt) : new Date(),
      pausedAt: null,
    },
  });

  await emitExecutionEvent({
    executionId: execution.id,
    type: isResume ? "execution.resumed" : "execution.started",
    payload: { taskCount: execution.tasks.length },
  });

  // Run execution loop asynchronously so HTTP response returns immediately
  void runExecutionLoop({
    userId: input.userId,
    projectId: input.projectId,
    executionId: execution.id,
    controller,
    approvedToolCallId: input.approvedToolCallId ?? null,
  });

  return { started: true };
}

async function runExecutionLoop(params: {
  userId: string;
  projectId: string;
  executionId: string;
  controller: AbortController;
  approvedToolCallId: string | null;
}): Promise<void> {
  const { userId, projectId, executionId, controller } = params;
  let pendingApprovedToolCallId = params.approvedToolCallId;
  const startWallMs = Date.now();

  try {
    while (true) {
      if (controller.signal.aborted) {
        await finalizeCancelled(executionId);
        return;
      }

      const current: AgentExecutionDetailDTO = await getOwnedAgentExecution(
        userId,
        projectId,
        executionId
      );

      if (current.status === "paused" || current.status === "cancelled") {
        logExecutionInfo(executionId, `Loop exiting on status=${current.status}`);
        return;
      }

      if (Date.now() - startWallMs > current.maxDurationMs) {
        await prisma.agentExecution.update({
          where: { id: executionId },
          data: {
            status: "FAILED",
            errorCode: "EXECUTION_TIMEOUT",
            errorMessage: `Execution exceeded maximum duration (${current.maxDurationMs}ms).`,
            completedAt: new Date(),
          },
        });
        await emitExecutionEvent({
          executionId,
          type: "execution.failed",
          payload: { errorCode: "EXECUTION_TIMEOUT" },
        });
        return;
      }

      // Check if there are pending approvals blocking execution
      if (current.pendingApprovalCount > 0) {
        await prisma.agentExecution.update({
          where: { id: executionId },
          data: { status: "AWAITING_APPROVAL" },
        });
        await emitExecutionEvent({
          executionId,
          type: "execution.awaiting_approval",
          payload: { pendingApprovalCount: current.pendingApprovalCount },
        });
        return;
      }

      const nextBatch = selectNextRunnableTasks(
        toSchedulable(current.tasks),
        current.maxConcurrency
      );

      if (nextBatch.length === 0) {
        const hasCompletedMutatingToolCall = current.toolCalls.some(
          (c) =>
            c.status === "completed" &&
            (MUTATING_TOOL_NAMES as readonly string[]).includes(c.toolName)
        );
        const hasAnyChangesApplied =
          current.tasks.some((t) => t.changesApplied) ||
          hasCompletedMutatingToolCall;
        const outcome = deriveExecutionOutcome(
          current.tasks.map((t) => t.status),
          false,
          hasAnyChangesApplied
        );
        const report = await buildAndSaveFinalReport(executionId, outcome);
        await emitExecutionEvent({
          executionId,
          type:
            report.status === "completed"
              ? "execution.completed"
              : report.status === "partially_completed"
                ? "execution.partially_completed"
                : "execution.failed",
          payload: {
            status: report.status,
            verifiedFacts: report.verifiedFacts,
            hasChangesApplied: report.verifiedFacts.changesApplied,
          },
        });
        return;
      }

      // Default sequential execution (maxConcurrency = 1); safe parallel batch when > 1
      await Promise.all(
        nextBatch.map((sched) => {
          const fullTask = current.tasks.find((t) => t.id === sched.id)!;
          const approvedId = pendingApprovedToolCallId;
          pendingApprovedToolCallId = null;
          return runTaskWithVerificationAndRecovery({
            userId,
            projectId,
            execution: current,
            task: fullTask,
            signal: controller.signal,
            approvedToolCallId: approvedId,
          });
        })
      );
    }
  } catch (err) {
    logExecutionError(executionId, "Execution loop crashed", err);
    const existing = await prisma.agentExecution.findUnique({
      where: { id: executionId },
      select: { status: true },
    });
    if (existing && !isTerminalExecutionStatus(existing.status.toLowerCase() as AgentExecutionDetailDTO["status"])) {
      await prisma.agentExecution.update({
        where: { id: executionId },
        data: {
          status: "FAILED",
          errorCode: "ENGINE_CRASH",
          errorMessage: err instanceof Error ? err.message : "Unexpected execution error.",
          completedAt: new Date(),
        },
      });
      await emitExecutionEvent({
        executionId,
        type: "execution.failed",
        payload: {
          error: err instanceof Error ? err.message : "Unexpected execution error.",
        },
      });
    }
  } finally {
    activeRuns.delete(executionId);
  }
}

const MUTATING_TOOL_NAMES = [
  "create_file",
  "edit_file",
  "rename_file",
  "delete_file",
  "create_directory",
] as const;

async function loadCompletedMutationsForTask(
  executionId: string,
  taskId: string
): Promise<CompletedMutationRecord[]> {
  const rows = await prisma.agentToolCall.findMany({
    where: {
      executionId,
      taskId,
      status: "COMPLETED",
      toolName: { in: [...MUTATING_TOOL_NAMES] },
    },
    select: { toolName: true, input: true },
    orderBy: { createdAt: "asc" },
  });

  const seen = new Set<string>();
  const records: CompletedMutationRecord[] = [];
  for (const row of rows) {
    const inp = (row.input ?? {}) as Record<string, unknown>;
    const filePath =
      row.toolName === "rename_file" &&
      typeof inp.oldPath === "string" &&
      typeof inp.newPath === "string"
        ? `${inp.oldPath} -> ${inp.newPath}`
        : typeof inp.path === "string"
          ? inp.path
          : typeof inp.newPath === "string"
            ? inp.newPath
            : typeof inp.oldPath === "string"
              ? inp.oldPath
              : null;
    const key = `${row.toolName}:${filePath ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    records.push({
      toolName: row.toolName,
      filePath,
      status: "completed",
    });
  }
  return records;
}

export async function runTaskWithVerificationAndRecovery(params: {
  userId: string;
  projectId: string;
  execution: AgentExecutionDetailDTO;
  task: ExecutionTaskDTO;
  signal: AbortSignal;
  approvedToolCallId: string | null;
}): Promise<void> {
  const { userId, projectId, execution, task, signal } = params;
  const planApproved = Boolean(execution.approvedAt);

  let attempt = task.attemptCount;
  let recoveryAttempts = task.recoveryAttempts;
  let cumulativeChangesApplied = Boolean(task.changesApplied);
  if (!cumulativeChangesApplied) {
    const existingMutations = await loadCompletedMutationsForTask(
      execution.id,
      task.id
    );
    if (existingMutations.length > 0) {
      cumulativeChangesApplied = true;
    }
  }
  let recoveryContext: string | undefined;
  let approvedToolCallId = params.approvedToolCallId;
  const previousFailureSignatures: string[] = [];

  while (true) {
    attempt += 1;

    await prisma.agentExecution.update({
      where: { id: execution.id },
      data: {
        currentTaskId: task.id,
        status: "RUNNING",
        ...(execution.startedAt ? {} : { startedAt: new Date() }),
      },
    });

    await prisma.agentExecutionTask.update({
      where: { id: task.id },
      data: {
        status: "RUNNING",
        attemptCount: attempt,
        recoveryAttempts,
        changesApplied: cumulativeChangesApplied,
        startedAt: task.startedAt ? new Date(task.startedAt) : new Date(),
        errorCode: null,
        errorMessage: null,
      },
    });

    await emitExecutionEvent({
      executionId: execution.id,
      taskId: task.id,
      type: "task.started",
      payload: { taskKey: task.taskKey, title: task.title, attempt },
    });

    const taskResult = await executeSingleTask({
      userId,
      projectId,
      executionId: execution.id,
      planId: execution.planId,
      planApproved,
      task,
      attempt,
      maxToolCalls: execution.maxToolCallsPerTask,
      recoveryContext,
      approvedToolCallId,
      signal,
    });
    approvedToolCallId = null;

    // Preserve cumulative mutation state: a later failed attempt must never erase earlier successful changes.
    cumulativeChangesApplied = cumulativeChangesApplied || taskResult.changesApplied;

    if (taskResult.status === "cancelled" || signal.aborted) {
      await prisma.agentExecutionTask.update({
        where: { id: task.id },
        data: { status: "READY", changesApplied: cumulativeChangesApplied },
      });
      return;
    }

    if (taskResult.status === "awaiting_approval") {
      await prisma.agentExecutionTask.update({
        where: { id: task.id },
        data: { status: "AWAITING_APPROVAL", changesApplied: cumulativeChangesApplied },
      });
      return;
    }

    // If the task succeeded and modified files (in this or an earlier attempt), run real verification
    let verificationStatus: ExecutionTaskDTO["verificationStatus"] = "skipped";
    let verificationFailureOutput = "";
    let verificationFailureStdout = "";

    if (taskResult.status === "completed") {
      if (cumulativeChangesApplied) {
        const verification = await runTaskVerification({
          userId,
          projectId,
          executionId: execution.id,
          taskId: task.id,
          planApproved,
          signal,
        });
        verificationStatus = verification.overallStatus;
        if (verificationStatus === "failed") {
          const failedChecks = verification.verifications.filter(
            (v) => v.status === "failed"
          );
          verificationFailureStdout = failedChecks
            .map((v) => v.stdout)
            .filter(Boolean)
            .join("\n---\n");
          verificationFailureOutput = failedChecks
            .map(
              (v) =>
                `${v.command} (exit ${v.exitCode}):\n${[v.stderr, v.stdout].filter(Boolean).join("\n")}`
            )
            .join("\n---\n");
        }
      } else {
        // Check if this task already ran a verification command directly
        const existingVerifications = await prisma.agentVerification.findMany({
          where: { executionId: execution.id, taskId: task.id },
          select: { status: true, command: true, exitCode: true, stdout: true, stderr: true },
        });
        if (existingVerifications.some((v) => v.status === "FAILED")) {
          verificationStatus = "failed";
          const failedChecks = existingVerifications.filter((v) => v.status === "FAILED");
          verificationFailureStdout = failedChecks
            .map((v) => v.stdout)
            .filter(Boolean)
            .join("\n---\n");
          verificationFailureOutput = failedChecks
            .map(
              (v) =>
                `${v.command} (exit ${v.exitCode}):\n${[v.stderr, v.stdout].filter(Boolean).join("\n")}`
            )
            .join("\n---\n");
        } else if (existingVerifications.some((v) => v.status === "PASSED")) {
          verificationStatus = "passed";
        } else if (existingVerifications.some((v) => v.status === "SKIPPED")) {
          verificationStatus = "skipped";
        } else {
          verificationStatus = "not_available";
        }
      }
    }

    const succeeded =
      taskResult.status === "completed" && verificationStatus !== "failed";

    if (succeeded) {
      await prisma.$transaction(async (tx) => {
        await tx.agentExecutionTask.update({
          where: { id: task.id },
          data: {
            status: "COMPLETED",
            changesApplied: cumulativeChangesApplied,
            verificationStatus: toDbVerificationStatus(verificationStatus),
            output: {
              summary: taskResult.summary,
              toolCallsExecuted: taskResult.toolCallsExecuted,
            },
            completedAt: new Date(),
          },
        });

        const allRows = await tx.agentExecutionTask.findMany({
          where: { executionId: execution.id },
        });
        const newlyReady = findNewlyReadyTasks(
          allRows.map((r) => ({
            id: r.id,
            taskKey: r.taskKey,
            dependencies: Array.isArray(r.dependencies) ? (r.dependencies as string[]) : [],
            relevantFilePaths: Array.isArray(r.relevantFilePaths)
              ? (r.relevantFilePaths as string[])
              : [],
            status: r.status.toLowerCase() as ExecutionTaskDTO["status"],
            executionOrder: r.executionOrder,
          }))
        );
        for (const r of newlyReady) {
          if (r.status === "pending") {
            await tx.agentExecutionTask.update({
              where: { id: r.id },
              data: { status: toDbExecTaskStatus("ready") },
            });
          }
        }
      });

      if (recoveryAttempts > 0) {
        await emitExecutionEvent({
          executionId: execution.id,
          taskId: task.id,
          type: "recovery.completed",
          payload: {
            taskKey: task.taskKey,
            recoveryAttempt: recoveryAttempts,
            changesApplied: cumulativeChangesApplied,
            verificationStatus,
          },
        });
      }

      await emitExecutionEvent({
        executionId: execution.id,
        taskId: task.id,
        type: "task.completed",
        payload: {
          taskKey: task.taskKey,
          title: task.title,
          changesApplied: cumulativeChangesApplied,
          verificationStatus,
          recoveryAttempts,
          summary: taskResult.summary,
        },
      });
      return;
    }

    // Failure or failed verification -> Stage 9.5 root-cause diagnosis & Stage 8.3 mutation-aware bounded recovery
    const completedMutations = await loadCompletedMutationsForTask(
      execution.id,
      task.id
    );
    if (completedMutations.length > 0) {
      cumulativeChangesApplied = true;
    }

    const verificationFailed = verificationStatus === "failed";
    const errorMessage = verificationFailed
      ? `Verification failed after applying changes.`
      : taskResult.errorMessage || "Task failed.";

    const actualModifiedPaths = completedMutations
      .map((m) => m.filePath)
      .filter((p): p is string => Boolean(p));

    const diagnosis = diagnoseExecutionErrors({
      errorMessage,
      stdout: verificationFailureStdout || undefined,
      stderr: verificationFailureOutput || undefined,
      recentlyModifiedFiles:
        actualModifiedPaths.length > 0
          ? actualModifiedPaths
          : task.relevantFilePaths,
      previousFailureSignatures,
      operationType: verificationFailed
        ? "verification"
        : completedMutations[completedMutations.length - 1]?.toolName ?? "task_execution",
    });

    const failureKind = classifyRecoveryFailureKind({
      changesApplied: cumulativeChangesApplied,
      verificationFailed,
      diagnosis,
      completedMutations,
      taskRelevantFiles: task.relevantFilePaths,
    });

    const decision = evaluateTaskRecoveryPolicy({
      attemptCount: attempt,
      recoveryAttempts,
      maxAutoRecoveryAttempts: execution.maxAutoRecoveryAttempts,
      maxTotalAttemptsPerTask: execution.maxTotalAttemptsPerTask,
      wasCancelled: signal.aborted,
      lastRiskCategory: taskResult.lastRiskCategory,
      errorCode: taskResult.errorCode,
    });

    if (decision.shouldAutoRetry && !diagnosis.shouldEscalate) {
      previousFailureSignatures.push(diagnosis.failureSignature);
      recoveryAttempts += 1;
      await prisma.agentExecution.update({
        where: { id: execution.id },
        data: { status: toDbExecStatus("recovering") },
      });
      await emitExecutionEvent({
        executionId: execution.id,
        taskId: task.id,
        type: "recovery.started",
        payload: {
          taskKey: task.taskKey,
          recoveryAttempt: recoveryAttempts,
          reason: decision.reason,
          errorMessage,
          diagnosisCategory: diagnosis.primaryCategory,
          diagnosisSummary: diagnosis.summary,
          failureKind,
          changesApplied: cumulativeChangesApplied,
          completedMutationCount: completedMutations.length,
        },
      });
      recoveryContext = buildRecoveryContextPrompt({
        taskTitle: task.title,
        attempt,
        errorMessage,
        verificationOutput: verificationFailureOutput || undefined,
        verificationStdout: verificationFailureStdout || undefined,
        verificationFailed,
        changesApplied: cumulativeChangesApplied,
        completedMutations,
        taskRelevantFiles: task.relevantFilePaths,
        failureKind,
        recentlyModifiedFiles: task.relevantFilePaths,
        previousFailureSignatures,
      });
      continue;
    }

    // Recovery exhausted or disallowed -> mark failed & block transitive dependents
    await prisma.$transaction(async (tx) => {
      await tx.agentExecutionTask.update({
        where: { id: task.id },
        data: {
          status: "FAILED",
          changesApplied: cumulativeChangesApplied,
          verificationStatus: toDbVerificationStatus(verificationStatus),
          errorCode: taskResult.errorCode ?? (verificationFailed ? "VERIFICATION_FAILED" : "TASK_FAILED"),
          errorMessage,
          completedAt: new Date(),
        },
      });

      const allRows = await tx.agentExecutionTask.findMany({
        where: { executionId: execution.id },
      });
      const toBlock = findTransitiveDependents(
        allRows.map((r) => ({
          id: r.id,
          taskKey: r.taskKey,
          dependencies: Array.isArray(r.dependencies) ? (r.dependencies as string[]) : [],
          relevantFilePaths: Array.isArray(r.relevantFilePaths)
            ? (r.relevantFilePaths as string[])
            : [],
          status: r.status.toLowerCase() as ExecutionTaskDTO["status"],
          executionOrder: r.executionOrder,
        })),
        task.taskKey
      );

      for (const b of toBlock) {
        await tx.agentExecutionTask.update({
          where: { id: b.id },
          data: {
            status: "BLOCKED",
            errorCode: "DEPENDENCY_FAILED",
            errorMessage: `Blocked because dependency "${task.taskKey}" failed.`,
          },
        });
      }
    });

    if (diagnosis.shouldEscalate) {
      await emitExecutionEvent({
        executionId: execution.id,
        taskId: task.id,
        type: "recovery.escalated",
        payload: {
          taskKey: task.taskKey,
          reason: diagnosis.escalationReason ?? "Manual review required.",
          diagnosisCategory: diagnosis.primaryCategory,
          diagnosisSummary: diagnosis.summary,
          affectedFiles: diagnosis.affectedFiles,
          changesApplied: cumulativeChangesApplied,
          recoveryAttempts,
        },
      });
    }

    await emitExecutionEvent({
      executionId: execution.id,
      taskId: task.id,
      type: "task.failed",
      payload: {
        taskKey: task.taskKey,
        title: task.title,
        errorMessage,
        changesApplied: cumulativeChangesApplied,
        verificationStatus,
        recoveryAttempts,
        failureKind,
        recoveryEscalated: diagnosis.shouldEscalate,
        recoveryReason: diagnosis.shouldEscalate
          ? `Recovery escalated: ${diagnosis.escalationReason ?? "Manual review required."}`
          : decision.reason,
      },
    });
    return;
  }
}

async function finalizeCancelled(executionId: string): Promise<void> {
  const existing = await prisma.agentExecution.findUnique({
    where: { id: executionId },
    select: { status: true },
  });
  if (existing?.status === "CANCELLED") return;

  await prisma.agentExecution.update({
    where: { id: executionId },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      completedAt: new Date(),
      errorCode: "CANCELLED",
      errorMessage: "Execution was cancelled by user.",
    },
  });
  await emitExecutionEvent({
    executionId,
    type: "execution.cancelled",
    payload: { cancelled: true },
  });
}
