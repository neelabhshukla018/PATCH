import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import { fromDbProjectSource } from "@/lib/projects/types";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import {
  AGENT_FILE_TOOLS,
} from "@/lib/agent/tools/services/agent-tool-registry";
import {
  createValidatedExecution,
  executePreparedCommandStream,
} from "@/lib/agent/execution/execution-service";
import {
  evaluateToolExecutionPolicy,
  scrubSecretsFromValue,
} from "@/lib/agent/engine/execution-policy";
import { emitExecutionEvent } from "@/lib/agent/engine/execution-events";
import { truncateAndScrubOutput } from "@/lib/agent/engine/execution-logger";
import {
  MAX_INSTALL_TIMEOUT_MS,
  MIN_COMMAND_TIMEOUT_MS,
  getCommandTimeoutLimits,
} from "@/lib/agent/execution/execution-types";
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  type ToolCallDTO,
} from "@/lib/agent/engine/execution-types";
import { toToolCallDTO, toVerificationDTO } from "@/lib/agent/engine/execution-mappers";
import { getHumanToolLabel } from "@/lib/agent/engine/status-presentation";

const runCommandArgsSchema = z.object({
  command: z.string().trim().min(1).max(128),
  args: z.array(z.string().max(256)).max(20).optional().default([]),
  workingDirectory: z.string().trim().max(256).optional(),
  timeoutMs: z.number().int().min(MIN_COMMAND_TIMEOUT_MS).max(MAX_INSTALL_TIMEOUT_MS).optional(),
});

