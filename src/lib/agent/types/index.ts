import type { ProjectSource } from "@/lib/projects/types";
import type {
  ArchitectureLayerId,
  ScanCompleteness,
} from "@/lib/codebase/types";
import type { AgentDecisionDTO } from "@/lib/agent/decisions/decision-types";

export type AgentMessageRole = "system" | "user" | "assistant";

export type AgentProviderId = "gemini" | "openai-compatible" | "anthropic";

export type IntentCategory =
  | "question"
  | "bug_investigation"
  | "feature_request"
  | "refactoring"
  | "code_explanation"
  | "architecture_question"
  | "testing_request"
  | "planning_request";

export type RiskLevel = "low" | "medium" | "high";

export type PlanFileStatus =
  | "verified_existing"
  | "potentially_affected"
  | "newly_proposed";

export interface AgentProviderErrorInfo {
  code: string;
  status: number;
  message: string;
  retryable?: boolean;
}

export class AgentError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code = "AGENT_ERROR",
    options?: { retryable?: boolean; details?: Record<string, unknown> }
  ) {
    super(message);
    this.name = "AgentError";
    this.status = status;
    this.code = code;
    this.retryable = Boolean(options?.retryable);
    this.details = options?.details;
  }
}

export interface AgentProviderModelInfo {
  provider: AgentProviderId;
  model: string;
  configured: boolean;
  supportsStreaming: boolean;
  maxContextTokens: number;
}

export interface AgentProviderMessage {
  role: AgentMessageRole;
  content: string;
}

