import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import {
  toUnifiedProjectSession,
  validateProjectOwnership,
} from "@/lib/projects/project-service";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { generateAdvancedEngineeringPlan } from "@/lib/agent/planning/engineering-planner";
import {
  STAGE10_2_READ_ONLY_NOTICE,
  type AdvancedEngineeringPlan,
  type EngineeringRiskLevel,
} from "@/lib/agent/planning/engineering-plan-types";
import {
  toDbCategory,
  toDbComplexity,
  toDbPriority,
  toDbRisk,
  toDbTaskStatus,
  toPlanDetailDTO,
} from "@/lib/agent/planning/task-planner-service";
import type {
  AgentTaskPlanDetailDTO,
  TaskSourceContext,
} from "@/lib/agent/planning/task-types";
import { TaskPlanError } from "@/lib/agent/planning/task-types";
import type { RiskLevel } from "@/lib/agent/types";
import { fromDbProjectSource } from "@/lib/projects/types";

function mapRiskForStage4(risk: EngineeringRiskLevel): RiskLevel {
  return risk === "critical" ? "high" : risk;
}

export interface CreateAdvancedEngineeringPlanInput {
  userId: string;
  projectId: string;
  request: string;
  title?: string;
  conversationId?: string;
  targetFiles?: string[];
  persist?: boolean;
  localHandleActive?: boolean;
}

/**
 * Generates (and optionally persists) a Stage 10.2 Advanced Engineering Plan
 * using the existing AgentTaskPlan, AgentTask, AgentTaskPlanRevision, and
 * AgentDecision models without requiring any database schema migration.
 *
 * Strictly planning-only: never modifies source files, executes commands,
 * installs packages, or bypasses approval gates.
 */
