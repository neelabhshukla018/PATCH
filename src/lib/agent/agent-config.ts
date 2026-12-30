import "server-only";
import type { AgentProviderId } from "@/lib/agent/types";
import { AgentError } from "@/lib/agent/types";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export interface AgentConfig {
  provider: AgentProviderId;
  geminiApiKey?: string;
  geminiModel: string;
  maxContextTokens: number;
  maxFileContentBytes: number;
  maxRetrievedFiles: number;
  maxHistoryMessages: number;
  requestTimeoutMs: number;
  maxOutputTokens: number;
}

function readEnv(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function parseProvider(raw: string | undefined): AgentProviderId {
  const normalized = (raw ?? "gemini").toLowerCase();
  if (normalized === "gemini") return "gemini";
  if (normalized === "openai-compatible" || normalized === "openai") {
    return "openai-compatible";
  }
  if (normalized === "anthropic") return "anthropic";
  throw new AgentError(
    `Unsupported PATCH_AI_PROVIDER "${raw}". Supported values: gemini.`,
    500,
    "UNSUPPORTED_AI_PROVIDER"
  );
}

/**
 * Loads server-side Agent Brain configuration from environment variables.
 * Never falls back to GOOGLE_CLIENT_SECRET or any OAuth credential.
 */
export function getAgentConfig(): AgentConfig {
  const provider = parseProvider(readEnv("PATCH_AI_PROVIDER"));
  const geminiApiKey = readEnv("GEMINI_API_KEY");
  const geminiModel = readEnv("GEMINI_MODEL") || DEFAULT_GEMINI_MODEL;

  return {
    provider,
    geminiApiKey,
    geminiModel,
    maxContextTokens: 24_000,
    maxFileContentBytes: 24 * 1024, // 24 KB max per retrieved file snippet
    maxRetrievedFiles: 12,
    maxHistoryMessages: 16,
    requestTimeoutMs: 60_000,
    maxOutputTokens: 4_096,
  };
}

/**
 * Returns non-secret provider readiness status for API/UI diagnostics.
 * Never includes API keys or raw secret values.
 */
export function getAgentConfigurationStatus(): {
  provider: AgentProviderId;
  model: string;
  configured: boolean;
  missingEnvVar: string | null;
  setupMessage: string | null;
} {
  let config: AgentConfig;
  try {
    config = getAgentConfig();
  } catch (error) {
    return {
      provider: "gemini",
      model: DEFAULT_GEMINI_MODEL,
      configured: false,
      missingEnvVar: "PATCH_AI_PROVIDER",
      setupMessage:
        error instanceof Error
          ? error.message
          : "Invalid AI provider configuration.",
    };
  }

  if (config.provider === "gemini") {
    const configured = Boolean(config.geminiApiKey);
    return {
      provider: "gemini",
      model: config.geminiModel,
      configured,
      missingEnvVar: configured ? null : "GEMINI_API_KEY",
      setupMessage: configured
        ? null
        : "Gemini API key is not configured. Set GEMINI_API_KEY (and optionally GEMINI_MODEL) in your server environment (.env) to enable the PATCH Agent. Do not reuse GOOGLE_CLIENT_SECRET.",
    };
  }

  return {
    provider: config.provider,
    model: config.geminiModel,
    configured: false,
    missingEnvVar: "PATCH_AI_PROVIDER",
    setupMessage: `Provider "${config.provider}" is not yet implemented. Set PATCH_AI_PROVIDER=gemini and configure GEMINI_API_KEY.`,
  };
}
