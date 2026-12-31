import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type {
  AgentPlanAuditActor,
  AgentTask,
  AgentTaskCategory,
  AgentTaskComplexity,
  AgentTaskPlan,
  AgentTaskPlanRevision,
  AgentTaskPlanStatus,
  AgentTaskPriority,
  AgentTaskRiskLevel,
  AgentTaskStatus,
  AgentDecision,
  Prisma,
} from "@/generated/prisma/client";
import {
  toUnifiedProjectSession,
  validateProjectOwnership,
} from "@/lib/projects/project-service";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import type { FileTreeNode } from "@/lib/project-types";
import type { ImplementationPlan, RiskLevel } from "@/lib/agent/types";
import { decomposeImplementationPlan } from "@/lib/agent/planning/task-decomposer";
import {
  applyDependencyStateToTasks,
  resolveTaskDependencies,
  validateManualOrder,
} from "@/lib/agent/planning/dependency-resolver";
import {
  computeOverallComplexity,
  computePriorityCounts,
} from "@/lib/agent/planning/task-prioritizer";
import { validateTaskPlan } from "@/lib/agent/planning/task-validator";
import {
  STAGE4_READ_ONLY_NOTICE,
  TaskPlanError,
  type AgentTaskDTO,
  type AgentTaskPlanDetailDTO,
  type AgentTaskPlanSummaryDTO,
  type PlannedTaskInput,
  type TaskCategory,
  type TaskComplexity,
  type TaskFileReference,
  type TaskPlanRevisionDTO,
  type TaskPlanStatus,
  type TaskPriority,
  type TaskSourceContext,
  type TaskStatus,
} from "@/lib/agent/planning/task-types";

const uuidSchema = z.string().uuid();

export function assertValidPlanId(planId: string): void {
  if (!uuidSchema.safeParse(planId).success) {
    throw new TaskPlanError("Task plan not found.", 404, "PLAN_NOT_FOUND");
  }
}

export function fromDbPlanStatus(status: AgentTaskPlanStatus): TaskPlanStatus {
  return status.toLowerCase() as TaskPlanStatus;
}

export function toDbPlanStatus(status: TaskPlanStatus): AgentTaskPlanStatus {
  return status.toUpperCase() as AgentTaskPlanStatus;
}

export function fromDbCategory(cat: AgentTaskCategory): TaskCategory {
  return cat.toLowerCase() as TaskCategory;
}

export function toDbCategory(cat: TaskCategory): AgentTaskCategory {
  return cat.toUpperCase() as AgentTaskCategory;
}

export function fromDbPriority(p: AgentTaskPriority): TaskPriority {
  return p.toLowerCase() as TaskPriority;
}

export function toDbPriority(p: TaskPriority): AgentTaskPriority {
  return p.toUpperCase() as AgentTaskPriority;
}

export function fromDbComplexity(c: AgentTaskComplexity): TaskComplexity {
  return c.toLowerCase() as TaskComplexity;
}

export function toDbComplexity(c: TaskComplexity): AgentTaskComplexity {
  return c.toUpperCase() as AgentTaskComplexity;
}

export function fromDbTaskStatus(s: AgentTaskStatus): TaskStatus {
  return s.toLowerCase() as TaskStatus;
}

export function toDbTaskStatus(s: TaskStatus): AgentTaskStatus {
  return s.toUpperCase() as AgentTaskStatus;
}

export function fromDbRisk(r: AgentTaskRiskLevel): RiskLevel {
  return r.toLowerCase() as RiskLevel;
}

export function toDbRisk(r: RiskLevel): AgentTaskRiskLevel {
  return r.toUpperCase() as AgentTaskRiskLevel;
}

