import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import { toDbProjectSource } from "@/lib/projects/types";
import {
  DEFAULT_MAX_AUTO_RECOVERY_ATTEMPTS,
  DEFAULT_MAX_CONCURRENCY,
  DEFAULT_MAX_EXECUTION_DURATION_MS,
  DEFAULT_MAX_TOOL_CALLS_PER_TASK,
  DEFAULT_MAX_TOTAL_ATTEMPTS_PER_TASK,
  AgentEngineError,
  type AgentExecutionDetailDTO,
  type AgentExecutionStatus,
  type AgentExecutionSummaryDTO,
  type ExecutionFinalReport,
} from "@/lib/agent/engine/execution-types";
import {
  assertExecutionStateTransition,
  assertTaskStateTransition,
  isTerminalExecutionStatus,
} from "@/lib/agent/engine/execution-state";
import { validateExecutionDag, findNewlyReadyTasks } from "@/lib/agent/engine/task-scheduler";
import { emitExecutionEvent } from "@/lib/agent/engine/execution-events";
import {
  fromDbExecStatus,
  fromDbExecTaskStatus,
  toDbExecStatus,
  toDbExecTaskStatus,
  toExecutionDetailDTO,
  toExecutionSummaryDTO,
} from "@/lib/agent/engine/execution-mappers";

const executionDetailInclude = {
  tasks: { orderBy: [{ executionOrder: "asc" as const }, { taskKey: "asc" as const }] },
  toolCalls: { orderBy: { createdAt: "asc" as const } },
  verifications: { orderBy: { createdAt: "asc" as const } },
  approvals: { orderBy: { createdAt: "asc" as const } },
  events: { orderBy: { seq: "asc" as const }, take: 500 },
};

