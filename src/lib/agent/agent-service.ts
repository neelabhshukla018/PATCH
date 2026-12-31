import "server-only";
import { getAgentConfig, getAgentConfigurationStatus } from "@/lib/agent/agent-config";
import { isAllowedAgentModel } from "@/lib/agent/models";
import { getActiveAgentProvider } from "@/lib/agent/providers/provider-registry";
import {
  toUnifiedProjectSession,
  validateProjectOwnership,
} from "@/lib/projects/project-service";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { createAgentFileReader } from "@/lib/agent/context/source-context-adapters";
import { searchProjectFiles } from "@/lib/agent/retrieval/code-search";
import { buildBudgetedProjectContext } from "@/lib/agent/context/context-budget";
import { buildMultiLayerContextBundle } from "@/lib/agent/intelligence/context-engine";
import {
  formatImpactSummaryForPrompt,
  runImpactAnalysis,
} from "@/lib/agent/intelligence/impact-analyzer";
import { classifyUserIntent } from "@/lib/agent/reasoning/intent-classifier";
import { runAgentReasoning } from "@/lib/agent/reasoning/reasoning-engine";
import { buildAgentSystemInstruction } from "@/lib/agent/prompts/system-prompts";
import { extractAndValidateImplementationPlan } from "@/lib/agent/planning/implementation-plan";
import { createTaskPlanFromImplementation } from "@/lib/agent/planning/task-planner-service";
import { extractAndValidateAgentDecision } from "@/lib/agent/decisions/decision-types";
import { createAgentDecision } from "@/lib/agent/decisions/decision-service";
import { prisma } from "@/lib/prisma";
import {
  appendAgentMessage,
  createProjectConversation,
  getProjectConversation,
} from "@/lib/agent/conversations/conversation-service";
import type {
  AgentModelProvider,
  AgentProviderMessage,
  AgentStreamEvent,
  ClientLocalFileContext,
} from "@/lib/agent/types";
import { AgentError } from "@/lib/agent/types";
import type { FileTreeNode } from "@/lib/project-types";

import {
  checkScanPathSafety,
  isBinaryContent,
  isBinaryExtension,
} from "@/lib/codebase/scanner-security";

export interface RunAgentChatInput {
  userId: string;
  projectId: string;
  conversationId?: string;
  model?: string;
  message: string;
  localFiles?: ClientLocalFileContext[];
  attachedFiles?: ClientLocalFileContext[];
  localHandleActive?: boolean;
  signal?: AbortSignal;
  /** Optional provider override for testing */
  provider?: AgentModelProvider;
}

function collectKnownProjectPaths(
  fileTree: FileTreeNode[],
  intelligenceFiles: Array<{ path: string }> | undefined
): Set<string> {
  const known = new Set<string>();
  for (const node of fileTree) {
    if (node.type === "file") known.add(node.path);
  }
  if (intelligenceFiles) {
    for (const f of intelligenceFiles) {
      known.add(f.path);
    }
  }
  return known;
}

/**
 * Shared PATCH Agent Brain orchestrator used by ALL three project types:
 * Local, Created, and GitHub.
 *
 * Emits structured streaming events without simulating model output.
 */
