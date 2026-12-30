import "server-only";
import { prisma } from "@/lib/prisma";
import { fromDbProjectSource, toDbProjectSource } from "@/lib/projects/types";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import { evaluateCommandPolicy } from "@/lib/agent/execution/command-policy";
import { getExecutionProviderForSource } from "@/lib/agent/execution/provider-registry";
import type { ExecutionProjectContext } from "@/lib/agent/execution/execution-provider";
import { resolveWorkspaceCwd } from "@/lib/agent/execution/workspace-materializer";
import {
  cancelActiveExecution,
  getActiveExecutionCountForUser,
  runManagedProcess,
} from "@/lib/agent/execution/process-manager";
import {
  createExecutionRecord,
  finalizeExecutionRecord,
  getOwnedExecutionById,
  listProjectExecutions,
  markExecutionCancelled,
  markExecutionRunning,
  recordExecutionApproval,
} from "@/lib/agent/execution/execution-history";
import {
  ExecutionError,
  MAX_CONCURRENT_EXECUTIONS_PER_USER,
  type CommandExecutionDetailDTO,
  type CommandExecutionStatus,
  type ExecutionCapabilities,
  type ExecutionEnvironmentInfo,
  type ExecutionStreamEvent,
} from "@/lib/agent/execution/execution-types";

async function buildExecutionContext(
  userId: string,
  projectId: string
): Promise<ExecutionProjectContext> {
  const project = await validateProjectOwnership(userId, projectId);
  const source = fromDbProjectSource(project.source);

  return {
    id: project.id,
    userId: project.userId,
    source,
    name: project.name,
    packageManager: project.packageManager,
    framework: project.framework,
    primaryLanguage: project.primaryLanguage,
    selectedBranch: project.selectedBranch,
    defaultBranch: project.defaultBranch,
    loadMaterializableFiles:
      source === "created"
        ? async () => {
            const rows = await prisma.projectFile.findMany({
              where: { projectId: project.id },
              select: { path: true, content: true, size: true },
              orderBy: { path: "asc" },
            });
            return rows;
          }
        : undefined,
  };
}

/**
 * Validates optional conversation/plan/task linkage so executions can only be
 * associated with resources owned by the same user and project.
 */
async function validateLinkage(input: {
  userId: string;
  projectId: string;
  conversationId?: string;
  planId?: string;
  taskId?: string;
}): Promise<{
  conversationId: string | null;
  planId: string | null;
  taskId: string | null;
}> {
  let conversationId: string | null = null;
  let planId: string | null = null;
  let taskId: string | null = null;

  if (input.conversationId) {
    const conv = await prisma.agentConversation.findFirst({
      where: {
        id: input.conversationId,
        projectId: input.projectId,
        userId: input.userId,
      },
      select: { id: true },
    });
    if (!conv) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced conversation was not found for this project.",
        404
      );
    }
    conversationId = conv.id;
  }

  if (input.planId) {
    const plan = await prisma.agentTaskPlan.findFirst({
      where: {
        id: input.planId,
        projectId: input.projectId,
        userId: input.userId,
      },
      select: { id: true },
    });
    if (!plan) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task plan was not found for this project.",
        404
      );
    }
    planId = plan.id;
  }

  if (input.taskId) {
    const task = await prisma.agentTask.findFirst({
      where: {
        id: input.taskId,
        plan: {
          projectId: input.projectId,
          userId: input.userId,
        },
      },
      select: { id: true, planId: true },
    });
    if (!task) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task was not found for this project.",
        404
      );
    }
    if (planId && task.planId !== planId) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task does not belong to the specified plan.",
        400
      );
    }
    taskId = task.id;
    planId = task.planId;
  }

  return { conversationId, planId, taskId };
}

/**
 * Updates an associated Stage 4 AgentTask accurately after command execution finishes.
 * - Failed / timed_out -> marks task FAILED with safe error metadata.
 * - Cancelled -> never marks task COMPLETED.
 * - Completed (exit 0) -> records latestExecution metadata without auto-executing other tasks.
 */
async function syncLinkedTaskAfterExecution(
  execution: CommandExecutionDetailDTO
): Promise<void> {
  if (!execution.taskId) return;
  try {
    const existing = await prisma.agentTask.findUnique({
      where: { id: execution.taskId },
      select: { id: true, status: true, metadata: true },
    });
    if (!existing) return;

    const existingMeta =
      existing.metadata && typeof existing.metadata === "object"
        ? (existing.metadata as Record<string, unknown>)
        : {};

    const latestExecution = {
      executionId: execution.id,
      displayCommand: execution.displayCommand,
      status: execution.status,
      exitCode: execution.exitCode,
      durationMs: execution.durationMs,
      completedAt: execution.completedAt,
    };

    const nextStatus =
      execution.status === "failed" || execution.status === "timed_out"
        ? "FAILED"
        : existing.status;

    await prisma.agentTask.update({
      where: { id: execution.taskId },
      data: {
        status: nextStatus,
        metadata: {
          ...existingMeta,
          latestExecution,
        },
      },
    });
  } catch (err) {
    console.error(
      "[execution] Failed to sync linked task metadata:",
      err instanceof Error ? err.message : "unknown error"
    );
  }
}