export async function listProjectAgentExecutions(
  userId: string,
  projectId: string,
  limit = 30
): Promise<AgentExecutionSummaryDTO[]> {
  await validateProjectOwnership(userId, projectId);
  const rows = await prisma.agentExecution.findMany({
    where: { userId, projectId },
    include: {
      tasks: true,
      approvals: { select: { decision: true } },
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
  return rows.map(toExecutionSummaryDTO);
}

export async function getOwnedAgentExecution(
  userId: string,
  projectId: string,
  executionId: string
): Promise<AgentExecutionDetailDTO> {
  await validateProjectOwnership(userId, projectId);
  const row = await prisma.agentExecution.findFirst({
    where: { id: executionId, userId, projectId },
    include: executionDetailInclude,
  });
  if (!row) {
    throw new AgentEngineError(
      "EXECUTION_NOT_FOUND",
      "Agent execution not found.",
      404
    );
  }
  return toExecutionDetailDTO(row);
}

/**
 * Creates a new AgentExecution from an existing Stage 4 AgentTaskPlan or a raw user request.
 * Prevents duplicate active executions on the same plan.
 */
export async function createAgentExecution(input: {
  userId: string;
  projectId: string;
  request?: string;
  planId?: string;
  conversationId?: string;
  maxConcurrency?: number;
}): Promise<AgentExecutionDetailDTO> {
  const project = await validateProjectOwnership(input.userId, input.projectId);
  const source = project.source;

  if (!input.planId && !input.request?.trim()) {
    throw new AgentEngineError(
      "INVALID_REQUEST",
      "Provide either an existing planId or a coding request.",
      400
    );
  }

  // If linking an existing Stage 4 plan, load & validate it
  if (input.planId) {
    const plan = await prisma.agentTaskPlan.findFirst({
      where: { id: input.planId, userId: input.userId, projectId: input.projectId },
      include: { tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] } },
    });
    if (!plan) {
      throw new AgentEngineError("PLAN_NOT_FOUND", "Referenced task plan not found.", 404);
    }

    // Prevent duplicate active execution for the same plan
    const activeExisting = await prisma.agentExecution.findFirst({
      where: {
        userId: input.userId,
        projectId: input.projectId,
        planId: plan.id,
        status: { in: ["PENDING", "PLANNING", "AWAITING_APPROVAL", "APPROVED", "RUNNING", "PAUSED", "RECOVERING"] },
      },
      select: { id: true, status: true },
    });
    if (activeExisting) {
      throw new AgentEngineError(
        "DUPLICATE_EXECUTION",
        `An active execution already exists for this plan (${activeExisting.status.toLowerCase()}).`,
        409,
        { existingExecutionId: activeExisting.id }
      );
    }

    const schedulable = plan.tasks.map((t) => ({
      id: t.id,
      taskKey: t.taskKey,
      dependencies: Array.isArray(t.dependencies)
        ? (t.dependencies as string[])
        : [],
      relevantFilePaths: Array.isArray(t.fileReferences)
        ? (t.fileReferences as Array<{ path?: string }>)
            .map((f) => f?.path ?? "")
            .filter(Boolean)
        : [],
      status: (t.status === "SKIPPED" ? "skipped" : "pending") as "skipped" | "pending",
      executionOrder: t.executionOrder,
    }));

    // Validate DAG & detect cycles before creating execution
    validateExecutionDag(schedulable);

    const planIsApproved = plan.status === "APPROVED";
    const initialStatus: AgentExecutionStatus = planIsApproved
      ? "approved"
      : "awaiting_approval";

    const created = await prisma.$transaction(async (tx) => {
      const execution = await tx.agentExecution.create({
        data: {
          userId: input.userId,
          projectId: input.projectId,
          conversationId: input.conversationId ?? plan.conversationId,
          planId: plan.id,
          planVersion: plan.version,
          request: input.request?.trim() || plan.objective,
          title: plan.title,
          objective: plan.objective,
          status: toDbExecStatus(initialStatus),
          source: toDbProjectSource(source === "LOCAL" ? "local" : source === "GITHUB" ? "github" : "created"),
          maxConcurrency: input.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
          maxAutoRecoveryAttempts: DEFAULT_MAX_AUTO_RECOVERY_ATTEMPTS,
          maxTotalAttemptsPerTask: DEFAULT_MAX_TOTAL_ATTEMPTS_PER_TASK,
          maxToolCallsPerTask: DEFAULT_MAX_TOOL_CALLS_PER_TASK,
          maxDurationMs: DEFAULT_MAX_EXECUTION_DURATION_MS,
          approvedAt: planIsApproved ? plan.approvedAt ?? new Date() : null,
          approvedByUserId: planIsApproved ? plan.approvedByUserId ?? input.userId : null,
        },
      });

      for (const task of plan.tasks) {
        const deps = Array.isArray(task.dependencies) ? (task.dependencies as string[]) : [];
        const fileRefs = Array.isArray(task.fileReferences)
          ? (task.fileReferences as Array<{ path?: string }>)
              .map((f) => f?.path ?? "")
              .filter(Boolean)
          : [];
        const initialTaskStatus =
          task.status === "SKIPPED"
            ? "SKIPPED"
            : deps.length === 0
              ? "READY"
              : "PENDING";

        await tx.agentExecutionTask.create({
          data: {
            executionId: execution.id,
            planTaskId: task.id,
            taskKey: task.taskKey,
            title: task.title,
            description: task.description,
            objective: task.expectedOutcome || task.title,
            dependencies: deps as Prisma.InputJsonValue,
            requiredTools: [] as Prisma.InputJsonValue,
            relevantFilePaths: fileRefs as Prisma.InputJsonValue,
            riskLevel: task.riskLevel,
            executionOrder: task.executionOrder,
            status: initialTaskStatus,
          },
        });
      }

      if (!planIsApproved) {
        const allFiles = Array.from(
          new Set(schedulable.flatMap((t) => t.relevantFilePaths))
        );
        await tx.agentExecutionApproval.create({
          data: {
            executionId: execution.id,
            kind: "PLAN",
            riskCategory: "reversible_modification",
            title: `Approve execution plan: ${plan.title}`,
            reason: "Human approval is required before PATCH executes tasks or modifies files.",
            risks: Array.isArray(plan.risks)
              ? (plan.risks as Prisma.InputJsonValue)
              : ([] as Prisma.InputJsonValue),
            affectedFiles: allFiles as Prisma.InputJsonValue,
            decision: "PENDING",
          },
        });
      }

      return tx.agentExecution.findUniqueOrThrow({
        where: { id: execution.id },
        include: executionDetailInclude,
      });
    });

    await emitExecutionEvent({
      executionId: created.id,
      type: "execution.created",
      payload: {
        title: created.title,
        planId: created.planId,
        status: initialStatus,
        taskCount: created.tasks.length,
      },
    });

    if (!planIsApproved) {
      await emitExecutionEvent({
        executionId: created.id,
        type: "execution.awaiting_approval",
        payload: { reason: "Plan approval required before execution starts." },
      });
    } else {
      await emitExecutionEvent({
        executionId: created.id,
        type: "execution.approved",
        payload: { planVersion: plan.version },
      });
    }

    return toExecutionDetailDTO(created);
  }

  // Ad-hoc execution request (creates a single awaiting_approval execution task)
  const reqText = input.request!.trim();
  const created = await prisma.$transaction(async (tx) => {
    const execution = await tx.agentExecution.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId: input.conversationId ?? null,
        request: reqText,
        title: reqText.slice(0, 120),
        objective: reqText,
        status: "AWAITING_APPROVAL",
        source,
        maxConcurrency: input.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY,
        maxAutoRecoveryAttempts: DEFAULT_MAX_AUTO_RECOVERY_ATTEMPTS,
        maxTotalAttemptsPerTask: DEFAULT_MAX_TOTAL_ATTEMPTS_PER_TASK,
        maxToolCallsPerTask: DEFAULT_MAX_TOOL_CALLS_PER_TASK,
        maxDurationMs: DEFAULT_MAX_EXECUTION_DURATION_MS,
      },
    });

    await tx.agentExecutionTask.create({
      data: {
        executionId: execution.id,
        taskKey: "T1",
        title: reqText.slice(0, 100),
        description: reqText,
        objective: reqText,
        dependencies: [] as Prisma.InputJsonValue,
        requiredTools: ["read_file", "search_files", "edit_file"] as Prisma.InputJsonValue,
        relevantFilePaths: [] as Prisma.InputJsonValue,
        riskLevel: "MEDIUM",
        executionOrder: 1,
        status: "READY",
      },
    });

    await tx.agentExecutionApproval.create({
      data: {
        executionId: execution.id,
        kind: "PLAN",
        riskCategory: "reversible_modification",
        title: "Approve execution request",
        reason: "Confirm you want PATCH to inspect files, apply changes, and run verification for this request.",
        risks: ["May modify project files after inspection."] as Prisma.InputJsonValue,
        affectedFiles: [] as Prisma.InputJsonValue,
        decision: "PENDING",
      },
    });

    return tx.agentExecution.findUniqueOrThrow({
      where: { id: execution.id },
      include: executionDetailInclude,
    });
  });

  await emitExecutionEvent({
    executionId: created.id,
    type: "execution.created",
    payload: { title: created.title, status: "awaiting_approval", taskCount: 1 },
  });

  return toExecutionDetailDTO(created);
}