export interface ExecuteAgentToolInput {
  userId: string;
  projectId: string;
  executionId: string;
  taskId: string;
  planId?: string | null;
  planApproved: boolean;
  toolName: string;
  rawArgs: Record<string, unknown>;
  attempt: number;
  approvedToolCallId?: string | null;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ExecuteAgentToolResult {
  toolCall: ToolCallDTO;
  status: "completed" | "failed" | "awaiting_approval" | "timed_out" | "rejected";
  result?: unknown;
  error?: string;
  approvalRequiredId?: string;
  mutatedFile?: boolean;
}

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Tool "${label}" timed out after ${ms}ms.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function extractAffectedFiles(args: Record<string, unknown>): string[] {
  const files: string[] = [];
  if (typeof args.path === "string" && args.path.trim()) files.push(args.path.trim());
  if (typeof args.oldPath === "string" && args.oldPath.trim()) files.push(args.oldPath.trim());
  if (typeof args.newPath === "string" && args.newPath.trim()) files.push(args.newPath.trim());
  return files;
}

function classifyVerificationCheckType(
  command: string,
  args: string[]
): "typecheck" | "lint" | "test" | "build" | "pytest" | null {
  const cmd = command.toLowerCase();
  const joined = args.join(" ").toLowerCase();
  if (cmd === "pytest" || (cmd.startsWith("python") && joined.includes("pytest"))) return "pytest";
  if (joined.includes("typecheck") || (cmd === "npx" && joined.includes("tsc"))) return "typecheck";
  if (joined.includes("lint") || cmd === "eslint") return "lint";
  if (joined.includes("test") || cmd === "vitest" || cmd === "jest") return "test";
  if (joined.includes("build")) return "build";
  return null;
}

/**
 * Single governed gateway for every tool call executed by the Stage 8 Agent Execution Engine.
 * Reuses Stage 5 file tools, Stage 6 Secure Terminal, and Stage 2 intelligence without
 * bypassing ownership, authorization, capability, or approval checks.
 */
export async function executeAgentToolCall(
  input: ExecuteAgentToolInput
): Promise<ExecuteAgentToolResult> {
  // Always re-verify project ownership server-side
  const project = await validateProjectOwnership(input.userId, input.projectId);
  const source = fromDbProjectSource(project.source);

  const safeInput = scrubSecretsFromValue(input.rawArgs) as Record<string, unknown>;
  const policy = evaluateToolExecutionPolicy(input.toolName, input.rawArgs, {
    source,
    planApproved: input.planApproved,
  });

  if (!policy.allowed) {
    const row = await prisma.agentToolCall.create({
      data: {
        executionId: input.executionId,
        taskId: input.taskId,
        toolName: input.toolName,
        riskCategory: policy.riskCategory,
        status: "REJECTED",
        input: safeInput as Prisma.InputJsonValue,
        errorCode: "POLICY_BLOCKED",
        errorMessage: policy.reason ?? "Tool call blocked by execution policy.",
        attempt: input.attempt,
        requiresApproval: false,
        completedAt: new Date(),
      },
    });
    const dto = toToolCallDTO(row);
    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "tool.failed",
      payload: {
        toolCallId: dto.id,
        toolName: dto.toolName,
        status: "rejected",
        error: dto.errorMessage,
      },
    });
    return { toolCall: dto, status: "rejected", error: dto.errorMessage ?? undefined };
  }

  // If this operation requires explicit approval and was not pre-approved, pause and record approval request
  const isExplicitlyApproved = Boolean(input.approvedToolCallId);
  if (policy.requiresApproval && !isExplicitlyApproved) {
    const row = await prisma.agentToolCall.create({
      data: {
        executionId: input.executionId,
        taskId: input.taskId,
        toolName: input.toolName,
        riskCategory: policy.riskCategory,
        status: "AWAITING_APPROVAL",
        input: safeInput as Prisma.InputJsonValue,
        attempt: input.attempt,
        requiresApproval: true,
      },
    });

    const commandDisplay =
      input.toolName === "run_command" || input.toolName === "run_verification"
        ? [
            String(input.rawArgs.command ?? ""),
            ...(Array.isArray(input.rawArgs.args) ? input.rawArgs.args.map(String) : []),
          ]
            .join(" ")
            .trim()
        : null;

    const humanLabel = getHumanToolLabel(input.toolName);
    const approval = await prisma.agentExecutionApproval.create({
      data: {
        executionId: input.executionId,
        taskId: input.taskId,
        toolCallId: row.id,
        kind: (policy.approvalKind ?? "terminal_command").toUpperCase() as
          | "PLAN"
          | "FILE_MODIFICATION"
          | "DESTRUCTIVE_OPERATION"
          | "TERMINAL_COMMAND"
          | "DEPENDENCY_INSTALL"
          | "RECOVERY_RETRY",
        riskCategory: policy.riskCategory,
        title: commandDisplay
          ? `Approve command: ${commandDisplay}`
          : `Approve: ${humanLabel}`,
        reason:
          policy.reason ??
          `${humanLabel} requires your explicit approval before continuing.`,
        risks: policy.risks as Prisma.InputJsonValue,
        affectedFiles: extractAffectedFiles(input.rawArgs) as Prisma.InputJsonValue,
        command: commandDisplay,
        decision: "PENDING",
      },
    });

    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "approval.required",
      payload: {
        approvalId: approval.id,
        toolCallId: row.id,
        toolName: input.toolName,
        toolLabel: humanLabel,
        kind: approval.kind.toLowerCase(),
        riskCategory: policy.riskCategory,
        reason: approval.reason,
        affectedFiles: extractAffectedFiles(input.rawArgs),
        command: commandDisplay,
      },
    });

    return {
      toolCall: toToolCallDTO(row),
      status: "awaiting_approval",
      approvalRequiredId: approval.id,
    };
  }

  const startedAt = new Date();
  const row = await prisma.agentToolCall.create({
    data: {
      executionId: input.executionId,
      taskId: input.taskId,
      toolName: input.toolName,
      riskCategory: policy.riskCategory,
      status: "RUNNING",
      input: safeInput as Prisma.InputJsonValue,
      attempt: input.attempt,
      requiresApproval: policy.requiresApproval,
      approvedAt: isExplicitlyApproved ? new Date() : null,
      approvedByUserId: isExplicitlyApproved ? input.userId : null,
      startedAt,
    },
  });

  await emitExecutionEvent({
    executionId: input.executionId,
    taskId: input.taskId,
    type: "tool.started",
    payload: {
      toolCallId: row.id,
      toolName: input.toolName,
      riskCategory: policy.riskCategory,
      affectedFiles: extractAffectedFiles(input.rawArgs),
    },
  });

  const timeoutMs = input.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS;

  try {
    let result: unknown;
    let mutatedFile = false;

    if (input.toolName === "inspect_architecture") {
      const scan = await getLatestProjectIntelligence(input.userId, input.projectId);
      result = scan?.intelligence ?? {
        available: false,
        message: "No completed codebase scan found for this project.",
      };
    } else if (input.toolName === "read_package_manifest") {
      const reader = AGENT_FILE_TOOLS.read_file;
      result = await withTimeout(
        reader.execute({ path: "package.json" }, { userId: input.userId, projectId: input.projectId }),
        timeoutMs,
        input.toolName
      );
    } else if (input.toolName === "list_files") {
      const reader = AGENT_FILE_TOOLS.read_directory;
      result = await withTimeout(
        reader.execute({ path: typeof input.rawArgs.path === "string" ? input.rawArgs.path : undefined }, { userId: input.userId, projectId: input.projectId }),
        timeoutMs,
        input.toolName
      );
    } else if (input.toolName === "inspect_history") {
      const records = await prisma.fileOperationRecord.findMany({
        where: { projectId: input.projectId, userId: input.userId },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          operation: true,
          status: true,
          path: true,
          summary: true,
          createdAt: true,
        },
      });
      result = { operations: records };
    } else if (input.toolName === "run_command" || input.toolName === "run_verification") {
      const parsed = runCommandArgsSchema.parse(input.rawArgs);
      const prepared = await createValidatedExecution({
        userId: input.userId,
        projectId: input.projectId,
        command: parsed.command,
        args: parsed.args,
        workingDirectory: parsed.workingDirectory,
        timeoutMs: parsed.timeoutMs,
        planId: input.planId ?? undefined,
      });

      if (!prepared.canRunImmediately && !isExplicitlyApproved) {
        await prisma.agentToolCall.update({
          where: { id: row.id },
          data: {
            status: "AWAITING_APPROVAL",
            requiresApproval: true,
          },
        });
        return {
          toolCall: toToolCallDTO(row),
          status: "awaiting_approval",
        };
      }

      if (prepared.execution.requiresApproval && isExplicitlyApproved) {
        await prisma.commandExecution.update({
          where: { id: prepared.execution.id },
          data: {
            approvedAt: new Date(),
            approvedByUserId: input.userId,
          },
        });
      }

      const stream = executePreparedCommandStream({
        userId: input.userId,
        projectId: input.projectId,
        executionId: prepared.execution.id,
        signal: input.signal,
      });

      let finalExec: Record<string, unknown> | null = null;
      for await (const evt of stream) {
        if (evt.type === "done") {
          finalExec = evt.execution as unknown as Record<string, unknown>;
        }
      }
      result = finalExec;

      // Persist verification record whenever a verification command actually executed
      const checkType = classifyVerificationCheckType(parsed.command, parsed.args);
      if (checkType && finalExec) {
        const execExitCode =
          typeof finalExec.exitCode === "number" ? finalExec.exitCode : null;
        const execStatus =
          typeof finalExec.status === "string" ? finalExec.status : "failed";
        const execErrorCode =
          typeof finalExec.errorCode === "string" ? finalExec.errorCode : null;
        const execTimeoutMs =
          typeof finalExec.timeoutMs === "number"
            ? finalExec.timeoutMs
            : getCommandTimeoutLimits(parsed.command, parsed.args).defaultMs;
        const execStdout =
          typeof finalExec.stdout === "string"
            ? truncateAndScrubOutput(finalExec.stdout, 16_000).value
            : "";
        const execStderr =
          typeof finalExec.stderr === "string"
            ? truncateAndScrubOutput(finalExec.stderr, 16_000).value
            : "";
        const execDuration =
          typeof finalExec.durationMs === "number"
            ? finalExec.durationMs
            : Date.now() - startedAt.getTime();
        const displayCmd = [parsed.command, ...parsed.args].join(" ").trim();
        const timedOut = execStatus === "timed_out" || execErrorCode === "TIMEOUT";
        const cancelled = execStatus === "cancelled" || execErrorCode === "CANCELLED";
        const passed = execStatus === "completed" && execExitCode === 0;
        const terminationReason = timedOut
          ? "timed_out"
          : cancelled
            ? "cancelled"
            : passed
              ? "completed"
              : "exit_code";
        const vRow = await prisma.agentVerification.create({
          data: {
            executionId: input.executionId,
            taskId: input.taskId,
            commandExecutionId: prepared.execution.id,
            checkType,
            command: displayCmd,
            status: passed ? "PASSED" : cancelled ? "SKIPPED" : "FAILED",
            exitCode: execExitCode,
            stdout: execStdout,
            stderr: execStderr,
            durationMs: execDuration,
            summary: passed
              ? `${checkType} passed (exit 0) in ${execDuration}ms.`
              : timedOut
                ? `${checkType} timed out after ${execDuration}ms (limit: ${Math.round(execTimeoutMs / 1000)}s).`
                : cancelled
                  ? `${checkType} was cancelled after ${execDuration}ms.`
                  : `${checkType} failed (exit ${execExitCode ?? "unknown"}) in ${execDuration}ms.`,
            errorMessage: passed
              ? null
              : timedOut
                ? (typeof finalExec.errorMessage === "string"
                    ? finalExec.errorMessage
                    : `Command exceeded the ${Math.round(execTimeoutMs / 1000)}s timeout limit and was terminated.`)
                : cancelled
                  ? "Verification was cancelled."
                  : typeof finalExec.errorMessage === "string"
                    ? finalExec.errorMessage
                    : execStderr || "Command exited with non-zero status.",
            startedAt,
            completedAt: new Date(),
          },
        });
        const vDto = toVerificationDTO(vRow);
        await emitExecutionEvent({
          executionId: input.executionId,
          taskId: input.taskId,
          type: "verification.completed",
          payload: {
            verificationId: vDto.id,
            checkType: vDto.checkType,
            command: vDto.command,
            status: vDto.status,
            exitCode: vDto.exitCode,
            durationMs: vDto.durationMs,
            terminationReason,
            timeoutMs: execTimeoutMs,
          },
        });
      }
    } else {
      const mappedToolName = input.toolName;
      const toolDef = AGENT_FILE_TOOLS[mappedToolName];
      if (!toolDef) {
        throw new Error(`Unknown tool "${input.toolName}".`);
      }

      // Inject planId and explicit confirmation flags ONLY when policy already approved it
      const toolArgs: Record<string, unknown> = {
        ...input.rawArgs,
        ...(toolDef.mutating
          ? {
              confirmMutation: true,
              ...(toolDef.destructive ? { confirmDestructive: isExplicitlyApproved } : {}),
              ...(input.planId ? { planId: input.planId } : {}),
            }
          : {}),
      };

      result = await withTimeout(
        toolDef.execute(toolArgs, {
          userId: input.userId,
          projectId: input.projectId,
        }),
        timeoutMs,
        input.toolName
      );
      if (toolDef.mutating) {
        const hasExplicitSuccessFlag =
          result !== null &&
          typeof result === "object" &&
          "success" in result &&
          typeof (result as { success?: unknown }).success === "boolean";
        if (hasExplicitSuccessFlag && (result as { success: boolean }).success === false) {
          const resObj = result as {
            error?: { message?: string; code?: string };
            message?: string;
          };
          const errMessage =
            resObj.error?.message ||
            resObj.message ||
            `File operation "${input.toolName}" failed.`;
          throw new Error(errMessage);
        }
        mutatedFile = hasExplicitSuccessFlag
          ? (result as { success: boolean }).success
          : Boolean(result);
      }
    }

    const durationMs = Date.now() - startedAt.getTime();
    const safeOutput = scrubSecretsFromValue(
      truncateOutputObject(result)
    ) as Record<string, unknown>;

    const updated = await prisma.agentToolCall.update({
      where: { id: row.id },
      data: {
        status: "COMPLETED",
        output: safeOutput as Prisma.InputJsonValue,
        durationMs,
        completedAt: new Date(),
      },
    });

    const dto = toToolCallDTO(updated);
    const mutationPayload = mutatedFile
      ? buildFileMutationEventPayload(input.toolName, input.rawArgs, result)
      : {};
    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "tool.completed",
      payload: {
        toolCallId: dto.id,
        toolName: dto.toolName,
        durationMs,
        mutatedFile,
        ...mutationPayload,
      },
    });

    return { toolCall: dto, status: "completed", result, mutatedFile };
  } catch (err) {
    const durationMs = Date.now() - startedAt.getTime();
    const rawMsg = err instanceof Error ? err.message : "Tool execution failed.";
    const isTimeout = /timed out/i.test(rawMsg);
    const scrubbedMsg = truncateAndScrubOutput(rawMsg, 2000).value;

    const updated = await prisma.agentToolCall.update({
      where: { id: row.id },
      data: {
        status: isTimeout ? "TIMED_OUT" : "FAILED",
        errorCode: isTimeout ? "TOOL_TIMEOUT" : "TOOL_ERROR",
        errorMessage: scrubbedMsg,
        durationMs,
        completedAt: new Date(),
      },
    });

    const dto = toToolCallDTO(updated);
    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "tool.failed",
      payload: {
        toolCallId: dto.id,
        toolName: dto.toolName,
        status: dto.status,
        durationMs,
        error: scrubbedMsg,
      },
    });

    return {
      toolCall: dto,
      status: isTimeout ? "timed_out" : "failed",
      error: scrubbedMsg,
    };
  }
}

