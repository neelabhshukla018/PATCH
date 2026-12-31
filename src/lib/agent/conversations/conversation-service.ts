import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type {
  AgentMessageRole as DbAgentMessageRole,
  Prisma,
} from "@/generated/prisma/client";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import type {
  AgentContextSummary,
  AgentConversationDetail,
  AgentConversationSummary,
  AgentMessageDTO,
  AgentMessageMetadata,
  AgentMessageRole,
} from "@/lib/agent/types";
import { AgentError } from "@/lib/agent/types";
import { toAgentDecisionDTO } from "@/lib/agent/decisions/decision-service";

const uuidSchema = z.string().uuid();

function assertValidConversationId(conversationId: string): void {
  if (!uuidSchema.safeParse(conversationId).success) {
    throw new AgentError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
  }
}

function fromDbRole(role: DbAgentMessageRole): AgentMessageRole {
  switch (role) {
    case "SYSTEM":
      return "system";
    case "USER":
      return "user";
    case "ASSISTANT":
      return "assistant";
  }
}

function toDbRole(role: AgentMessageRole): DbAgentMessageRole {
  switch (role) {
    case "system":
      return "SYSTEM";
    case "user":
      return "USER";
    case "assistant":
      return "ASSISTANT";
  }
}

function deriveConversationTitle(firstMessage: string): string {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New conversation";
  return cleaned.length > 60 ? `${cleaned.slice(0, 57)}...` : cleaned;
}

export async function listProjectConversations(
  userId: string,
  projectId: string
): Promise<AgentConversationSummary[]> {
  await validateProjectOwnership(userId, projectId);

  const rows = await prisma.agentConversation.findMany({
    where: { userId, projectId },
    orderBy: { updatedAt: "desc" },
    include: {
      _count: { select: { messages: true } },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { content: true },
      },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messageCount: row._count.messages,
    lastMessagePreview: row.messages[0]?.content.slice(0, 100) ?? null,
  }));
}

export async function createProjectConversation(
  userId: string,
  projectId: string,
  title?: string
): Promise<AgentConversationSummary> {
  await validateProjectOwnership(userId, projectId);

  const cleanTitle = title?.trim()
    ? title.trim().slice(0, 100)
    : "New conversation";

  const row = await prisma.agentConversation.create({
    data: {
      userId,
      projectId,
      title: cleanTitle,
    },
  });

  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messageCount: 0,
    lastMessagePreview: null,
  };
}

export async function getProjectConversation(
  userId: string,
  projectId: string,
  conversationId: string
): Promise<AgentConversationDetail> {
  await validateProjectOwnership(userId, projectId);
  assertValidConversationId(conversationId);

  const row = await prisma.agentConversation.findFirst({
    where: {
      id: conversationId,
      userId,
      projectId,
    },
    include: {
      messages: {
        orderBy: { createdAt: "asc" },
        include: {
          decisions: {
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (!row) {
    throw new AgentError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
  }

  return {
    id: row.id,
    userId: row.userId,
    projectId: row.projectId,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    messageCount: row.messages.length,
    lastMessagePreview:
      row.messages.length > 0
        ? row.messages[row.messages.length - 1].content.slice(0, 100)
        : null,
    messages: row.messages.map((m) => {
      const meta =
        m.metadata && typeof m.metadata === "object"
          ? ({ ...(m.metadata as unknown as AgentMessageMetadata) } as AgentMessageMetadata)
          : null;
      const latestDecision =
        m.decisions && m.decisions.length > 0
          ? toAgentDecisionDTO(m.decisions[m.decisions.length - 1])
          : null;
      const mergedMeta: AgentMessageMetadata | null = latestDecision
        ? { ...(meta ?? {}), decision: latestDecision, decisionId: latestDecision.id }
        : meta;

      return {
        id: m.id,
        conversationId: m.conversationId,
        role: fromDbRole(m.role),
        content: m.content,
        metadata: mergedMeta,
        contextSummary:
          m.contextSummary && typeof m.contextSummary === "object"
            ? (m.contextSummary as unknown as AgentContextSummary)
            : null,
        createdAt: m.createdAt.toISOString(),
      };
    }),
  };
}

export async function renameProjectConversation(
  userId: string,
  projectId: string,
  conversationId: string,
  title: string
): Promise<AgentConversationSummary> {
  await validateProjectOwnership(userId, projectId);
  assertValidConversationId(conversationId);

  const cleanTitle = title.trim().slice(0, 100);
  if (!cleanTitle) {
    throw new AgentError("Conversation title cannot be empty.", 400, "INVALID_TITLE");
  }

  const existing = await prisma.agentConversation.findFirst({
    where: { id: conversationId, userId, projectId },
    select: { id: true },
  });
  if (!existing) {
    throw new AgentError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
  }

  const updated = await prisma.agentConversation.update({
    where: { id: existing.id },
    data: { title: cleanTitle },
  });

  return {
    id: updated.id,
    userId: updated.userId,
    projectId: updated.projectId,
    title: updated.title,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function deleteProjectConversation(
  userId: string,
  projectId: string,
  conversationId: string
): Promise<void> {
  await validateProjectOwnership(userId, projectId);
  assertValidConversationId(conversationId);

  const deleted = await prisma.agentConversation.deleteMany({
    where: {
      id: conversationId,
      userId,
      projectId,
    },
  });

  if (deleted.count === 0) {
    throw new AgentError("Conversation not found.", 404, "CONVERSATION_NOT_FOUND");
  }
}

export async function appendAgentMessage(input: {
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  metadata?: AgentMessageMetadata | null;
  contextSummary?: AgentContextSummary | null;
  autoTitleFromFirstUserMessage?: boolean;
}): Promise<AgentMessageDTO> {
  const row = await prisma.agentMessage.create({
    data: {
      conversationId: input.conversationId,
      role: toDbRole(input.role),
      content: input.content,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      contextSummary: (input.contextSummary ?? undefined) as
        | Prisma.InputJsonValue
        | undefined,
    },
  });

  const conversationUpdate: Prisma.AgentConversationUpdateInput = {
    updatedAt: new Date(),
  };
  if (input.autoTitleFromFirstUserMessage && input.role === "user") {
    conversationUpdate.title = deriveConversationTitle(input.content);
  }

  await prisma.agentConversation.update({
    where: { id: input.conversationId },
    data: conversationUpdate,
  });

  return {
    id: row.id,
    conversationId: row.conversationId,
    role: fromDbRole(row.role),
    content: row.content,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as unknown as AgentMessageMetadata)
        : null,
    contextSummary:
      row.contextSummary && typeof row.contextSummary === "object"
        ? (row.contextSummary as unknown as AgentContextSummary)
        : null,
    createdAt: row.createdAt.toISOString(),
  };
}