export async function createAdvancedEngineeringPlanForProject(
  input: CreateAdvancedEngineeringPlanInput
): Promise<{
  engineeringPlan: AdvancedEngineeringPlan;
  plan: AgentTaskPlanDetailDTO | null;
}> {
  const project = await validateProjectOwnership(input.userId, input.projectId);
  const projectSource = fromDbProjectSource(project.source);
  const latest = await getLatestProjectIntelligence(input.userId, input.projectId);

  const recentFileOperations = await prisma.fileOperationRecord
    .findMany({
      where: {
        projectId: input.projectId,
        userId: input.userId,
        status: { in: ["APPLIED", "ROLLED_BACK"] },
      },
      select: {
        path: true,
        createdAt: true,
        status: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
    .catch(() => []);

  // Load prior conversation decisions if conversationId is supplied
  const priorDecisions = input.conversationId
    ? await prisma.agentDecision
        .findMany({
          where: {
            userId: input.userId,
            projectId: input.projectId,
            conversationId: input.conversationId,
          },
          orderBy: { createdAt: "asc" },
          take: 20,
        })
        .catch(() => [])
    : [];

  const engineeringPlan = generateAdvancedEngineeringPlan({
    projectId: input.projectId,
    projectSource,
    request: input.request,
    title: input.title,
    intelligence: latest?.intelligence ?? null,
    scanStatus: latest?.status ?? "not_scanned",
    recentFileOperations,
    targetFiles: input.targetFiles,
    conversationDecisions: priorDecisions.map((d) => ({
      id: d.id,
      title: d.title,
      status: d.status.toLowerCase(),
      selectedOptionLabel: d.selectedOptionId,
      userResponse: d.userResponse,
    })),
  });

  if (input.persist === false) {
    return { engineeringPlan, plan: null };
  }

  const session = toUnifiedProjectSession(project);
  const canRead =
    projectSource !== "local" ||
    Boolean(input.localHandleActive ?? session.capabilities.readFiles);

  const sourceContext: TaskSourceContext = {
    source: projectSource,
    sourceStatus:
      projectSource === "local" && !canRead
        ? "needs_reconnect"
        : "available",
    readOnlyNotice: STAGE10_2_READ_ONLY_NOTICE,
    capabilityNotes:
      projectSource === "github"
        ? ["GitHub repository access is strictly read-only."]
        : projectSource === "created"
          ? ["Created project uses database-backed virtual storage (ProjectFile)."]
          : ["Local project uses browser directory permissions."],
    requiresReconnect:
      projectSource === "local" && !canRead
        ? true
        : undefined,
    engineeringPlan,
  };

  const created = await prisma.$transaction(async (tx) => {
    let resolvedConversationId: string | null = input.conversationId ?? null;
    if (resolvedConversationId) {
      const conv = await tx.agentConversation.findFirst({
        where: {
          id: resolvedConversationId,
          userId: input.userId,
          projectId: input.projectId,
        },
        select: { id: true },
      });
      if (!conv) {
        throw new TaskPlanError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
      }
    } else if (engineeringPlan.userDecisions.length > 0) {
      const latestConv = await tx.agentConversation.findFirst({
        where: {
          userId: input.userId,
          projectId: input.projectId,
        },
        orderBy: [{ updatedAt: "desc" }],
        select: { id: true },
      });
      if (latestConv) {
        resolvedConversationId = latestConv.id;
      } else {
        const createdConv = await tx.agentConversation.create({
          data: {
            userId: input.userId,
            projectId: input.projectId,
            title: engineeringPlan.title.slice(0, 120) || "Engineering Plan",
          },
          select: { id: true },
        });
        resolvedConversationId = createdConv.id;
      }
    }

    const planRow = await tx.agentTaskPlan.create({
      data: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId: resolvedConversationId,
        title: engineeringPlan.title,
        objective: engineeringPlan.objective,
        expectedOutcome: engineeringPlan.expectedOutcome,
        status: "AWAITING_REVIEW",
        version: 1,
        overallComplexity: toDbComplexity(
          engineeringPlan.complexitySummary.overallComplexity === "extra_large"
            ? "large"
            : engineeringPlan.complexitySummary.overallComplexity
        ),
        risks: engineeringPlan.riskSummary.factors as unknown as Prisma.InputJsonValue,
        missingInformation: engineeringPlan.unresolvedQuestions as unknown as Prisma.InputJsonValue,
        validationWarnings: engineeringPlan.validation.warnings as unknown as Prisma.InputJsonValue,
        sourceContext: sourceContext as unknown as Prisma.InputJsonValue,
      },
    });

    await tx.agentTask.createMany({
      data: engineeringPlan.tasks.map((task) => ({
        planId: planRow.id,
        taskKey: task.taskId,
        title: task.title,
        description: task.description,
        category: toDbCategory(task.taskType),
        priority: toDbPriority(task.priority),
        complexity: toDbComplexity(task.complexity),
        status: toDbTaskStatus(task.status === "ready" ? "ready" : "blocked"),
        dependencies: task.requiredDependencies as unknown as Prisma.InputJsonValue,
        fileReferences: task.affectedFiles as unknown as Prisma.InputJsonValue,
        expectedOutcome: task.expectedOutputs.join(" "),
        acceptanceCriteria: task.acceptanceCriteria as unknown as Prisma.InputJsonValue,
        verification: task.verification,
        riskLevel: toDbRisk(mapRiskForStage4(task.riskClassification)),
        executionOrder: task.executionOrder,
        metadata: {
          stage: "10.2",
          objective: task.objective,
          riskClassification: task.riskClassification,
          riskReason: task.riskReason,
          estimatedComplexity: task.estimatedComplexity,
          requiresApproval: task.requiresApproval,
          approvalReason: task.approvalReason,
          requirementIds: task.requirementIds,
          blockedByDecisionIds: task.blockedByDecisionIds,
          verificationCommands: task.verificationCommands,
          expectedOutputs: task.expectedOutputs,
          relevantSourceEvidence: task.relevantSourceEvidence,
        } as unknown as Prisma.InputJsonValue,
      })),
    });

    await tx.agentTaskPlanRevision.create({
      data: {
        planId: planRow.id,
        version: 1,
        actorType: "SYSTEM",
        actorUserId: input.userId,
        action: "engineering_plan_created",
        summary: `Stage 10.2 engineering plan generated (${engineeringPlan.requirements.length} requirement(s), ${engineeringPlan.tasks.length} task(s), risk=${engineeringPlan.riskSummary.overallRisk}, status=${engineeringPlan.validationStatus}).`,
        changes: {
          engineeringPlanId: engineeringPlan.planId,
          impactAnalysisId: engineeringPlan.impactAnalysisReference.analysisId,
          validationStatus: engineeringPlan.validationStatus,
          requirementCount: engineeringPlan.requirements.length,
          taskCount: engineeringPlan.tasks.length,
          decisionCount: engineeringPlan.userDecisions.length,
        } as Prisma.InputJsonValue,
      },
    });

    // Persist pending architectural user decisions via existing AgentDecision table
    // and record the authoritative AgentDecision UUID on each plan decision entry.
    if (resolvedConversationId && engineeringPlan.userDecisions.length > 0) {
      const updatedUserDecisions = [];
      for (const dec of engineeringPlan.userDecisions) {
        const createdDecision = await tx.agentDecision.create({
          data: {
            userId: input.userId,
            projectId: input.projectId,
            conversationId: resolvedConversationId,
            planId: planRow.id,
            decisionType: "CHOICE",
            title: dec.question.slice(0, 180),
            prompt: `${dec.question}\n\n${dec.whyItMatters}`,
            options: dec.options.slice(0, 4).map((o) => ({
              id: o.id,
              label: o.label,
              description: o.description,
              tradeOffs: o.consequences,
              recommended: o.recommended,
            })) as unknown as Prisma.InputJsonValue,
            recommendedOptionId: dec.recommendedOptionId,
            risks: dec.essential
              ? (["Essential decision: dependent tasks remain blocked until resolved."] as unknown as Prisma.InputJsonValue)
              : ([] as unknown as Prisma.InputJsonValue),
            status: "PENDING",
          },
          select: { id: true },
        });
        updatedUserDecisions.push({
          ...dec,
          agentDecisionId: createdDecision.id,
        });
      }

      const updatedSourceContext: TaskSourceContext = {
        ...sourceContext,
        engineeringPlan: {
          ...engineeringPlan,
          planId: planRow.id,
          userDecisions: updatedUserDecisions,
        },
      };
      await tx.agentTaskPlan.update({
        where: { id: planRow.id },
        data: {
          sourceContext: updatedSourceContext as unknown as Prisma.InputJsonValue,
        },
      });
    }

    return tx.agentTaskPlan.findUniqueOrThrow({
      where: { id: planRow.id },
      include: {
        tasks: { orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }] },
        revisions: { orderBy: [{ version: "desc" }, { createdAt: "desc" }] },
        decisions: { orderBy: [{ createdAt: "asc" }] },
      },
    });
  });

  const persistedPlan = toPlanDetailDTO(created);
  return {
    engineeringPlan: persistedPlan.engineeringPlan ?? {
      ...engineeringPlan,
      planId: persistedPlan.id,
    },
    plan: persistedPlan,
  };
}
