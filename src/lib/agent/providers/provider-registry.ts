import "server-only";
import { getAgentConfig, type AgentConfig } from "@/lib/agent/agent-config";
import { GeminiProvider } from "@/lib/agent/providers/gemini-provider";
import type {
  AgentModelProvider,
  AgentProviderId,
} from "@/lib/agent/types";
import { AgentError } from "@/lib/agent/types";

export class AgentProviderRegistry {
  private readonly factories = new Map<
    AgentProviderId,
    (config: AgentConfig) => AgentModelProvider
  >();

  register(
    id: AgentProviderId,
    factory: (config: AgentConfig) => AgentModelProvider
  ): void {
    this.factories.set(id, factory);
  }

  create(config: AgentConfig = getAgentConfig()): AgentModelProvider {
    const factory = this.factories.get(config.provider);
    if (!factory) {
      throw new AgentError(
        `AI provider "${config.provider}" is not registered yet. Set PATCH_AI_PROVIDER=gemini.`,
        503,
        "PROVIDER_NOT_IMPLEMENTED"
      );
    }
    return factory(config);
  }

  listRegistered(): AgentProviderId[] {
    return Array.from(this.factories.keys());
  }
}

export const defaultAgentProviderRegistry = new AgentProviderRegistry();

defaultAgentProviderRegistry.register(
  "gemini",
  (config) =>
    new GeminiProvider({
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
      defaultTimeoutMs: config.requestTimeoutMs,
      defaultMaxOutputTokens: config.maxOutputTokens,
    })
);

export function getActiveAgentProvider(
  config?: AgentConfig
): AgentModelProvider {
  return defaultAgentProviderRegistry.create(config);
}
