import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  applyDependencyStateToTasks,
} from "@/lib/agent/planning/dependency-resolver";
import { validateTaskPlan } from "@/lib/agent/planning/task-validator";
import {
  fromDbCategory,
  fromDbComplexity,
  fromDbPlanStatus,
  fromDbPriority,
  fromDbRisk,
  fromDbTaskStatus,
  loadOwnedPlanWithDetails,
  toDbTaskStatus,
  toPlanDetailDTO,
} from "@/lib/agent/planning/task-planner-service";
import {
  TaskPlanError,
  type AgentTaskPlanDetailDTO,
  type PlannedTaskInput,
  type TaskFileReference,
} from "@/lib/agent/planning/task-types";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asFileRefs(value: unknown): TaskFileReference[] {
  if (!Array.isArray(value)) return [];
  return value as TaskFileReference[];
}

/**
 * Explicit, transactional plan approval by an authenticated user.
 * - Rejects unconfirmed or stale-version approval requests.
 * - Rejects approving draft/rejected/cancelled/superseded/already-approved plans.
 * - Re-validates the entire dependency graph server-side before approving.
 * - Never executes tasks or marks tasks completed.
 */
export async function approveProjectTaskPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  expectedVersion: number;
  confirmApproval: boolean;
}): Promise<AgentTaskPlanDetailDTO> {
  if (!input.confirmApproval) {
    throw new TaskPlanError(
      "Explicit user confirmation is required to approve a plan.",
      400,
      "APPROVAL_CONFIRMATION_REQUIRED"
    );
  }

  const existing = await loadOwnedPlanWithDetails(
    input.userId,
    input.projectId,
    input.planId
  );

  if (existing.status === "APPROVED") {
    throw new TaskPlanError(
      "This plan has already been approved.",
      409,
      "ALREADY_APPROVED"
    );
  }

  if (existing.status !== "AWAITING_REVIEW") {
    throw new TaskPlanError(
      `Only plans awaiting review can be approved (current status: "${fromDbPlanStatus(existing.status)}").`,
      409,
      "INVALID_STATE_TRANSITION"
    );
  }

  if (existing.version !== input.expectedVersion) {
    throw new TaskPlanError(
      "This plan has changed since you opened it. Review the latest version before approving.",
      409,
      "VERSION_CONFLICT",
      { currentVersion: existing.version, expectedVersion: input.expectedVersion }
    );
  }

  const taskInputs: PlannedTaskInput[] = existing.tasks.map((row) => ({
    id: row.taskKey,
    title: row.title,
    description: row.description,
    category: fromDbCategory(row.category),
    priority: fromDbPriority(row.priority),
    complexity: fromDbComplexity(row.complexity),
    status: fromDbTaskStatus(row.status),
    dependencies: asStringArray(row.dependencies),
    fileReferences: asFileRefs(row.fileReferences),
    expectedOutcome: row.expectedOutcome,
    acceptanceCriteria: asStringArray(row.acceptanceCriteria),
    verification: row.verification,
    riskLevel: fromDbRisk(row.riskLevel),
    executionOrder: row.executionOrder,
  }));

  // Server-side re-validation before approval
  const validation = validateTaskPlan(taskInputs);
  if (!validation.valid) {
    throw new TaskPlanError(
      validation.errors[0] || "Plan failed validation and cannot be approved.",
      400,
      "PLAN_VALIDATION_FAILED",
      { errors: validation.errors }
    );
  }

  const approvedTasks = applyDependencyStateToTasks(
    validation.normalizedTasks,
    validation.dependencyGraph,
    { planApproved: true }
  );

  const now = new Date();
  const nextVersion = existing.version + 1;

  const updated = await prisma.$transaction(async (tx) => {
    const planUpdate = await tx.agentTaskPlan.updateMany({
      where: {
        id: existing.id,
        userId: input.userId,
        projectId: input.projectId,
        version: input.expectedVersion,
        status: "AWAITING_REVIEW",
      },
      data: {
        status: "APPROVED",
        version: nextVersion,
        approvedAt: now,
        approvedByUserId: input.userId,
        validationWarnings: validation.warnings as unknown as Prisma.InputJsonValue,
        updatedAt: now,
      },
    });

    if (planUpdate.count === 0) {
      throw new TaskPlanError(
        "Plan state changed concurrently. Refresh and try again.",
        409,
        "VERSION_CONFLICT"
      );
    }

    // Mark non-skipped tasks as approved (never completed — Stage 4 does not execute)
    for (const task of approvedTasks) {
      await tx.agentTask.updateMany({
        where: { planId: existing.id, taskKey: task.id },
        data: {
          status: toDbTaskStatus(task.status),
          executionOrder: task.executionOrder,
        },
      });
    }

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: existing.id,
        version: nextVersion,
        actorType: "USER",
        actorUserId: input.userId,
        action: "plan_approved",
        summary: `Plan explicitly approved by user (${approvedTasks.filter((t) => t.status !== "skipped").length} active task(s) ready for Stage 5).`,
        changes: {
          approvedAt: now.toISOString(),
          activeTaskCount: approvedTasks.filter((t) => t.status !== "skipped").length,
          skippedTaskCount: approvedTasks.filter((t) => t.status === "skipped").length,
        } as Prisma.InputJsonValue,
      },
    });

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
      },
    });
  });

  return toPlanDetailDTO(updated);
}

