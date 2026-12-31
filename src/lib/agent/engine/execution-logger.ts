import { scrubSecretsFromOutput } from "@/lib/agent/execution/command-policy";
import { MAX_PERSISTED_OUTPUT_CHARS } from "@/lib/agent/engine/execution-types";

export function truncateAndScrubOutput(
  text: string,
  maxChars = MAX_PERSISTED_OUTPUT_CHARS
): { value: string; truncated: boolean } {
  const scrubbed = scrubSecretsFromOutput(text ?? "");
  if (scrubbed.length <= maxChars) {
    return { value: scrubbed, truncated: false };
  }
  return {
    value: `${scrubbed.slice(0, maxChars)}\n\n[...output truncated at ${maxChars} characters...]`,
    truncated: true,
  };
}

export function logExecutionInfo(
  executionId: string,
  message: string,
  meta?: Record<string, unknown>
): void {
  const safeMsg = scrubSecretsFromOutput(message);
  if (meta) {
    console.info(`[agent-engine:${executionId.slice(0, 8)}] ${safeMsg}`, meta);
  } else {
    console.info(`[agent-engine:${executionId.slice(0, 8)}] ${safeMsg}`);
  }
}

export function logExecutionError(
  executionId: string,
  message: string,
  error?: unknown
): void {
  const safeMsg = scrubSecretsFromOutput(message);
  const errText =
    error instanceof Error
      ? scrubSecretsFromOutput(error.message)
      : error
        ? scrubSecretsFromOutput(String(error))
        : "";
  console.error(
    `[agent-engine:${executionId.slice(0, 8)}] ${safeMsg}${errText ? `: ${errText}` : ""}`
  );
}
