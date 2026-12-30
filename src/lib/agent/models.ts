export interface AgentModelOption {
  id: string;
  label: string;
  shortLabel: string;
  providerLabel: string;
  description: string;
  tier: "fast" | "balanced" | "reasoning" | "custom";
  badge: string;
  locked?: boolean;
  lockReason?: string;
}

export const DEFAULT_AGENT_MODEL = "gemini-3.5-flash-lite";

export const PRESET_AGENT_MODELS: readonly AgentModelOption[] = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    shortLabel: "3.5 Flash-Lite",
    providerLabel: "Google",
    description: "Fast answers & quick codebase lookups",
    tier: "fast",
    badge: "Default",
  },
  {
    id: "gemini-3.6-flash",
    label: "Gemini 3.6 Flash",
    shortLabel: "3.6 Flash",
    providerLabel: "Google",
    description: "Balanced coding & agentic execution",
    tier: "balanced",
    badge: "Balanced",
    locked: true,
    lockReason: "Locked",
  },
  {
    id: "gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    shortLabel: "3.8 Flash",
    providerLabel: "Google",
    description: "Deeper reasoning & complex architecture plans",
    tier: "reasoning",
    badge: "Advanced",
    locked: true,
    lockReason: "Locked",
  },
] as const;

const PRESET_MODEL_IDS = new Set(PRESET_AGENT_MODELS.map((m) => m.id));

/**
 * Returns the selectable models for the prompt composer.
 * Ensures the server-configured GEMINI_MODEL is always listed even if custom.
 */
export function resolveAgentModelOptions(
  configuredModel?: string | null
): AgentModelOption[] {
  const trimmed = configuredModel?.trim();
  if (!trimmed || PRESET_MODEL_IDS.has(trimmed)) {
    return [...PRESET_AGENT_MODELS];
  }

  return [
    {
      id: trimmed,
      label: trimmed,
      shortLabel: trimmed.length > 22 ? `${trimmed.slice(0, 20)}…` : trimmed,
      providerLabel: "Configured",
      description: "Active model configured in server environment",
      tier: "custom",
      badge: "Default",
    },
    ...PRESET_AGENT_MODELS,
  ];
}

/**
 * Strict server-side check before using a client-selected model override.
 */
export function isAllowedAgentModel(
  requestedModel: string,
  configuredModel: string
): boolean {
  const clean = requestedModel.trim();
  if (!clean || clean.length > 80) return false;
  if (!/^[a-zA-Z0-9._-]+$/.test(clean)) return false;
  if (clean === configuredModel.trim()) return true;
  const preset = PRESET_AGENT_MODELS.find((m) => m.id === clean);
  return Boolean(preset && !preset.locked);
}