export interface AgentProviderRequest {
  systemInstruction: string;
  messages: AgentProviderMessage[];
  projectContext?: string;
  maxOutputTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface AgentTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface AgentProviderResponse {
  text: string;
  model: string;
  provider: AgentProviderId;
  finishReason?: string;
  usage?: AgentTokenUsage;
}

export interface AgentProviderStreamChunk {
  textDelta: string;
  done?: boolean;
  finishReason?: string;
  usage?: AgentTokenUsage;
}

export interface AgentModelProvider {
  readonly id: AgentProviderId;
  getModelInfo(): AgentProviderModelInfo;
  generate(request: AgentProviderRequest): Promise<AgentProviderResponse>;
  stream(
    request: AgentProviderRequest
  ): AsyncGenerator<AgentProviderStreamChunk, void, unknown>;
}

/**
 * Source-specific read-only context availability for a project.
 */
export type FileRetrievalStatus =
  | "retrieved"
  | "truncated"
  | "not_found"
  | "blocked_sensitive"
  | "binary_skipped"
  | "unavailable_needs_reconnect"
  | "unavailable_disconnected"
  | "unavailable_rate_limited"
  | "error";

export interface RetrievedFileSnippet {
  path: string;
  reason: string;
  content: string;
  size: number;
  lineCount: number;
  truncated: boolean;
  retrievalStatus: FileRetrievalStatus;
  source: ProjectSource;
  estimatedTokens: number;
  error?: string;
}

export interface CodeSearchResult {
  path: string;
  relevanceScore: number;
  reason: string;
  category: string;
  language: string | null;
  excerpt?: string;
  sourceAvailable: boolean;
  retrievalStatus: FileRetrievalStatus;
  importers?: string[];
  dependencies?: string[];
}

export interface ClassifiedIntent {
  category: IntentCategory;
  requiresCodeChange: boolean;
  userObjective: string;
  relevantFileHints: string[];
  relevantLayers: ArchitectureLayerId[];
  expectedOutcome: string;
  constraints: string[];
  missingInformation: string[];
  confidence: number;
  keywords: string[];
}

export interface PlanFileReference {
  path: string;
  status: PlanFileStatus;
  reason: string;
}

export interface ImplementationPlanStep {
  id: string;
  title: string;
  description: string;
  relevantFiles: PlanFileReference[];
  dependencies: string[];
  expectedResult: string;
  riskLevel: RiskLevel;
  verification: string;
}

export interface ImplementationPlan {
  schemaVersion: "1.0";
  objective: string;
  projectUnderstanding: string[];
  filesInvolved: PlanFileReference[];
  steps: ImplementationPlanStep[];
  risks: string[];
  missingInformation: string[];
  expectedOutcome: string;
  generatedAt: string;
  readOnlyNotice: string;
}

export interface ContextBudgetReport {
  maxContextTokens: number;
  usedTokens: number;
  remainingTokens: number;
  filesIncluded: number;
  filesTruncated: number;
  filesSkippedForBudget: number;
  historyMessagesIncluded: number;
  historySummarized: boolean;
  truncatedIndicators: string[];
}

export interface AgentContextSummary {
  projectId: string;
  source: ProjectSource;
  scanId: string | null;
  scanCompleteness: ScanCompleteness | "none";
  sourceStatus: "available" | "partial" | "needs_reconnect" | "disconnected";
  retrievedFiles: Array<{
    path: string;
    reason: string;
    status: FileRetrievalStatus;
    truncated: boolean;
    estimatedTokens: number;
  }>;
  missingFiles: string[];
  limitations: string[];
  budget: ContextBudgetReport;
}

export interface AgentReasoningResult {
  intent: ClassifiedIntent;
  evidenceSummary: string[];
  relevantArchitectureLayers: ArchitectureLayerId[];
  identifiedRisks: string[];
  limitations: string[];
  missingInformation: string[];
  shouldProducePlan: boolean;
  contextSummary: AgentContextSummary;
}

export interface ClientLocalFileContext {
  path: string;
  content: string;
  truncated?: boolean;
  size?: number;
}

export interface AgentProjectFileReader {
  readonly source: ProjectSource;
  readonly available: boolean;
  readonly unavailabilityReason?: string;
  readonly unavailabilityStatus?:
    | "needs_reconnect"
    | "disconnected"
    | "error";
  readFile(path: string): Promise<RetrievedFileSnippet>;
}

export interface AgentConversationSummary {
  id: string;
  userId: string;
  projectId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  lastMessagePreview?: string | null;
}

export interface AgentMessageDTO {
  id: string;
  conversationId: string;
  role: AgentMessageRole;
  content: string;
  metadata: AgentMessageMetadata | null;
  contextSummary: AgentContextSummary | null;
  createdAt: string;
}

export interface AgentMessageMetadata {
  intent?: ClassifiedIntent;
  plan?: ImplementationPlan | null;
  taskPlanId?: string | null;
  decision?: AgentDecisionDTO | null;
  decisionId?: string | null;
  provider?: AgentProviderId;
  model?: string;
  usage?: AgentTokenUsage;
  finishReason?: string;
  evidenceFiles?: string[];
  warnings?: string[];
}

export interface AgentConversationDetail extends AgentConversationSummary {
  messages: AgentMessageDTO[];
}

/**
 * Structured Server-Sent Event payloads emitted by POST /api/projects/[projectId]/agent/chat
 */
export type AgentStreamEvent =
  | {
      type: "meta";
      conversationId: string;
      userMessageId: string;
      intent: ClassifiedIntent;
      contextSummary: AgentContextSummary;
      provider: AgentProviderId;
      model: string;
    }
  | {
      type: "delta";
      text: string;
    }
  | {
      type: "plan";
      plan: ImplementationPlan;
    }
  | {
      type: "decision";
      decision: AgentDecisionDTO;
    }
  | {
      type: "task_plan";
      taskPlanId: string;
      status:
        | "draft"
        | "awaiting_review"
        | "approved"
        | "rejected"
        | "cancelled"
        | "superseded";
      title: string;
      taskCount: number;
    }
  | {
      type: "done";
      assistantMessage: AgentMessageDTO;
      usage?: AgentTokenUsage;
    }
  | {
      type: "error";
      code: string;
      message: string;
      status: number;
    };