export async function getProjectExecutionCapabilities(
  userId: string,
  projectId: string
): Promise<ExecutionCapabilities> {
  const ctx = await buildExecutionContext(userId, projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  return provider.getCapabilities(ctx);
}

export async function getProjectExecutionEnvironment(
  userId: string,
  projectId: string
): Promise<ExecutionEnvironmentInfo> {
  const ctx = await buildExecutionContext(userId, projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  return provider.detectEnvironment(ctx);
}

export async function getProjectExecutionHistory(input: {
  userId: string;
  projectId: string;
  limit?: number;
  offset?: number;
  conversationId?: string;
  planId?: string;
  taskId?: string;
  status?: CommandExecutionStatus;
}) {
  await validateProjectOwnership(input.userId, input.projectId);
  return listProjectExecutions(input);
}

export async function getProjectExecutionDetail(
  userId: string,
  projectId: string,
  executionId: string
): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(userId, projectId);
  const exec = await getOwnedExecutionById(userId, projectId, executionId);
  if (!exec) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }
  return exec;
}

/**
 * Validates and creates a CommandExecution record.
 * - Rejects unsupported project sources (LOCAL without bridge, GITHUB read-only).
 * - Blocks dangerous commands permanently (never asks approval for them).
 * - Places mutating commands into `awaiting_approval` regardless of any client flags.
 * - Places permitted read-only commands into `queued` ready for immediate execution.
 */