export async function approveAgentExecutionOrAction(input: {
  userId: string;
  projectId: string;
  executionId: string;
  approvalId?: string;
  note?: string;
}): Promise<{
  execution: AgentExecutionDetailDTO;
  approvedToolCallId: string | null;
}> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await prisma.agentExecution.findFirst({
    where: { id: input.executionId, userId: input.userId, projectId: input.projectId },
    include: { approvals: true, tasks: true },
  });
  if (!existing) {
    throw new AgentEngineError("EXECUTION_NOT_FOUND", "Execution not found.", 404);
  }

  const now = new Date();
  const targetApproval = input.approvalId
    ? existing.approvals.find((a) => a.id === input.approvalId)
    : existing.approvals.find((a) => a.decision === "PENDING");

  if (!targetApproval && existing.status === "AWAITING_APPROVAL") {
    assertExecutionStateTransition(fromDbExecStatus(existing.status), "approved");
  }

  let approvedToolCallId: string | null = null;

  await prisma.$transaction(async (tx) => {
    if (targetApproval && targetApproval.decision === "PENDING") {
      await tx.agentExecutionApproval.update({
        where: { id: targetApproval.id },
        data: {
          decision: "APPROVED",
          decidedByUserId: input.userId,
          decisionNote: input.note ?? null,
          decidedAt: now,
        },
      });
      approvedToolCallId = targetApproval.toolCallId;

      if (targetApproval.toolCallId) {
        await tx.agentToolCall.update({
          where: { id: targetApproval.toolCallId },
          data: { approvedAt: now, approvedByUserId: input.userId },
        });
      }
      if (targetApproval.taskId) {
        await tx.agentExecutionTask.update({
          where: { id: targetApproval.taskId },
          data: { status: "READY" },
        });
      }
    }

    const currentStatus = fromDbExecStatus(existing.status);
    if (currentStatus === "awaiting_approval" || currentStatus === "pending") {
      await tx.agentExecution.update({
        where: { id: existing.id },
        data: {
          status: "APPROVED",
          approvedAt: existing.approvedAt ?? now,
          approvedByUserId: existing.approvedByUserId ?? input.userId,
        },
      });
    }
  });

  await emitExecutionEvent({
    executionId: existing.id,
    taskId: targetApproval?.taskId ?? null,
    type: "approval.resolved",
    payload: {
      approvalId: targetApproval?.id ?? null,
      decision: "approved",
      note: input.note ?? null,
    },
  });

  const updated = await getOwnedAgentExecution(
    input.userId,
    input.projectId,
    existing.id
  );
  return { execution: updated, approvedToolCallId };
}

