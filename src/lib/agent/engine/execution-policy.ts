import {
  evaluateCommandPolicy,
  scrubSecretsFromOutput,
} from "@/lib/agent/execution/command-policy";
import { isDependencyInstallCommand } from "@/lib/agent/execution/execution-types";
import type {
  ApprovalKind,
  OperationRiskCategory,
} from "@/lib/agent/engine/execution-types";

export interface ToolPolicyEvaluation {
  allowed: boolean;
  riskCategory: OperationRiskCategory;
  requiresApproval: boolean;
  approvalKind?: ApprovalKind;
  reason?: string;
  risks: string[];
}

const READ_ONLY_TOOLS = new Set([
  "list_files",
  "read_directory",
  "read_file",
  "search_files",
  "inspect_architecture",
  "read_package_manifest",
  "generate_diff",
  "inspect_history",
]);

const REVERSIBLE_FILE_TOOLS = new Set([
  "create_file",
  "edit_file",
  "create_directory",
  "rename_file",
]);

const DESTRUCTIVE_FILE_TOOLS = new Set(["delete_file", "revert_change"]);

/**
 * Classifies an agent tool call into one of the 6 Stage 8 risk categories
 * and determines whether explicit human approval is required.
 */
export function evaluateToolExecutionPolicy(
  toolName: string,
  args: Record<string, unknown>,
  options?: {
    source?: "local" | "created" | "github";
    planApproved?: boolean;
  }
): ToolPolicyEvaluation {
  const source = options?.source ?? "created";

  if (READ_ONLY_TOOLS.has(toolName)) {
    return {
      allowed: true,
      riskCategory: "read_only",
      requiresApproval: false,
      risks: [],
    };
  }

  // GitHub projects remain strictly read-only
  if (source === "github" && toolName !== "run_command") {
    return {
      allowed: false,
      riskCategory: "dangerous_operation",
      requiresApproval: false,
      reason: "GitHub projects are read-only and cannot be modified by the agent.",
      risks: ["Source repository is read-only."],
    };
  }

  if (REVERSIBLE_FILE_TOOLS.has(toolName)) {
    return {
      allowed: true,
      riskCategory: "reversible_modification",
      // Reversible edits within an explicitly approved plan can run without per-file re-prompting,
      // while ad-hoc edits outside an approved plan still require approval.
      requiresApproval: !options?.planApproved,
      approvalKind: "file_modification",
      reason: options?.planApproved
        ? undefined
        : `Modifying project files with "${toolName}" requires approval.`,
      risks: ["Modifies project files (backed by version conflict check and history)."],
    };
  }

  if (DESTRUCTIVE_FILE_TOOLS.has(toolName)) {
    return {
      allowed: true,
      riskCategory: "destructive_operation",
      requiresApproval: true,
      approvalKind: "destructive_operation",
      reason: `Destructive operation "${toolName}" always requires explicit user approval.`,
      risks: ["Deletes or reverts existing project content."],
    };
  }

  if (toolName === "run_command" || toolName === "run_verification") {
    const command = typeof args.command === "string" ? args.command : "";
    const cmdArgs = Array.isArray(args.args)
      ? args.args.filter((a): a is string => typeof a === "string")
      : [];
    const decision = evaluateCommandPolicy({
      command,
      args: cmdArgs,
      workingDirectory:
        typeof args.workingDirectory === "string"
          ? args.workingDirectory
          : ".",
    });

    if (!decision.allowed) {
      return {
        allowed: false,
        riskCategory: "dangerous_operation",
        requiresApproval: false,
        reason: decision.reason ?? "Command blocked by PATCH security policy.",
        risks: ["Blocked by Secure Terminal command policy."],
      };
    }

    if (isDependencyInstallCommand(decision.normalizedCommand, decision.normalizedArgs)) {
      return {
        allowed: true,
        riskCategory: "dependency_install",
        requiresApproval: true,
        approvalKind: "dependency_install",
        reason: `Dependency installation "${decision.displayCommand}" always requires explicit user approval.`,
        risks: [
          "Installs external packages declared in the project manifest.",
          "Runs with --ignore-scripts inside the isolated execution cache.",
        ],
      };
    }

    if (decision.requiresApproval) {
      return {
        allowed: true,
        riskCategory: "terminal_command",
        requiresApproval: true,
        approvalKind: "terminal_command",
        reason: `Command "${decision.displayCommand}" requires explicit approval before running.`,
        risks: ["Executes a project command in the isolated workspace."],
      };
    }

    return {
      allowed: true,
      riskCategory: "read_only",
      requiresApproval: false,
      risks: [],
    };
  }

  return {
    allowed: false,
    riskCategory: "dangerous_operation",
    requiresApproval: false,
    reason: `Unknown or unsupported tool "${toolName}".`,
    risks: ["Unregistered tool invocation blocked."],
  };
}

/**
 * Recursively scrubs secrets from arbitrary JSON-like objects before persistence
 * or emission over SSE.
 */
export function scrubSecretsFromValue(value: unknown): unknown {
  if (typeof value === "string") {
    return scrubSecretsFromOutput(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubSecretsFromValue(item));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (
        /password|secret|api[_-]?key|token|authorization|cookie|private[_-]?key/i.test(
          k
        )
      ) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = scrubSecretsFromValue(v);
      }
    }
    return out;
  }
  return value;
}

export function isDestructiveRiskCategory(category: OperationRiskCategory): boolean {
  return (
    category === "destructive_operation" || category === "dangerous_operation"
  );
}