export async function createValidatedExecution(input: {
  userId: string;
  projectId: string;
  command: string;
  args: string[];
  workingDirectory?: string;
  timeoutMs?: number;
  conversationId?: string;
  planId?: string;
  taskId?: string;
}): Promise<{
  execution: CommandExecutionDetailDTO;
  canRunImmediately: boolean;
}> {
  const ctx = await buildExecutionContext(input.userId, input.projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  const capabilities = await provider.getCapabilities(ctx);

  if (!capabilities.supported) {
    throw new ExecutionError(
      capabilities.requiresBridge ? "BRIDGE_REQUIRED" : "EXECUTION_NOT_SUPPORTED",
      capabilities.blockedReason ||
        "Command execution is not supported for this project source.",
      501
    );
  }

  const links = await validateLinkage({
    userId: input.userId,
    projectId: input.projectId,
    conversationId: input.conversationId,
    planId: input.planId,
    taskId: input.taskId,
  });

  const decision = evaluateCommandPolicy({
    command: input.command,
    args: input.args,
    workingDirectory: input.workingDirectory,
    timeoutMs: input.timeoutMs,
  });

  if (!decision.allowed) {
    const blockedRecord = await createExecutionRecord({
      projectId: ctx.id,
      userId: ctx.userId,
      source: toDbProjectSource(ctx.source),
      provider: provider.id,
      conversationId: links.conversationId,
      planId: links.planId,
      taskId: links.taskId,
      command: decision.normalizedCommand,
      args: decision.normalizedArgs,
      displayCommand: decision.displayCommand,
      workingDirectory: decision.normalizedWorkingDirectory,
      riskLevel: "dangerous",
      status: "blocked",
      requiresApproval: false,
      timeoutMs: decision.timeoutMs,
      errorCode: decision.code ?? "COMMAND_BLOCKED",
      errorMessage: decision.reason ?? "Command blocked by PATCH security policy.",
    });

    throw new ExecutionError(
      decision.code ?? "COMMAND_BLOCKED",
      decision.reason ?? "Command blocked by PATCH security policy.",
      403,
      { executionId: blockedRecord.id }
    );
  }

  const needsApproval = decision.requiresApproval;
  const record = await createExecutionRecord({
    projectId: ctx.id,
    userId: ctx.userId,
    source: toDbProjectSource(ctx.source),
    provider: provider.id,
    conversationId: links.conversationId,
    planId: links.planId,
    taskId: links.taskId,
    command: decision.normalizedCommand,
    args: decision.normalizedArgs,
    displayCommand: decision.displayCommand,
    workingDirectory: decision.normalizedWorkingDirectory,
    riskLevel: decision.riskLevel,
    status: needsApproval ? "awaiting_approval" : "queued",
    requiresApproval: needsApproval,
    timeoutMs: decision.timeoutMs,
  });

  return {
    execution: record,
    canRunImmediately: !needsApproval,
  };
}

/**
 * Runs a queued or server-approved execution while streaming real stdout/stderr events.
 * Always cleans up the isolated temp workspace in a `finally` block.
 */
export async function* executePreparedCommandStream(input: {
  userId: string;
  projectId: string;
  executionId: string;
  signal?: AbortSignal;
}): AsyncGenerator<ExecutionStreamEvent, CommandExecutionDetailDTO, unknown> {
  const ctx = await buildExecutionContext(input.userId, input.projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  const execution = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );

  if (!execution) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }

  if (execution.requiresApproval && !execution.approvedAt) {
    throw new ExecutionError(
      "APPROVAL_REQUIRED",
      "This command requires explicit server-side approval before running.",
      403
    );
  }

  if (execution.status !== "queued" && execution.status !== "awaiting_approval") {
    throw new ExecutionError(
      "EXECUTION_ALREADY_FINISHED",
      `Execution cannot run from status "${execution.status}".`,
      409
    );
  }

  if (getActiveExecutionCountForUser(input.userId) >= MAX_CONCURRENT_EXECUTIONS_PER_USER) {
    throw new ExecutionError(
      "CONCURRENCY_LIMIT_EXCEEDED",
      `Too many concurrent executions running (max ${MAX_CONCURRENT_EXECUTIONS_PER_USER}). Stop or wait for an existing command.`,
      429
    );
  }

  // Re-validate command policy before spawning (defense in depth)
  const decision = evaluateCommandPolicy({
    command: execution.command,
    args: execution.arguments,
    workingDirectory: execution.workingDirectory,
    timeoutMs: execution.timeoutMs,
  });
  if (!decision.allowed) {
    const blocked = await finalizeExecutionRecord({
      executionId: execution.id,
      status: "blocked",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 0,
      errorCode: decision.code ?? "COMMAND_BLOCKED",
      errorMessage: decision.reason ?? "Command blocked by security policy.",
    });
    yield { type: "done", execution: blocked };
    return blocked;
  }

  const running = await markExecutionRunning(execution.id);
  yield { type: "meta", execution: running };
  yield {
    type: "status",
    executionId: execution.id,
    status: "running",
    message: "Preparing isolated workspace…",
  };

  let workspace: Awaited<ReturnType<typeof provider.prepareWorkspace>> | null = null;
  const queuedEvents: ExecutionStreamEvent[] = [];
  let notifyWaiter: (() => void) | null = null;
  let finished = false;

  const pushEvent = (evt: ExecutionStreamEvent) => {
    queuedEvents.push(evt);
    notifyWaiter?.();
    notifyWaiter = null;
  };

  let result: Awaited<ReturnType<typeof runManagedProcess>>;
  try {
    workspace = await provider.prepareWorkspace(ctx);
    const resolvedCwd = await resolveWorkspaceCwd(
      workspace.rootDir,
      decision.normalizedWorkingDirectory
    );

    const runPromise = runManagedProcess({
      executionId: execution.id,
      userId: input.userId,
      command: decision.normalizedCommand,
      args: decision.normalizedArgs,
      cwd: resolvedCwd,
      workspaceRoot: workspace.rootDir,
      timeoutMs: decision.timeoutMs,
      signal: input.signal,
      onStdout: (chunk, truncated) =>
        pushEvent({ type: "stdout", executionId: execution.id, chunk, truncated }),
      onStderr: (chunk, truncated) =>
        pushEvent({ type: "stderr", executionId: execution.id, chunk, truncated }),
    }).then((processResult) => {
      finished = true;
      notifyWaiter?.();
      notifyWaiter = null;
      return processResult;
    });

    while (!finished || queuedEvents.length > 0) {
      if (queuedEvents.length > 0) {
        const next = queuedEvents.shift()!;
        yield next;
        continue;
      }
      await new Promise<void>((resolve) => {
        notifyWaiter = resolve;
      });
    }

    result = await runPromise;
  } catch (error) {
    const message =
      error instanceof ExecutionError
        ? error.message
        : "Unable to prepare isolated workspace or launch command.";
    const code = error instanceof ExecutionError ? error.code : "INTERNAL_ERROR";
    console.error(
      "[execution/stream] Workspace/process error:",
      error instanceof Error ? error.message : "unknown error"
    );

    const finalized = await finalizeExecutionRecord({
      executionId: execution.id,
      status: "failed",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: message,
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 0,
      errorCode: code,
      errorMessage: message,
    });
    await syncLinkedTaskAfterExecution(finalized);
    yield { type: "error", executionId: execution.id, code, message };
    yield { type: "done", execution: finalized };
    return finalized;
  } finally {
    if (workspace) {
      await workspace.cleanup();
    }
  }

  try {
    const finalized = await finalizeExecutionRecord({
      executionId: execution.id,
      status: result.status,
      exitCode: result.exitCode,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      stdoutTruncated: result.stdoutTruncated,
      stderrTruncated: result.stderrTruncated,
      durationMs: result.durationMs,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      metadata: {
        materializedFileCount: workspace.fileCount,
        materializedBytes: workspace.totalBytes,
        skippedSensitiveCount: workspace.skippedSensitiveCount,
        skippedLargeCount: workspace.skippedLargeCount,
        ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
      },
    });

    await syncLinkedTaskAfterExecution(finalized);
    yield { type: "done", execution: finalized };
    return finalized;
  } catch (persistError) {
    const persistMsg =
      persistError instanceof Error ? persistError.message : "unknown error";
    console.error(
      "[execution/stream] Failed to persist execution result:",
      persistMsg
    );
    const fallbackErrorMessage =
      result.errorMessage ??
      "Command finished, but its result could not be persisted to execution history.";
    const fallbackCode = result.errorCode ?? "PERSISTENCE_ERROR";

    try {
      const fallback = await finalizeExecutionRecord({
        executionId: execution.id,
        status: result.status === "completed" ? "completed" : "failed",
        exitCode: null,
        signal: null,
        stdout: result.stdout,
        stderr: result.stderr,
        stdoutTruncated: result.stdoutTruncated,
        stderrTruncated: result.stderrTruncated,
        durationMs: result.durationMs,
        errorCode: fallbackCode,
        errorMessage: fallbackErrorMessage,
      });
      await syncLinkedTaskAfterExecution(fallback);
      yield { type: "done", execution: fallback };
      return fallback;
    } catch {
      yield {
        type: "error",
        executionId: execution.id,
        code: "INTERNAL_ERROR",
        message: fallbackErrorMessage,
        status: 500,
      };
      throw new ExecutionError("INTERNAL_ERROR", fallbackErrorMessage, 500);
    }
  }
}