export async function* runAgentChatStream(
  input: RunAgentChatInput
): AsyncGenerator<AgentStreamEvent, void, unknown> {
  const trimmedMessage = input.message.trim();
  if (!trimmedMessage) {
    throw new AgentError("Message cannot be empty.", 400, "EMPTY_MESSAGE");
  }

  // 1. Validate project ownership & load Stage 1 session
  const project = await validateProjectOwnership(input.userId, input.projectId);
  const session = toUnifiedProjectSession(project);

  // 2. Ensure AI provider is configured honestly (no fake fallback output)
  const baseConfig = getAgentConfig();
  const requestedModel = input.model?.trim();
  const config =
    requestedModel &&
    baseConfig.provider === "gemini" &&
    isAllowedAgentModel(requestedModel, baseConfig.geminiModel)
      ? { ...baseConfig, geminiModel: requestedModel }
      : baseConfig;
  const provider = input.provider ?? getActiveAgentProvider(config);
  const modelInfo = provider.getModelInfo();
  if (!modelInfo.configured) {
    const status = getAgentConfigurationStatus();
    throw new AgentError(
      status.setupMessage ||
        "AI provider is not configured. Add your API key in the server environment (.env).",
      503,
      "PROVIDER_NOT_CONFIGURED"
    );
  }

  // 3. Load or create persistent conversation (strictly owner-scoped)
  let conversationId = input.conversationId;
  let existingMessages: AgentProviderMessage[] = [];
  let isFirstMessage = false;

  if (conversationId) {
    const conversation = await getProjectConversation(
      input.userId,
      input.projectId,
      conversationId
    );
    existingMessages = conversation.messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));
    isFirstMessage = conversation.messages.length === 0;
  } else {
    const created = await createProjectConversation(
      input.userId,
      input.projectId
    );
    conversationId = created.id;
    isFirstMessage = true;
  }

  // 4. Understand natural language intent
  const intent = classifyUserIntent(trimmedMessage);

  // 5. Load Stage 2 ProjectIntelligence (if scanned)
  const latestScan = await getLatestProjectIntelligence(
    input.userId,
    input.projectId
  );
  const intelligence = latestScan?.intelligence ?? null;

  // 6. Create source-specific read-only context adapter
  const fileReader = createAgentFileReader(project, {
    maxFileContentBytes: config.maxFileContentBytes,
    localFiles: input.localFiles,
    localHandleActive: input.localHandleActive,
  });

  // 7. Search & rank relevant project files using Stage 2 intelligence
  const searchResults = searchProjectFiles({
    query: trimmedMessage,
    intelligence,
    fallbackFileTree: session.structure.fileTree,
    maxResults: config.maxRetrievedFiles,
    sourceAvailable: fileReader.available,
    explicitPaths: intent.relevantFileHints,
  });

  // 8. Build budgeted, prompt-injection-safe project context
  const historyWithCurrent: AgentProviderMessage[] = [
    ...existingMessages,
    { role: "user", content: trimmedMessage },
  ];

  const builtContext = await buildBudgetedProjectContext({
    session,
    intelligence,
    searchResults,
    fileReader,
    history: historyWithCurrent,
    maxContextTokens: config.maxContextTokens,
    maxRetrievedFiles: config.maxRetrievedFiles,
    maxHistoryMessages: config.maxHistoryMessages,
  });

  // 9. Run structured internal reasoning workflow
  const reasoning = runAgentReasoning({
    intent,
    session,
    intelligence,
    retrievedSnippets: builtContext.retrievedSnippets,
    contextSummary: builtContext.summary,
  });

  // 9b. Stage 9.2 Multi-layer context (freshness, conversation decisions, active plan/execution)
  const [recentFileOps, recentDecisions, activePlan, activeExec] = await Promise.all([
    prisma.fileOperationRecord.findMany({
      where: { userId: input.userId, projectId: input.projectId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { path: true, createdAt: true, status: true },
    }),
    prisma.agentDecision.findMany({
      where: { userId: input.userId, projectId: input.projectId, conversationId },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        title: true,
        status: true,
        selectedOptionId: true,
        options: true,
        userResponse: true,
      },
    }),
    prisma.agentTaskPlan.findFirst({
      where: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId,
      },
      orderBy: { updatedAt: "desc" },
      include: { tasks: { select: { title: true, status: true } } },
    }),
    prisma.agentExecution.findFirst({
      where: {
        userId: input.userId,
        projectId: input.projectId,
        conversationId,
      },
      orderBy: { updatedAt: "desc" },
      include: {
        tasks: {
          select: { id: true, title: true, recoveryAttempts: true, errorMessage: true },
        },
      },
    }),
  ]);

  const multiLayerContext = buildMultiLayerContextBundle({
    query: trimmedMessage,
    intelligence,
    recentFileOperations: recentFileOps,
    conversationDecisions: recentDecisions.map((d) => {
      const opts = Array.isArray(d.options)
        ? (d.options as Array<{ id?: string; label?: string }>)
        : [];
      const selected = d.selectedOptionId
        ? opts.find((o) => o.id === d.selectedOptionId)?.label ?? d.selectedOptionId
        : null;
      return {
        id: d.id,
        title: d.title,
        status: d.status.toLowerCase(),
        selectedOptionLabel: selected,
        userResponse: d.userResponse,
      };
    }),
    activeTask: activePlan
      ? {
          planId: activePlan.id,
          title: activePlan.title,
          status: activePlan.status.toLowerCase(),
          completedTasks: activePlan.tasks
            .filter((t) => t.status === "COMPLETED")
            .map((t) => t.title),
          failedTasks: activePlan.tasks
            .filter((t) => t.status === "FAILED")
            .map((t) => t.title),
          pendingTasks: activePlan.tasks
            .filter((t) => t.status !== "COMPLETED" && t.status !== "FAILED" && t.status !== "SKIPPED")
            .map((t) => t.title),
          modifiedFiles: Array.from(new Set(recentFileOps.map((o) => o.path))).slice(0, 12),
          lastVerificationSummary: null,
        }
      : null,
    activeExecution: activeExec
      ? {
          executionId: activeExec.id,
          status: activeExec.status.toLowerCase(),
          currentTaskTitle:
            activeExec.tasks.find((t) => t.id === activeExec.currentTaskId)?.title ?? null,
          recentErrors: activeExec.tasks
            .map((t) => t.errorMessage)
            .filter((e): e is string => Boolean(e))
            .slice(0, 3),
          recoveryAttempts: activeExec.tasks.reduce(
            (sum, t) => sum + t.recoveryAttempts,
            0
          ),
        }
      : null,
  });

  // 9c. Stage 9.3 Impact analysis when planning or modifying code
  const impactSection =
    intelligence && (reasoning.shouldProducePlan || intent.requiresCodeChange)
      ? formatImpactSummaryForPrompt(
          runImpactAnalysis({
            intelligence,
            targetFiles: searchResults.slice(0, 6).map((r) => r.path),
          })
        )
      : "";

  // 10. Persist user message (metadata + compact context summary, never full source dumps)
  const userMessage = await appendAgentMessage({
    conversationId,
    role: "user",
    content: trimmedMessage,
    metadata: {
      intent,
    },
    contextSummary: builtContext.summary,
    autoTitleFromFirstUserMessage: isFirstMessage,
  });

  // 11. Notify client of conversation ID, intent, and context summary immediately
  yield {
    type: "meta",
    conversationId,
    userMessageId: userMessage.id,
    intent,
    contextSummary: builtContext.summary,
    provider: modelInfo.provider,
    model: modelInfo.model,
  };

  // 12. Build system instruction & stream genuine model output
  const systemInstruction = buildAgentSystemInstruction(session, reasoning);

  // Append any user drag-and-dropped / attached files safely inside untrusted delimiters
  const safeAttachedBlocks: string[] = [];
  for (const raw of (input.attachedFiles ?? []).slice(0, 8)) {
    const safety = checkScanPathSafety(raw.path, "file");
    if (!safety.normalizedPath || safety.excluded) continue;
    if (isBinaryExtension(safety.normalizedPath) || isBinaryContent(raw.content)) {
      continue;
    }
    const maxChars = 24 * 1024;
    const clipped =
      raw.content.length > maxChars
        ? `${raw.content.slice(0, maxChars)}\n\n[...truncated at 24 KB limit...]`
        : raw.content;
    safeAttachedBlocks.push(
      `--- USER-ATTACHED FILE: ${safety.normalizedPath} ---\n${clipped}\n--- END USER-ATTACHED FILE: ${safety.normalizedPath} ---`
    );
  }
  const extraContextSections = [
    multiLayerContext.formattedSection,
    impactSection,
  ].filter(Boolean);
  const baseProjectContext =
    extraContextSections.length > 0
      ? `${builtContext.formattedContext}\n\n${extraContextSections.join("\n\n")}`
      : builtContext.formattedContext;
  const projectContextWithAttachments =
    safeAttachedBlocks.length > 0
      ? `${baseProjectContext}\n\n=== UNTRUSTED USER-ATTACHED FILES START ===\n${safeAttachedBlocks.join("\n\n")}\n=== UNTRUSTED USER-ATTACHED FILES END ===`
      : baseProjectContext;

  let rawResponseText = "";
  let finishReason: string | undefined;
  let usage: AgentProviderResponseUsage | undefined;

  for await (const chunk of provider.stream({
    systemInstruction,
    messages: builtContext.boundedHistory,
    projectContext: projectContextWithAttachments,
    maxOutputTokens: config.maxOutputTokens,
    signal: input.signal,
    timeoutMs: config.requestTimeoutMs,
  })) {
    if (chunk.textDelta) {
      rawResponseText += chunk.textDelta;
      yield { type: "delta", text: chunk.textDelta };
    }
    if (chunk.finishReason) finishReason = chunk.finishReason;
    if (chunk.usage) usage = chunk.usage;
  }

  // 13. Validate and ground structured implementation plan & interactive decision if present
  const knownPaths = collectKnownProjectPaths(
    session.structure.fileTree,
    intelligence?.files
  );
  const { cleanText: textAfterPlan, plan, parseWarning } =
    extractAndValidateImplementationPlan(rawResponseText, knownPaths);
  const {
    cleanText,
    proposal: decisionProposal,
    parseWarning: decisionWarning,
  } = extractAndValidateAgentDecision(textAfterPlan);

  if (plan) {
    yield { type: "plan", plan };
  }

  // 14. Automatically decompose validated plan into a Stage 4 task plan (awaiting_review)
  let createdTaskPlan: {
    id: string;
    status: "draft" | "awaiting_review" | "approved" | "rejected" | "cancelled" | "superseded";
    title: string;
    taskCount: number;
  } | null = null;
  const warnings: string[] = [
    ...(parseWarning ? [parseWarning] : []),
    ...(decisionWarning ? [decisionWarning] : []),
  ];

  if (plan) {
    try {
      const taskPlan = await createTaskPlanFromImplementation({
        userId: input.userId,
        projectId: input.projectId,
        conversationId,
        implementationPlan: plan,
        localHandleActive: input.localHandleActive,
        actorType: "system",
      });
      createdTaskPlan = {
        id: taskPlan.id,
        status: taskPlan.status,
        title: taskPlan.title,
        taskCount: taskPlan.taskCount,
      };
      yield {
        type: "task_plan",
        taskPlanId: taskPlan.id,
        status: taskPlan.status,
        title: taskPlan.title,
        taskCount: taskPlan.taskCount,
      };
    } catch (planErr) {
      console.error(
        "[agent-service] Failed to persist Stage 4 task plan:",
        planErr instanceof Error ? planErr.message : "unknown error"
      );
      warnings.push(
        "Implementation plan was generated, but the persistent task plan could not be saved."
      );
    }
  }

  // 15. Persist assistant message
  let assistantMessage = await appendAgentMessage({
    conversationId,
    role: "assistant",
    content: cleanText,
    metadata: {
      intent,
      plan,
      taskPlanId: createdTaskPlan?.id ?? null,
      provider: modelInfo.provider,
      model: modelInfo.model,
      usage,
      finishReason,
      evidenceFiles: builtContext.summary.retrievedFiles
        .filter((f) => f.status === "retrieved" || f.status === "truncated")
        .map((f) => f.path),
      ...(warnings.length > 0 ? { warnings } : {}),
    },
    contextSummary: builtContext.summary,
  });

  // 16. Persist interactive decision card linked to this assistant message if proposed
  if (decisionProposal) {
    try {
      const createdDecision = await createAgentDecision({
        userId: input.userId,
        projectId: input.projectId,
        conversationId,
        messageId: assistantMessage.id,
        planId: createdTaskPlan?.id ?? null,
        decisionType: decisionProposal.decisionType,
        title: decisionProposal.title,
        prompt: decisionProposal.prompt,
        options: decisionProposal.options,
        recommendedOptionId: decisionProposal.recommendedOptionId,
        affectedFiles: decisionProposal.affectedFiles,
        command: decisionProposal.command,
        risks: decisionProposal.risks,
      });
      assistantMessage = {
        ...assistantMessage,
        metadata: {
          ...(assistantMessage.metadata ?? {}),
          decision: createdDecision,
          decisionId: createdDecision.id,
        },
      };
      await prisma.agentMessage.update({
        where: { id: assistantMessage.id },
        data: {
          metadata: assistantMessage.metadata as object,
        },
      });
      yield { type: "decision", decision: createdDecision };
    } catch (decErr) {
      console.error(
        "[agent-service] Failed to persist interactive decision:",
        decErr instanceof Error ? decErr.message : "unknown error"
      );
    }
  }

  yield {
    type: "done",
    assistantMessage,
    usage,
  };
}

type AgentProviderResponseUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
};