export async function rejectAgentExecutionOrAction(input: {
  userId: string;
  projectId: string;
  executionId: string;
  approvalId?: string;
  reason?: string;
}): Promise<AgentExecutionDetailDTO> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await prisma.agentExecution.findFirst({
    where: { id: input.executionId, userId: input.userId, projectId: input.projectId },
    include: { approvals: true },
  });
  if (!existing) {
    throw new AgentEngineError("EXECUTION_NOT_FOUND", "Execution not found.", 404);
  }

  const now = new Date();
  const targetApproval = input.approvalId
    ? existing.approvals.find((a) => a.id === input.approvalId)
    : existing.approvals.find((a) => a.decision === "PENDING");

  await prisma.$transaction(async (tx) => {
    if (targetApproval && targetApproval.decision === "PENDING") {
      await tx.agentExecutionApproval.update({
        where: { id: targetApproval.id },
        data: {
          decision: "REJECTED",
          decidedByUserId: input.userId,
          decisionNote: input.reason ?? null,
          decidedAt: now,
        },
      });
      if (targetApproval.toolCallId) {
        await tx.agentToolCall.update({
          where: { id: targetApproval.toolCallId },
          data: {
            status: "REJECTED",
            errorCode: "USER_REJECTED",
            errorMessage: input.reason ?? "Rejected by user.",
            completedAt: now,
          },
        });
      }
    }

    if (targetApproval?.kind === "PLAN" || existing.status === "AWAITING_APPROVAL") {
      await tx.agentExecution.update({
        where: { id: existing.id },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          errorCode: "PLAN_REJECTED",
          errorMessage: input.reason ?? "Execution rejected by user.",
        },
      });
    }
  });

  await emitExecutionEvent({
    executionId: existing.id,
    taskId: targetApproval?.taskId ?? null,
    type: "approval.resolved",
    payload: {
      approvalId: targetApproval?.id ?? null,
      decision: "rejected",
      reason: input.reason ?? null,
    },
  });

  return getOwnedAgentExecution(input.userId, input.projectId, existing.id);
}