export async function rejectProjectTaskPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  expectedVersion?: number;
  reason?: string;
}): Promise<AgentTaskPlanDetailDTO> {
  const existing = await loadOwnedPlanWithDetails(
    input.userId,
    input.projectId,
    input.planId
  );

  if (existing.status === "APPROVED") {
    throw new TaskPlanError(
      "Cannot reject an already approved plan. Create a revised plan instead.",
      409,
      "PLAN_IMMUTABLE"
    );
  }
  if (existing.status !== "AWAITING_REVIEW" && existing.status !== "DRAFT") {
    throw new TaskPlanError(
      `Cannot reject a plan with status "${fromDbPlanStatus(existing.status)}".`,
      409,
      "INVALID_STATE_TRANSITION"
    );
  }
  if (
    input.expectedVersion !== undefined &&
    existing.version !== input.expectedVersion
  ) {
    throw new TaskPlanError(
      "Plan version mismatch. Refresh before rejecting.",
      409,
      "VERSION_CONFLICT"
    );
  }

  const now = new Date();
  const nextVersion = existing.version + 1;
  const reason = input.reason?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.agentTaskPlan.update({
      where: { id: existing.id },
      data: {
        status: "REJECTED",
        version: nextVersion,
        rejectedAt: now,
        rejectionReason: reason,
        updatedAt: now,
      },
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: existing.id,
        version: nextVersion,
        actorType: "USER",
        actorUserId: input.userId,
        action: "plan_rejected",
        summary: reason ? `Plan rejected: ${reason}` : "Plan rejected by user.",
        changes: reason ? ({ reason } as Prisma.InputJsonValue) : undefined,
      },
    });

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
      },
    });
  });

  return toPlanDetailDTO(updated);
}

export async function cancelProjectTaskPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  expectedVersion?: number;
  reason?: string;
}): Promise<AgentTaskPlanDetailDTO> {
  const existing = await loadOwnedPlanWithDetails(
    input.userId,
    input.projectId,
    input.planId
  );

  if (existing.status === "CANCELLED" || existing.status === "SUPERSEDED") {
    throw new TaskPlanError(
      `Plan is already "${fromDbPlanStatus(existing.status)}".`,
      409,
      "INVALID_STATE_TRANSITION"
    );
  }
  if (
    input.expectedVersion !== undefined &&
    existing.version !== input.expectedVersion
  ) {
    throw new TaskPlanError(
      "Plan version mismatch. Refresh before cancelling.",
      409,
      "VERSION_CONFLICT"
    );
  }

  const now = new Date();
  const nextVersion = existing.version + 1;
  const reason = input.reason?.trim() || null;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.agentTaskPlan.update({
      where: { id: existing.id },
      data: {
        status: "CANCELLED",
        version: nextVersion,
        cancelledAt: now,
        updatedAt: now,
      },
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: existing.id,
        version: nextVersion,
        actorType: "USER",
        actorUserId: input.userId,
        action: "plan_cancelled",
        summary: reason ? `Plan cancelled: ${reason}` : "Plan cancelled by user.",
        changes: reason ? ({ reason } as Prisma.InputJsonValue) : undefined,
      },
    });

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: existing.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
      },
    });
  });

  return toPlanDetailDTO(updated);
}