/**
 * Convenience non-streaming runner used by JSON API requests and agent tools.
 */
export async function executePreparedCommand(input: {
  userId: string;
  projectId: string;
  executionId: string;
  signal?: AbortSignal;
}): Promise<CommandExecutionDetailDTO> {
  let finalExecution: CommandExecutionDetailDTO | null = null;
  for await (const event of executePreparedCommandStream(input)) {
    if (event.type === "done") {
      finalExecution = event.execution;
    }
  }
  if (!finalExecution) {
    return getProjectExecutionDetail(
      input.userId,
      input.projectId,
      input.executionId
    );
  }
  return finalExecution;
}

/**
 * Records server-side approval for an `awaiting_approval` command.
 * Never trusts client-provided `approved: true` without verifying the DB row.
 */
export async function approveExecution(input: {
  userId: string;
  projectId: string;
  executionId: string;
}): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );
  if (!existing) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }
  if (existing.status !== "awaiting_approval") {
    throw new ExecutionError(
      "APPROVAL_INVALID",
      `Execution cannot be approved from status "${existing.status}".`,
      409
    );
  }
  try {
    return await recordExecutionApproval(existing.id, input.userId);
  } catch (error) {
    console.error(
      "[execution/approve] Failed to persist approval:",
      error instanceof Error ? error.message : "unknown error"
    );
    throw new ExecutionError(
      "INTERNAL_ERROR",
      "Unable to persist command approval in execution history.",
      500
    );
  }
}

/**
 * Cancels an active running process or cancels a queued/awaiting_approval command.
 */
export async function cancelExecution(input: {
  userId: string;
  projectId: string;
  executionId: string;
  reason?: string;
}): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );
  if (!existing) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }

  if (existing.status === "queued" || existing.status === "awaiting_approval") {
    const cancelled = await markExecutionCancelled(
      existing.id,
      input.userId,
      input.reason
    );
    await syncLinkedTaskAfterExecution(cancelled);
    return cancelled;
  }

  if (existing.status === "running") {
    const signalled = cancelActiveExecution(existing.id, input.userId);
    if (!signalled) {
      const cancelled = await markExecutionCancelled(
        existing.id,
        input.userId,
        input.reason
      );
      await syncLinkedTaskAfterExecution(cancelled);
      return cancelled;
    }
    const cancelled = await markExecutionCancelled(
      existing.id,
      input.userId,
      input.reason
    );
    await syncLinkedTaskAfterExecution(cancelled);
    return cancelled;
  }

  throw new ExecutionError(
    "EXECUTION_NOT_CANCELLABLE",
    `Execution in status "${existing.status}" cannot be cancelled.`,
    409
  );
}
