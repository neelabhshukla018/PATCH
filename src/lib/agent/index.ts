export * from "@/lib/agent/types";
export {
  DEFAULT_GEMINI_MODEL,
  getAgentConfig,
  getAgentConfigurationStatus,
  type AgentConfig,
} from "@/lib/agent/agent-config";
export {
  AgentProviderRegistry,
  defaultAgentProviderRegistry,
  getActiveAgentProvider,
} from "@/lib/agent/providers/provider-registry";
export {
  GeminiProvider,
  type GeminiProviderOptions,
} from "@/lib/agent/providers/gemini-provider";
export {
  createAgentFileReader,
  estimateTokens,
} from "@/lib/agent/context/source-context-adapters";
export {
  extractExplicitPathHints,
  extractSearchKeywords,
  searchProjectFiles,
} from "@/lib/agent/retrieval/code-search";
export {
  buildBudgetedProjectContext,
} from "@/lib/agent/context/context-budget";
export { classifyUserIntent } from "@/lib/agent/reasoning/intent-classifier";
export { runAgentReasoning } from "@/lib/agent/reasoning/reasoning-engine";
export {
  extractAndValidateImplementationPlan,
  implementationPlanSchema,
} from "@/lib/agent/planning/implementation-plan";
export { buildAgentSystemInstruction } from "@/lib/agent/prompts/system-prompts";
export {
  appendAgentMessage,
  createProjectConversation,
  deleteProjectConversation,
  getProjectConversation,
  listProjectConversations,
  renameProjectConversation,
} from "@/lib/agent/conversations/conversation-service";
export {
  runAgentChatStream,
  type RunAgentChatInput,
} from "@/lib/agent/agent-service";
export * from "@/lib/agent/planning";