async function clonePlanAsNewDraft(input: {
  userId: string;
  projectId: string;
  planId: string;
  mode: "duplicate" | "revise";
  title?: string;
  summary?: string;
}): Promise<AgentTaskPlanDetailDTO> {
  const existing = await loadOwnedPlanWithDetails(
    input.userId,
    input.projectId,
    input.planId
  );

  const suffix = input.mode === "revise" ? "(Revised)" : "(Copy)";
  const nextTitle = input.title?.trim() || `${existing.title} ${suffix}`.slice(0, 160);

  const cloned = await prisma.$transaction(async (tx) => {
    const newPlan = await tx.agentTaskPlan.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId: existing.conversationId,
        sourceMessageId: existing.sourceMessageId,
        parentPlanId: existing.id,
        title: nextTitle,
        objective: existing.objective,
        expectedOutcome: existing.expectedOutcome,
        status: "AWAITING_REVIEW",
        version: 1,
        overallComplexity: existing.overallComplexity,
        sourceImplementationPlan:
          (existing.sourceImplementationPlan ?? undefined) as Prisma.InputJsonValue | undefined,
        risks: (existing.risks ?? undefined) as Prisma.InputJsonValue | undefined,
        missingInformation:
          (existing.missingInformation ?? undefined) as Prisma.InputJsonValue | undefined,
        validationWarnings:
          (existing.validationWarnings ?? undefined) as Prisma.InputJsonValue | undefined,
        sourceContext:
          (existing.sourceContext ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });

    await tx.agentTask.createMany({
      data: existing.tasks.map((t) => ({
        planId: newPlan.id,
        taskKey: t.taskKey,
        title: t.title,
        description: t.description,
        category: t.category,
        priority: t.priority,
        complexity: t.complexity,
        // Reset approved tasks back to pending/skipped so new plan requires fresh approval
        status: t.status === "SKIPPED" ? "SKIPPED" : "PENDING",
        dependencies: (t.dependencies ?? []) as Prisma.InputJsonValue,
        fileReferences: (t.fileReferences ?? []) as Prisma.InputJsonValue,
        expectedOutcome: t.expectedOutcome,
        acceptanceCriteria: (t.acceptanceCriteria ?? []) as Prisma.InputJsonValue,
        verification: t.verification,
        riskLevel: t.riskLevel,
        executionOrder: t.executionOrder,
        metadata: (t.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: newPlan.id,
        version: 1,
        actorType: "USER",
        actorUserId: input.userId,
        action: input.mode === "revise" ? "plan_revised" : "plan_duplicated",
        summary:
          input.summary?.trim() ||
          (input.mode === "revise"
            ? `Created revised plan from "${existing.title}" (v${existing.version}); requires fresh approval.`
            : `Duplicated from "${existing.title}" (v${existing.version}).`),
        changes: {
          parentPlanId: existing.id,
          parentVersion: existing.version,
          mode: input.mode,
        } as Prisma.InputJsonValue,
      },
    });

    // Record revision on original plan without mutating approved status
    await tx.agentTaskPlanRevision.create({
      data: {
        planId: existing.id,
        version: existing.version,
        actorType: "USER",
        actorUserId: input.userId,
        action: input.mode === "revise" ? "revision_branched" : "plan_duplicated",
        summary:
          input.mode === "revise"
            ? `Branched revised draft "${nextTitle}".`
            : `Duplicated to "${nextTitle}".`,
        changes: {
          childPlanId: newPlan.id,
        } as Prisma.InputJsonValue,
      },
    });

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: newPlan.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
      },
    });
  });

  return toPlanDetailDTO(cloned);
}

export async function duplicateProjectTaskPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  title?: string;
}): Promise<AgentTaskPlanDetailDTO> {
  return clonePlanAsNewDraft({ ...input, mode: "duplicate" });
}

export async function reviseProjectTaskPlan(input: {
  userId: string;
  projectId: string;
  planId: string;
  title?: string;
  summary?: string;
}): Promise<AgentTaskPlanDetailDTO> {
  return clonePlanAsNewDraft({ ...input, mode: "revise" });
}