function buildFileMutationEventPayload(
  toolName: string,
  rawArgs: Record<string, unknown>,
  result: unknown
): Record<string, unknown> {
  const resObj =
    result && typeof result === "object" && !Array.isArray(result)
      ? (result as Record<string, unknown>)
      : null;
  const dataObj =
    resObj?.data && typeof resObj.data === "object" && !Array.isArray(resObj.data)
      ? (resObj.data as Record<string, unknown>)
      : null;

  const path =
    (typeof resObj?.path === "string" && resObj.path.trim()) ||
    (typeof rawArgs.path === "string" && rawArgs.path.trim()) ||
    undefined;
  const oldPath =
    (typeof rawArgs.oldPath === "string" && rawArgs.oldPath.trim()) || undefined;
  const newPath =
    (typeof resObj?.newPath === "string" && resObj.newPath.trim()) ||
    (typeof rawArgs.newPath === "string" && rawArgs.newPath.trim()) ||
    undefined;
  const entryType =
    rawArgs.type === "dir" || toolName === "create_directory"
      ? "dir"
      : rawArgs.type === "file"
        ? "file"
        : undefined;
  const size =
    typeof dataObj?.size === "number" && Number.isFinite(dataObj.size)
      ? dataObj.size
      : typeof rawArgs.content === "string"
        ? Buffer.byteLength(rawArgs.content, "utf8")
        : undefined;

  return {
    ...(path ? { path } : {}),
    ...(oldPath ? { oldPath } : {}),
    ...(newPath ? { newPath } : {}),
    ...(entryType ? { entryType } : {}),
    ...(size !== undefined ? { size } : {}),
  };
}

function truncateOutputObject(result: unknown): Record<string, unknown> {
  if (result && typeof result === "object" && !Array.isArray(result)) {
    const serialized = JSON.stringify(result);
    if (serialized.length <= 24_000) {
      return result as Record<string, unknown>;
    }
    return {
      truncated: true,
      preview: serialized.slice(0, 24_000),
    };
  }
  return { value: result ?? null };
}
