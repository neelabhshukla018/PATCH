import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  AgentDecision as DbAgentDecision,
  AgentDecisionStatus as DbDecisionStatus,
  AgentDecisionType as DbDecisionType,
  Prisma,
} from "@/generated/prisma/client";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import {
  approveAgentExecutionOrAction,
  rejectAgentExecutionOrAction,
} from "@/lib/agent/engine/execution-manager";
import { startAgentExecutionLoop } from "@/lib/agent/engine/execution-engine";
import { AgentError } from "@/lib/agent/types";
import {
  validateDecisionResponse,
  type AgentDecisionAction,
  type AgentDecisionDTO,
  type AgentDecisionStatus,
  type AgentDecisionType,
  type DecisionOption,
} from "@/lib/agent/decisions/decision-types";

function fromDbType(t: DbDecisionType): AgentDecisionType {
  return t.toLowerCase() as AgentDecisionType;
}

function toDbType(t: AgentDecisionType): DbDecisionType {
  return t.toUpperCase() as DbDecisionType;
}

function fromDbStatus(s: DbDecisionStatus): AgentDecisionStatus {
  return s.toLowerCase() as AgentDecisionStatus;
}

function toDbStatus(s: AgentDecisionStatus): DbDecisionStatus {
  return s.toUpperCase() as DbDecisionStatus;
}

function parseOptions(value: unknown): DecisionOption[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is DecisionOption =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as DecisionOption).id === "string" &&
      typeof (item as DecisionOption).label === "string" &&
      typeof (item as DecisionOption).description === "string"
  );
}

function parseStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function toAgentDecisionDTO(row: DbAgentDecision): AgentDecisionDTO {
  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    conversationId: row.conversationId,
    messageId: row.messageId,
    executionId: row.executionId,
    executionApprovalId: row.executionApprovalId,
    planId: row.planId,
    decisionType: fromDbType(row.decisionType),
    title: row.title,
    prompt: row.prompt,
    options: parseOptions(row.options),
    affectedFiles: parseStringArray(row.affectedFiles),
    command: row.command,
    risks: parseStringArray(row.risks),
    recommendedOptionId: row.recommendedOptionId,
    selectedOptionId: row.selectedOptionId,
    status: fromDbStatus(row.status),
    userResponse: row.userResponse,
    createdAt: row.createdAt.toISOString(),
    submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listConversationDecisions(
  userId: string,
  projectId: string,
  conversationId: string
): Promise<AgentDecisionDTO[]> {
  await validateProjectOwnership(userId, projectId);
  const rows = await prisma.agentDecision.findMany({
    where: { userId, projectId, conversationId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toAgentDecisionDTO);
}

export async function createAgentDecision(input: {
  userId: string;
  projectId: string;
  conversationId: string;
  messageId?: string | null;
  executionId?: string | null;
  executionApprovalId?: string | null;
  planId?: string | null;
  decisionType: AgentDecisionType;
  title: string;
  prompt: string;
  options?: DecisionOption[];
  recommendedOptionId?: string | null;
  affectedFiles?: string[];
  command?: string | null;
  risks?: string[];
}): Promise<AgentDecisionDTO> {
  await validateProjectOwnership(input.userId, input.projectId);

  const conv = await prisma.agentConversation.findFirst({
    where: {
      id: input.conversationId,
      userId: input.userId,
      projectId: input.projectId,
    },
    select: { id: true },
  });
  if (!conv) {
    throw new AgentError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
  }

  const options =
    input.decisionType === "choice"
      ? (input.options ?? []).slice(0, 4)
      : [];

  if (input.decisionType === "choice" && options.length < 2) {
    throw new AgentError(
      "Choice decisions must provide at least 2 options (up to 4).",
      400,
      "INVALID_DECISION_OPTIONS"
    );
  }

  const row = await prisma.agentDecision.create({
    data: {
      userId: input.userId,
      projectId: input.projectId,
      conversationId: input.conversationId,
      messageId: input.messageId ?? null,
      executionId: input.executionId ?? null,
      executionApprovalId: input.executionApprovalId ?? null,
      planId: input.planId ?? null,
      decisionType: toDbType(input.decisionType),
      title: input.title,
      prompt: input.prompt,
      options: options as unknown as Prisma.InputJsonValue,
      affectedFiles: (input.affectedFiles ?? []) as Prisma.InputJsonValue,
      command: input.command ?? null,
      risks: (input.risks ?? []) as Prisma.InputJsonValue,
      recommendedOptionId: input.recommendedOptionId ?? null,
      status: "PENDING",
    },
  });

  return toAgentDecisionDTO(row);
}

/**
 * Atomically resolves a pending interactive chat decision (Submit, Accept, Reject, or Skip).
 * - Guarantees no duplicate submissions via conditional DB update inside a transaction.
 * - For approval decisions linked to a Stage 8 execution approval, invokes the
 *   existing authorized approval workflow (never bypasses backend validation).
 */
export async function respondToAgentDecision(input: {
  userId: string;
  projectId: string;
  decisionId: string;
  action: AgentDecisionAction;
  selectedOptionId?: string;
  note?: string;
  submissionKey?: string;
}): Promise<{
  decision: AgentDecisionDTO;
  executionUpdated?: boolean;
  executionStatus?: string | null;
}> {
  await validateProjectOwnership(input.userId, input.projectId);

  const existing = await prisma.agentDecision.findFirst({
    where: {
      id: input.decisionId,
      userId: input.userId,
      projectId: input.projectId,
    },
  });
  if (!existing) {
    throw new AgentError("Decision not found.", 404, "DECISION_NOT_FOUND");
  }

  // Enforce conversation ownership as well as project ownership
  const conversation = await prisma.agentConversation.findFirst({
    where: {
      id: existing.conversationId,
      userId: input.userId,
      projectId: input.projectId,
    },
    select: { id: true },
  });
  if (!conversation) {
    throw new AgentError("Decision not found.", 404, "DECISION_NOT_FOUND");
  }

  const currentDTO = toAgentDecisionDTO(existing);
  const validation = validateDecisionResponse({
    decisionType: currentDTO.decisionType,
    currentStatus: currentDTO.status,
    options: currentDTO.options,
    action: input.action,
    selectedOptionId: input.selectedOptionId,
  });

  if (!validation.ok) {
    if (validation.code === "DECISION_ALREADY_RESOLVED") {
      throw new AgentError(validation.message, validation.status, validation.code, {
        details: { decision: currentDTO },
      });
    }
    throw new AgentError(validation.message, validation.status, validation.code);
  }

  const now = new Date();
  const userResponseText =
    input.note?.trim() ||
    (validation.selectedOptionId
      ? currentDTO.options.find((o) => o.id === validation.selectedOptionId)?.label ?? null
      : null);

  // Atomic conditional update so simultaneous requests cannot both succeed
  let updatedCount = 0;
  try {
    updatedCount = await prisma.$transaction(async (tx) => {
      const res = await tx.agentDecision.updateMany({
        where: {
          id: existing.id,
          userId: input.userId,
          projectId: input.projectId,
          conversationId: existing.conversationId,
          status: "PENDING",
        },
        data: {
          status: toDbStatus(validation.nextStatus),
          selectedOptionId: validation.selectedOptionId,
          userResponse: userResponseText,
          submissionKey: input.submissionKey ?? `${existing.id}:resolved`,
          submittedAt: now,
        },
      });
      return res.count;
    });
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "P2002") {
      const authoritative = await prisma.agentDecision.findFirst({
        where: {
          id: existing.id,
          userId: input.userId,
          projectId: input.projectId,
        },
      });
      throw new AgentError(
        "This decision has already been submitted.",
        409,
        "DECISION_ALREADY_RESOLVED",
        authoritative
          ? { details: { decision: toAgentDecisionDTO(authoritative) } }
          : undefined
      );
    }
    throw err;
  }

  if (updatedCount === 0) {
    const authoritative = await prisma.agentDecision.findFirst({
      where: {
        id: existing.id,
        userId: input.userId,
        projectId: input.projectId,
      },
    });
    throw new AgentError(
      "This decision has already been submitted.",
      409,
      "DECISION_ALREADY_RESOLVED",
      authoritative
        ? { details: { decision: toAgentDecisionDTO(authoritative) } }
        : undefined
    );
  }

  let executionUpdated = false;
  let executionStatus: string | null = null;

  // Bridge explicit Accept / Reject directly to the existing Stage 8 approval workflow
  if (
    currentDTO.decisionType === "approval" &&
    currentDTO.executionId &&
    currentDTO.executionApprovalId &&
    (validation.nextStatus === "accepted" || validation.nextStatus === "rejected")
  ) {
    try {
      if (validation.nextStatus === "accepted") {
        const { execution, approvedToolCallId } = await approveAgentExecutionOrAction({
          userId: input.userId,
          projectId: input.projectId,
          executionId: currentDTO.executionId,
          approvalId: currentDTO.executionApprovalId,
          note: userResponseText ?? "Accepted from Chat",
        });
        executionUpdated = true;
        executionStatus = execution.status;
        if (execution.pendingApprovalCount === 0) {
          await startAgentExecutionLoop({
            userId: input.userId,
            projectId: input.projectId,
            executionId: execution.id,
            approvedToolCallId,
          });
        }
      } else {
        const execution = await rejectAgentExecutionOrAction({
          userId: input.userId,
          projectId: input.projectId,
          executionId: currentDTO.executionId,
          approvalId: currentDTO.executionApprovalId,
          reason: userResponseText ?? "Rejected from Chat",
        });
        executionUpdated = true;
        executionStatus = execution.status;
      }
    } catch (err) {
      // Revert decision back to PENDING if the authorized approval workflow rejected it
      await prisma.agentDecision.update({
        where: { id: existing.id },
        data: {
          status: "PENDING",
          selectedOptionId: null,
          userResponse: null,
          submissionKey: null,
          submittedAt: null,
        },
      });
      throw new AgentError(
        err instanceof Error
          ? err.message
          : "Unable to process this approval in the execution engine.",
        500,
        "APPROVAL_EXECUTION_FAILED"
      );
    }
  }

  const updated = await prisma.agentDecision.findUniqueOrThrow({
    where: { id: existing.id },
  });

  return {
    decision: toAgentDecisionDTO(updated),
    executionUpdated,
    executionStatus,
  };
}