export async function pauseAgentExecution(
  userId: string,
  projectId: string,
  executionId: string
): Promise<AgentExecutionDetailDTO> {
  const existing = await getOwnedAgentExecution(userId, projectId, executionId);
  assertExecutionStateTransition(existing.status, "paused");

  await prisma.agentExecution.update({
    where: { id: executionId },
    data: { status: "PAUSED", pausedAt: new Date() },
  });

  await emitExecutionEvent({
    executionId,
    type: "execution.paused",
    payload: { pausedAt: new Date().toISOString() },
  });

  return getOwnedAgentExecution(userId, projectId, executionId);
}

export async function cancelAgentExecution(
  userId: string,
  projectId: string,
  executionId: string,
  reason?: string
): Promise<AgentExecutionDetailDTO> {
  const existing = await getOwnedAgentExecution(userId, projectId, executionId);
  if (isTerminalExecutionStatus(existing.status)) {
    throw new AgentEngineError(
      "EXECUTION_ALREADY_FINISHED",
      `Execution is already in terminal state "${existing.status}".`,
      409
    );
  }
  assertExecutionStateTransition(existing.status, "cancelled");

  const now = new Date();
  await prisma.agentExecution.update({
    where: { id: executionId },
    data: {
      status: "CANCELLED",
      cancelledAt: now,
      completedAt: now,
      errorCode: "CANCELLED",
      errorMessage: reason ?? "Cancelled by user.",
    },
  });

  await emitExecutionEvent({
    executionId,
    type: "execution.cancelled",
    payload: { reason: reason ?? "Cancelled by user." },
  });

  return getOwnedAgentExecution(userId, projectId, executionId);
}

export async function retryExecutionTask(
  userId: string,
  projectId: string,
  executionId: string,
  taskId: string
): Promise<AgentExecutionDetailDTO> {
  const existing = await getOwnedAgentExecution(userId, projectId, executionId);
  const task = existing.tasks.find((t) => t.id === taskId);
  if (!task) {
    throw new AgentEngineError("TASK_NOT_FOUND", "Execution task not found.", 404);
  }
  assertTaskStateTransition(task.status, "ready");

  await prisma.agentExecutionTask.update({
    where: { id: taskId },
    data: {
      status: "READY",
      errorCode: null,
      errorMessage: null,
      completedAt: null,
    },
  });

  return getOwnedAgentExecution(userId, projectId, executionId);
}

export async function skipExecutionTask(
  userId: string,
  projectId: string,
  executionId: string,
  taskId: string
): Promise<AgentExecutionDetailDTO> {
  const existing = await getOwnedAgentExecution(userId, projectId, executionId);
  const task = existing.tasks.find((t) => t.id === taskId);
  if (!task) {
    throw new AgentEngineError("TASK_NOT_FOUND", "Execution task not found.", 404);
  }
  assertTaskStateTransition(task.status, "skipped");

  await prisma.$transaction(async (tx) => {
    await tx.agentExecutionTask.update({
      where: { id: taskId },
      data: {
        status: "SKIPPED",
        completedAt: new Date(),
      },
    });

    const refreshed = await tx.agentExecutionTask.findMany({
      where: { executionId },
    });
    const newlyReady = findNewlyReadyTasks(
      refreshed.map((r) => ({
        id: r.id,
        taskKey: r.taskKey,
        dependencies: Array.isArray(r.dependencies) ? (r.dependencies as string[]) : [],
        relevantFilePaths: Array.isArray(r.relevantFilePaths)
          ? (r.relevantFilePaths as string[])
          : [],
        status: fromDbExecTaskStatus(r.status),
        executionOrder: r.executionOrder,
      }))
    );

    for (const ready of newlyReady) {
      await tx.agentExecutionTask.update({
        where: { id: ready.id },
        data: { status: toDbExecTaskStatus("ready") },
      });
    }
  });

  await emitExecutionEvent({
    executionId,
    taskId,
    type: "task.skipped",
    payload: { taskKey: task.taskKey, title: task.title },
  });

  return getOwnedAgentExecution(userId, projectId, executionId);
}

