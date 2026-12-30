import "server-only";
import { z } from "zod";
import {
  cancelExecutionSchema,
  createExecutionSchema,
  executionUuidSchema,
  listExecutionsQuerySchema,
} from "@/lib/agent/execution/command-schemas";
import {
  cancelExecution,
  createValidatedExecution,
  executePreparedCommand,
  getProjectExecutionCapabilities,
  getProjectExecutionDetail,
  getProjectExecutionEnvironment,
  getProjectExecutionHistory,
} from "@/lib/agent/execution/execution-service";

export interface AgentExecutionToolContext {
  userId: string;
  projectId: string;
}

export interface AgentExecutionToolDefinition {
  name: string;
  description: string;
  mutating: boolean;
  requiresApproval: boolean;
  inputSchema: z.ZodTypeAny;
  execute(rawArgs: unknown, context: AgentExecutionToolContext): Promise<unknown>;
}

const executionIdSchema = z.object({
  executionId: executionUuidSchema,
});

const cancelToolSchema = cancelExecutionSchema.extend({
  executionId: executionUuidSchema,
});

/**
 * Typed Stage 6 agent execution tools.
 * Every tool routes through `execution-service.ts` — the agent can never bypass
 * capability checks, command validation, or server-side approval.
 */
export const AGENT_EXECUTION_TOOLS: Record<string, AgentExecutionToolDefinition> = {
  inspect_execution_environment: {
    name: "inspect_execution_environment",
    description:
      "Inspect execution provider capabilities, available runtimes, and package scripts for the current project.",
    mutating: false,
    requiresApproval: false,
    inputSchema: z.object({}),
    execute: async (_rawArgs, ctx) => {
      const [capabilities, environment] = await Promise.all([
        getProjectExecutionCapabilities(ctx.userId, ctx.projectId),
        getProjectExecutionEnvironment(ctx.userId, ctx.projectId),
      ]);
      return { capabilities, environment };
    },
  },
  execute_command: {
    name: "execute_command",
    description:
      "Validate and execute a permitted command. Read-only commands run immediately; mutating commands pause in awaiting_approval for explicit user approval.",
    mutating: true,
    requiresApproval: false,
    inputSchema: createExecutionSchema,
    execute: async (rawArgs, ctx) => {
      const args = createExecutionSchema.parse(rawArgs);
      const { execution, canRunImmediately } = await createValidatedExecution({
        userId: ctx.userId,
        projectId: ctx.projectId,
        command: args.command,
        args: args.args,
        workingDirectory: args.workingDirectory,
        timeoutMs: args.timeoutMs,
        conversationId: args.conversationId,
        planId: args.planId,
        taskId: args.taskId,
      });

      if (!canRunImmediately) {
        return {
          status: "awaiting_approval",
          execution,
          message:
            "This command requires explicit user approval before it can run.",
        };
      }

      const completed = await executePreparedCommand({
        userId: ctx.userId,
        projectId: ctx.projectId,
        executionId: execution.id,
      });
      return {
        status: completed.status,
        execution: completed,
      };
    },
  },
  get_execution_status: {
    name: "get_execution_status",
    description: "Inspect status, exit code, and timing for a command execution.",
    mutating: false,
    requiresApproval: false,
    inputSchema: executionIdSchema,
    execute: async (rawArgs, ctx) => {
      const args = executionIdSchema.parse(rawArgs);
      return getProjectExecutionDetail(ctx.userId, ctx.projectId, args.executionId);
    },
  },
  get_execution_output: {
    name: "get_execution_output",
    description: "Retrieve bounded stdout and stderr output for a command execution.",
    mutating: false,
    requiresApproval: false,
    inputSchema: executionIdSchema,
    execute: async (rawArgs, ctx) => {
      const args = executionIdSchema.parse(rawArgs);
      const exec = await getProjectExecutionDetail(
        ctx.userId,
        ctx.projectId,
        args.executionId
      );
      return {
        executionId: exec.id,
        status: exec.status,
        exitCode: exec.exitCode,
        stdout: exec.stdout,
        stderr: exec.stderr,
        stdoutTruncated: exec.stdoutTruncated,
        stderrTruncated: exec.stderrTruncated,
      };
    },
  },
  cancel_execution: {
    name: "cancel_execution",
    description: "Cancel a running, queued, or awaiting-approval command execution.",
    mutating: true,
    requiresApproval: false,
    inputSchema: cancelToolSchema,
    execute: async (rawArgs, ctx) => {
      const args = cancelToolSchema.parse(rawArgs);
      return cancelExecution({
        userId: ctx.userId,
        projectId: ctx.projectId,
        executionId: args.executionId,
        reason: args.reason,
      });
    },
  },
  list_execution_history: {
    name: "list_execution_history",
    description: "List bounded command execution history for the current project.",
    mutating: false,
    requiresApproval: false,
    inputSchema: listExecutionsQuerySchema,
    execute: async (rawArgs, ctx) => {
      const args = listExecutionsQuerySchema.parse(rawArgs ?? {});
      return getProjectExecutionHistory({
        userId: ctx.userId,
        projectId: ctx.projectId,
        ...args,
      });
    },
  },
};

export function listRegisteredExecutionTools() {
  return Object.values(AGENT_EXECUTION_TOOLS).map((tool) => ({
    name: tool.name,
    description: tool.description,
    mutating: tool.mutating,
    requiresApproval: tool.requiresApproval,
  }));
}

export async function invokeRegisteredExecutionTool(
  name: string,
  rawArgs: unknown,
  context: AgentExecutionToolContext
): Promise<unknown> {
  const tool = AGENT_EXECUTION_TOOLS[name];
  if (!tool) {
    throw new Error(`Unknown execution tool "${name}".`);
  }
  return tool.execute(rawArgs, context);
}