function fromDbActor(a: AgentPlanAuditActor): "system" | "user" {
  return a === "SYSTEM" ? "system" : "user";
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function asFileRefs(value: unknown): TaskFileReference[] {
  if (!Array.isArray(value)) return [];
  return value as TaskFileReference[];
}

export function toTaskDTO(row: AgentTask): AgentTaskDTO {
  return {
    id: row.id,
    planId: row.planId,
    taskKey: row.taskKey,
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
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRevisionDTO(row: AgentTaskPlanRevision): TaskPlanRevisionDTO {
  return {
    id: row.id,
    planId: row.planId,
    version: row.version,
    actorType: fromDbActor(row.actorType),
    actorUserId: row.actorUserId,
    action: row.action,
    summary: row.summary,
    changes:
      row.changes && typeof row.changes === "object"
        ? (row.changes as Record<string, unknown>)
        : null,
    createdAt: row.createdAt.toISOString(),
  };
}

type PlanWithTasks = AgentTaskPlan & {
  tasks: AgentTask[];
  revisions?: AgentTaskPlanRevision[];
  decisions?: AgentDecision[];
};

function mergeAuthoritativeDecisions(
  sourceContext: TaskSourceContext | null,
  decisions: AgentDecision[] | undefined
): TaskSourceContext["engineeringPlan"] {
  const engineeringPlan = sourceContext?.engineeringPlan ?? null;
  if (!engineeringPlan || !decisions || decisions.length === 0) {
    return engineeringPlan;
  }

  const byId = new Map(decisions.map((d) => [d.id, d]));
  const usedIds = new Set<string>();

  const mergedUserDecisions = engineeringPlan.userDecisions.map((dec) => {
    let matched = dec.agentDecisionId ? byId.get(dec.agentDecisionId) : undefined;
    if (!matched) {
      const normalizedTitle = dec.question.slice(0, 180);
      matched = decisions.find(
        (d) => !usedIds.has(d.id) && d.title === normalizedTitle
      );
    }
    if (!matched) return dec;
    usedIds.add(matched.id);

    const status = matched.status.toLowerCase() as
      | "pending"
      | "submitted"
      | "accepted"
      | "rejected"
      | "skipped";

    return {
      ...dec,
      agentDecisionId: matched.id,
      status,
      selectedOptionId: matched.selectedOptionId ?? null,
      userResponse: matched.userResponse ?? null,
      submittedAt: matched.submittedAt ? matched.submittedAt.toISOString() : null,
    };
  });

  return {
    ...engineeringPlan,
    userDecisions: mergedUserDecisions,
  };
}

export function toPlanSummaryDTO(row: PlanWithTasks): AgentTaskPlanSummaryDTO {
  const tasks = row.tasks.map(toTaskDTO);
  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    conversationId: row.conversationId,
    sourceMessageId: row.sourceMessageId,
    parentPlanId: row.parentPlanId,
    title: row.title,
    objective: row.objective,
    expectedOutcome: row.expectedOutcome,
    status: fromDbPlanStatus(row.status),
    version: row.version,
    overallComplexity: fromDbComplexity(row.overallComplexity),
    taskCount: tasks.length,
    priorityCounts: computePriorityCounts(tasks),
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    rejectedAt: row.rejectedAt ? row.rejectedAt.toISOString() : null,
    rejectionReason: row.rejectionReason,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toPlanDetailDTO(row: PlanWithTasks): AgentTaskPlanDetailDTO {
  const tasks = [...row.tasks]
    .sort((a, b) => a.executionOrder - b.executionOrder || a.taskKey.localeCompare(b.taskKey))
    .map(toTaskDTO);
  const dependencyGraph = resolveTaskDependencies(
    tasks.map((t) => ({
      id: t.taskKey,
      dependencies: t.dependencies,
      status: t.status,
      executionOrder: t.executionOrder,
    }))
  );

  const parsedSourceContext =
    row.sourceContext && typeof row.sourceContext === "object"
      ? (row.sourceContext as unknown as TaskSourceContext)
      : null;
  const mergedEngineeringPlan = mergeAuthoritativeDecisions(
    parsedSourceContext,
    row.decisions
  );
  const resolvedSourceContext = parsedSourceContext
    ? {
        ...parsedSourceContext,
        engineeringPlan: mergedEngineeringPlan,
      }
    : null;

  return {
    ...toPlanSummaryDTO(row),
    sourceImplementationPlan:
      row.sourceImplementationPlan && typeof row.sourceImplementationPlan === "object"
        ? (row.sourceImplementationPlan as unknown as ImplementationPlan)
        : null,
    risks: asStringArray(row.risks),
    missingInformation: asStringArray(row.missingInformation),
    validationWarnings: asStringArray(row.validationWarnings),
    sourceContext: resolvedSourceContext,
    approvedByUserId: row.approvedByUserId,
    tasks,
    revisions: (row.revisions ?? [])
      .sort((a, b) => b.version - a.version || b.createdAt.getTime() - a.createdAt.getTime())
      .map(toRevisionDTO),
    dependencyGraph,
    engineeringPlan: mergedEngineeringPlan,
  };
}

function collectKnownPaths(
  fileTree: FileTreeNode[],
  intelligenceFiles: Array<{ path: string }> | undefined
): Set<string> {
  const known = new Set<string>();
  for (const node of fileTree) {
    if (node.type === "file") known.add(node.path);
  }
  if (intelligenceFiles) {
    for (const f of intelligenceFiles) known.add(f.path);
  }
  return known;
}

export function computeNextTaskKey(existingKeys: Iterable<string>): string {
  let max = 0;
  for (const key of existingKeys) {
    const match = key.match(/^TASK-(\d+)$/i);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `TASK-${max + 1}`;
}

export async function loadOwnedPlanWithDetails(
  userId: string,
  projectId: string,
  planId: string
): Promise<
  AgentTaskPlan & {
    tasks: AgentTask[];
    revisions: AgentTaskPlanRevision[];
    decisions: AgentDecision[];
  }
> {
  await validateProjectOwnership(userId, projectId);
  assertValidPlanId(planId);

  const plan = await prisma.agentTaskPlan.findFirst({
    where: {
      id: planId,
      userId,
      projectId,
    },
    include: {
      tasks: {
        orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }],
      },
      revisions: {
        orderBy: [{ version: "desc" }, { createdAt: "desc" }],
      },
      decisions: {
        orderBy: [{ createdAt: "asc" }],
      },
    },
  });

  if (!plan) {
    throw new TaskPlanError("Task plan not found.", 404, "PLAN_NOT_FOUND");
  }

  return plan;
}

export interface CreateTaskPlanFromImplementationInput {
  userId: string;
  projectId: string;
  conversationId?: string;
  sourceMessageId?: string;
  title?: string;
  implementationPlan: ImplementationPlan;
  localHandleActive?: boolean;
  actorType?: "system" | "user";
}

export async function createTaskPlanFromImplementation(
  input: CreateTaskPlanFromImplementationInput
): Promise<AgentTaskPlanDetailDTO> {
  const project = await validateProjectOwnership(input.userId, input.projectId);
  const session = toUnifiedProjectSession(project);

  // Enforce conversation ownership if linked to a conversation
  if (input.conversationId) {
    if (!uuidSchema.safeParse(input.conversationId).success) {
      throw new TaskPlanError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
    }
    const conv = await prisma.agentConversation.findFirst({
      where: {
        id: input.conversationId,
        userId: input.userId,
        projectId: input.projectId,
      },
      select: { id: true },
    });
    if (!conv) {
      throw new TaskPlanError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
    }
  }

  const latestScan = await getLatestProjectIntelligence(input.userId, input.projectId);
  const knownPaths = collectKnownPaths(
    session.structure.fileTree,
    latestScan?.intelligence?.files
  );

  const sourceAvailable =
    session.source === "local"
      ? Boolean(input.localHandleActive)
      : session.source === "github"
        ? session.status !== "disconnected"
        : true;

  const decomposed = decomposeImplementationPlan({
    implementationPlan: input.implementationPlan,
    title: input.title,
    source: session.source,
    knownProjectPaths: knownPaths,
    sourceAvailable,
    sourceStatus:
      session.source === "local"
        ? sourceAvailable
          ? "available"
          : "needs_reconnect"
        : sourceAvailable
          ? "available"
          : "disconnected",
    capabilityNotes: session.runtime.limitations,
  });

  const actorType: AgentPlanAuditActor =
    input.actorType === "user" ? "USER" : "SYSTEM";

  const created = await prisma.$transaction(async (tx) => {
    const plan = await tx.agentTaskPlan.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId: input.conversationId ?? null,
        sourceMessageId: input.sourceMessageId ?? null,
        title: decomposed.title,
        objective: decomposed.objective,
        expectedOutcome: decomposed.expectedOutcome,
        status: "AWAITING_REVIEW",
        version: 1,
        overallComplexity: toDbComplexity(decomposed.overallComplexity),
        sourceImplementationPlan:
          input.implementationPlan as unknown as Prisma.InputJsonValue,
        risks: input.implementationPlan.risks as unknown as Prisma.InputJsonValue,
        missingInformation:
          input.implementationPlan.missingInformation as unknown as Prisma.InputJsonValue,
        validationWarnings: decomposed.warnings as unknown as Prisma.InputJsonValue,
        sourceContext: decomposed.sourceContext as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.agentTask.createMany({
      data: decomposed.tasks.map((task) => ({
        planId: plan.id,
        taskKey: task.id,
        title: task.title,
        description: task.description,
        category: toDbCategory(task.category),
        priority: toDbPriority(task.priority),
        complexity: toDbComplexity(task.complexity),
        status: toDbTaskStatus(task.status),
        dependencies: task.dependencies as unknown as Prisma.InputJsonValue,
        fileReferences: task.fileReferences as unknown as Prisma.InputJsonValue,
        expectedOutcome: task.expectedOutcome,
        acceptanceCriteria:
          task.acceptanceCriteria as unknown as Prisma.InputJsonValue,
        verification: task.verification,
        riskLevel: toDbRisk(task.riskLevel),
        executionOrder: task.executionOrder,
        metadata: (task.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: plan.id,
        version: 1,
        actorType,
        actorUserId: actorType === "USER" ? input.userId : null,
        action: "plan_created",
        summary: `Generated ${decomposed.tasks.length} task${decomposed.tasks.length === 1 ? "" : "s"} from implementation plan; awaiting user review.`,
        changes: {
          taskCount: decomposed.tasks.length,
          overallComplexity: decomposed.overallComplexity,
          warningCount: decomposed.warnings.length,
        } as Prisma.InputJsonValue,
      },
    });

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: plan.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
      },
    });
  });

  return toPlanDetailDTO(created);
}

export async function listProjectTaskPlans(
  userId: string,
  projectId: string,
  options?: { conversationId?: string }
): Promise<AgentTaskPlanSummaryDTO[]> {
  await validateProjectOwnership(userId, projectId);

  const where: Prisma.AgentTaskPlanWhereInput = {
    userId,
    projectId,
  };
  if (options?.conversationId) {
    if (!uuidSchema.safeParse(options.conversationId).success) {
      return [];
    }
    where.conversationId = options.conversationId;
  }

  const rows = await prisma.agentTaskPlan.findMany({
    where,
    include: { tasks: true },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });

  return rows.map(toPlanSummaryDTO);
}

export async function getProjectTaskPlan(
  userId: string,
  projectId: string,
  planId: string
): Promise<AgentTaskPlanDetailDTO> {
  const plan = await loadOwnedPlanWithDetails(userId, projectId, planId);
  return toPlanDetailDTO(plan);
}

export interface PatchTaskPlanInput {
  userId: string;
  projectId: string;
  planId: string;
  expectedVersion: number;
  title?: string;
  objective?: string;
  expectedOutcome?: string;
  summary?: string;
  addTasks?: Array<{
    taskKey?: string;
    title: string;
    description: string;
    category: TaskCategory;
    priority: TaskPriority;
    complexity: TaskComplexity;
    dependencies: string[];
    fileReferences: TaskFileReference[];
    expectedOutcome: string;
    acceptanceCriteria: string[];
    verification: string;
    riskLevel: RiskLevel;
  }>;
  updateTasks?: Array<{
    taskKey: string;
    title?: string;
    description?: string;
    category?: TaskCategory;
    priority?: TaskPriority;
    complexity?: TaskComplexity;
    dependencies?: string[];
    fileReferences?: TaskFileReference[];
    expectedOutcome?: string;
    acceptanceCriteria?: string[];
    verification?: string;
    riskLevel?: RiskLevel;
    skipped?: boolean;
  }>;
  removeTaskKeys?: Array<{
    taskKey: string;
    cascadeDependencies?: boolean;
  }>;
  reorderTaskKeys?: string[];
}

export async function editProjectTaskPlan(
  input: PatchTaskPlanInput
): Promise<AgentTaskPlanDetailDTO> {
  const existing = await loadOwnedPlanWithDetails(
    input.userId,
    input.projectId,
    input.planId
  );

  // Enforce approved-plan immutability
  if (existing.status === "APPROVED") {
    throw new TaskPlanError(
      "Approved plans are immutable. Create a revised plan to make changes.",
      409,
      "PLAN_IMMUTABLE"
    );
  }
  if (
    existing.status === "REJECTED" ||
    existing.status === "CANCELLED" ||
    existing.status === "SUPERSEDED"
  ) {
    throw new TaskPlanError(
      `Cannot edit a plan with status "${fromDbPlanStatus(existing.status)}". Duplicate or revise it instead.`,
      409,
      "INVALID_STATE_TRANSITION"
    );
  }

  // Optimistic concurrency check
  if (existing.version !== input.expectedVersion) {
    throw new TaskPlanError(
      "This plan was modified elsewhere. Refresh to load the latest version before saving.",
      409,
      "VERSION_CONFLICT",
      { currentVersion: existing.version, expectedVersion: input.expectedVersion }
    );
  }

  const project = await validateProjectOwnership(input.userId, input.projectId);
  const session = toUnifiedProjectSession(project);
  const latestScan = await getLatestProjectIntelligence(input.userId, input.projectId);
  const knownPaths = collectKnownPaths(
    session.structure.fileTree,
    latestScan?.intelligence?.files
  );

  const taskMap = new Map<string, PlannedTaskInput>();
  for (const row of existing.tasks) {
    taskMap.set(row.taskKey, {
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
      metadata:
        row.metadata && typeof row.metadata === "object"
          ? (row.metadata as Record<string, unknown>)
          : null,
    });
  }

  const changeLog: string[] = [];
  const addedKeys: string[] = [];
  const updatedKeys: string[] = [];
  const removedKeys: string[] = [];

  // 1. Add tasks
  for (const add of input.addTasks ?? []) {
    const taskKey = add.taskKey ?? computeNextTaskKey(taskMap.keys());
    if (taskMap.has(taskKey)) {
      throw new TaskPlanError(
        `Task ID "${taskKey}" already exists in this plan.`,
        400,
        "DUPLICATE_TASK_KEY"
      );
    }
    taskMap.set(taskKey, {
      id: taskKey,
      title: add.title,
      description: add.description,
      category: add.category,
      priority: add.priority,
      complexity: add.complexity,
      status: "pending",
      dependencies: add.dependencies,
      fileReferences: add.fileReferences,
      expectedOutcome: add.expectedOutcome,
      acceptanceCriteria: add.acceptanceCriteria,
      verification: add.verification,
      riskLevel: add.riskLevel,
      executionOrder: taskMap.size + 1,
      metadata: { addedByUser: true },
    });
    addedKeys.push(taskKey);
  }
  if (addedKeys.length > 0) {
    changeLog.push(`Added task${addedKeys.length === 1 ? "" : "s"} ${addedKeys.join(", ")}`);
  }

  // 2. Update tasks
  for (const upd of input.updateTasks ?? []) {
    const current = taskMap.get(upd.taskKey);
    if (!current) {
      throw new TaskPlanError(
        `Task "${upd.taskKey}" not found in this plan.`,
        404,
        "TASK_NOT_FOUND"
      );
    }
    const nextStatus: TaskStatus =
      upd.skipped === true
        ? "skipped"
        : upd.skipped === false
          ? "pending"
          : current.status;

    taskMap.set(upd.taskKey, {
      ...current,
      title: upd.title ?? current.title,
      description: upd.description ?? current.description,
      category: upd.category ?? current.category,
      priority: upd.priority ?? current.priority,
      complexity: upd.complexity ?? current.complexity,
      dependencies: upd.dependencies ?? current.dependencies,
      fileReferences: upd.fileReferences ?? current.fileReferences,
      expectedOutcome: upd.expectedOutcome ?? current.expectedOutcome,
      acceptanceCriteria: upd.acceptanceCriteria ?? current.acceptanceCriteria,
      verification: upd.verification ?? current.verification,
      riskLevel: upd.riskLevel ?? current.riskLevel,
      status: nextStatus,
    });
    updatedKeys.push(upd.taskKey);
  }
  if (updatedKeys.length > 0) {
    changeLog.push(`Updated task${updatedKeys.length === 1 ? "" : "s"} ${updatedKeys.join(", ")}`);
  }

  // 3. Remove tasks (enforcing dependency safety unless cascadeDependencies is true)
  for (const rem of input.removeTaskKeys ?? []) {
    if (!taskMap.has(rem.taskKey)) {
      throw new TaskPlanError(
        `Task "${rem.taskKey}" not found in this plan.`,
        404,
        "TASK_NOT_FOUND"
      );
    }

    const dependents = [...taskMap.values()].filter(
      (t) => t.id !== rem.taskKey && t.dependencies.includes(rem.taskKey)
    );

    if (dependents.length > 0 && !rem.cascadeDependencies) {
      const names = dependents.map((d) => d.id).join(", ");
      throw new TaskPlanError(
        `Cannot remove "${rem.taskKey}" because task(s) ${names} depend on it. Update those dependencies first or enable cascade removal.`,
        409,
        "TASK_HAS_DEPENDENTS",
        { dependents: dependents.map((d) => d.id) }
      );
    }

    if (rem.cascadeDependencies) {
      for (const depTask of dependents) {
        taskMap.set(depTask.id, {
          ...depTask,
          dependencies: depTask.dependencies.filter((d) => d !== rem.taskKey),
        });
      }
    }

    taskMap.delete(rem.taskKey);
    removedKeys.push(rem.taskKey);
  }
  if (removedKeys.length > 0) {
    changeLog.push(`Removed task${removedKeys.length === 1 ? "" : "s"} ${removedKeys.join(", ")}`);
  }

  let workingTasks = [...taskMap.values()].sort(
    (a, b) => a.executionOrder - b.executionOrder || a.id.localeCompare(b.id)
  );

  // 4. Optional manual reorder validated against DAG constraints
  if (input.reorderTaskKeys && input.reorderTaskKeys.length > 0) {
    const orderCheck = validateManualOrder(workingTasks, input.reorderTaskKeys);
    if (!orderCheck.valid) {
      throw new TaskPlanError(
        orderCheck.errors[0] || "Invalid task ordering.",
        400,
        "INVALID_TASK_ORDER",
        { errors: orderCheck.errors }
      );
    }
    const pos = new Map<string, number>();
    input.reorderTaskKeys.forEach((key, idx) => pos.set(key, idx + 1));
    workingTasks = workingTasks
      .map((t) => ({ ...t, executionOrder: pos.get(t.id) ?? t.executionOrder }))
      .sort((a, b) => a.executionOrder - b.executionOrder);
    changeLog.push("Reordered tasks");
  }

  // 5. Full validation including DAG & file reference grounding
  const sourceContext = existing.sourceContext as unknown as TaskSourceContext | null;
  const validation = validateTaskPlan(workingTasks, {
    source: session.source,
    knownProjectPaths: knownPaths,
    sourceAvailable: sourceContext ? sourceContext.sourceStatus !== "disconnected" : true,
  });

  if (!validation.valid) {
    throw new TaskPlanError(
      validation.errors[0] || "Task plan validation failed.",
      400,
      "PLAN_VALIDATION_FAILED",
      { errors: validation.errors }
    );
  }

  const finalTasks = applyDependencyStateToTasks(
    validation.normalizedTasks,
    validation.dependencyGraph,
    { planApproved: false }
  );

  const nextVersion = existing.version + 1;
  const overallComplexity = computeOverallComplexity(finalTasks);

  if (input.title && input.title !== existing.title) {
    changeLog.push("Updated plan title");
  }
  if (input.objective && input.objective !== existing.objective) {
    changeLog.push("Updated plan objective");
  }

  const revisionSummary =
    input.summary?.trim() ||
    changeLog.join("; ") ||
    "Updated plan details";

  const updatedPlan = await prisma.$transaction(async (tx) => {
    const planUpdate = await tx.agentTaskPlan.updateMany({
      where: {
        id: existing.id,
        userId: input.userId,
        projectId: input.projectId,
        version: input.expectedVersion,
      },
      data: {
        title: input.title ?? existing.title,
        objective: input.objective ?? existing.objective,
        expectedOutcome: input.expectedOutcome ?? existing.expectedOutcome,
        status: "AWAITING_REVIEW",
        version: nextVersion,
        overallComplexity: toDbComplexity(overallComplexity),
        validationWarnings: validation.warnings as unknown as Prisma.InputJsonValue,
        updatedAt: new Date(),
      },
    });

    if (planUpdate.count === 0) {
      throw new TaskPlanError(
        "This plan was modified elsewhere. Refresh to load the latest version.",
        409,
        "VERSION_CONFLICT"
      );
    }

    // Replace tasks atomically inside the transaction
    await tx.agentTask.deleteMany({ where: { planId: existing.id } });
    await tx.agentTask.createMany({
      data: finalTasks.map((task) => ({
        planId: existing.id,
        taskKey: task.id,
        title: task.title,
        description: task.description,
        category: toDbCategory(task.category),
        priority: toDbPriority(task.priority),
        complexity: toDbComplexity(task.complexity),
        status: toDbTaskStatus(task.status),
        dependencies: task.dependencies as unknown as Prisma.InputJsonValue,
        fileReferences: task.fileReferences as unknown as Prisma.InputJsonValue,
        expectedOutcome: task.expectedOutcome,
        acceptanceCriteria:
          task.acceptanceCriteria as unknown as Prisma.InputJsonValue,
        verification: task.verification,
        riskLevel: toDbRisk(task.riskLevel),
        executionOrder: task.executionOrder,
        metadata: (task.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: existing.id,
        version: nextVersion,
        actorType: "USER",
        actorUserId: input.userId,
        action: "plan_updated",
        summary: revisionSummary,
        changes: {
          addedKeys,
          updatedKeys,
          removedKeys,
          reordered: Boolean(input.reorderTaskKeys?.length),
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

  return toPlanDetailDTO(updatedPlan);
}

export async function deleteProjectTaskPlan(
  userId: string,
  projectId: string,
  planId: string
): Promise<void> {
  const existing = await loadOwnedPlanWithDetails(userId, projectId, planId);
  if (existing.status === "APPROVED") {
    throw new TaskPlanError(
      "Approved plans cannot be deleted to preserve audit history. Cancel or revise it instead.",
      409,
      "PLAN_IMMUTABLE"
    );
  }

  await prisma.agentTaskPlan.deleteMany({
    where: {
      id: existing.id,
      userId,
      projectId,
    },
  });
}

export function buildStage4ReadOnlyNotice(): string {
  return STAGE4_READ_ONLY_NOTICE;
}