/**
 * Builds an honest final execution report strictly separating verified facts
 * from any AI-generated explanation.
 */
export async function buildAndSaveFinalReport(
  executionId: string,
  finalStatus: AgentExecutionStatus,
  aiExplanation: string | null = null
): Promise<ExecutionFinalReport> {
  const full = await prisma.agentExecution.findUniqueOrThrow({
    where: { id: executionId },
    include: {
      tasks: true,
      toolCalls: true,
      verifications: true,
    },
  });

  const filesCreated = new Set<string>();
  const filesModified = new Set<string>();
  const filesDeleted = new Set<string>();
  const commandsExecuted: ExecutionFinalReport["verifiedFacts"]["commandsExecuted"] = [];

  for (const call of full.toolCalls) {
    if (call.status !== "COMPLETED") continue;
    const inp = (call.input ?? {}) as Record<string, unknown>;
    const filePath = typeof inp.path === "string" ? inp.path : null;
    if (call.toolName === "create_file" && filePath) filesCreated.add(filePath);
    if (call.toolName === "edit_file" && filePath) filesModified.add(filePath);
    if (call.toolName === "delete_file" && filePath) filesDeleted.add(filePath);
    if (call.toolName === "run_command" || call.toolName === "run_verification") {
      const cmd = [
        String(inp.command ?? ""),
        ...(Array.isArray(inp.args) ? inp.args.map(String) : []),
      ]
        .join(" ")
        .trim();
      const out = (call.output ?? {}) as Record<string, unknown>;
      commandsExecuted.push({
        command: cmd,
        exitCode: typeof out.exitCode === "number" ? out.exitCode : null,
        status: call.status.toLowerCase(),
        durationMs: call.durationMs,
      });
    }
  }

  const remainingIssues = full.tasks
    .filter((t) => t.status === "FAILED" || t.status === "BLOCKED")
    .map((t) => `${t.taskKey}: ${t.title} (${t.status.toLowerCase()}${t.errorMessage ? ` — ${t.errorMessage}` : ""})`);

  const report: ExecutionFinalReport = {
    completedAt: new Date().toISOString(),
    status: finalStatus,
    verifiedFacts: {
      tasksCompleted: full.tasks.filter((t) => t.status === "COMPLETED").length,
      tasksSkipped: full.tasks.filter((t) => t.status === "SKIPPED").length,
      tasksFailed: full.tasks.filter((t) => t.status === "FAILED").length,
      tasksBlocked: full.tasks.filter((t) => t.status === "BLOCKED").length,
      filesCreated: Array.from(filesCreated),
      filesModified: Array.from(filesModified),
      filesDeleted: Array.from(filesDeleted),
      commandsExecuted,
      verifications: full.verifications.map((v) => ({
        checkType: v.checkType,
        command: v.command,
        status: v.status.toLowerCase() as ExecutionFinalReport["verifiedFacts"]["verifications"][number]["status"],
        exitCode: v.exitCode,
        durationMs: v.durationMs,
      })),
      remainingIssues,
    },
    aiExplanation,
  };

  await prisma.agentExecution.update({
    where: { id: executionId },
    data: {
      status: toDbExecStatus(finalStatus),
      summary: report as unknown as Prisma.InputJsonValue,
      completedAt: new Date(),
    },
  });

  return report;
}
