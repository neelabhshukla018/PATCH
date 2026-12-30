import "server-only";
import { prisma } from "@/lib/prisma";
import type {
  CommandExecution,
  CommandExecutionStatus as DbExecutionStatus,
  CommandRiskLevel as DbRiskLevel,
  Prisma,
  ProjectSource as DbProjectSource,
} from "@/generated/prisma/client";
import { fromDbProjectSource } from "@/lib/projects/types";
import {
  DEFAULT_HISTORY_LIMIT,
  MAX_COMMAND_TIMEOUT_MS,
  MAX_HISTORY_LIMIT,
  MIN_COMMAND_TIMEOUT_MS,
  getInstallTimeoutLimits,
  isDependencyInstallCommand,
  type CommandExecutionDetailDTO,
  type CommandExecutionStatus,
  type CommandExecutionSummaryDTO,
  type CommandRiskLevel,
} from "@/lib/agent/execution/execution-types";
import {
  toSafeDurationMs,
  toSafePgInteger,
} from "@/lib/agent/execution/process-manager";

export function toDbExecutionStatus(
  status: CommandExecutionStatus
): DbExecutionStatus {
  return status.toUpperCase() as DbExecutionStatus;
}

export function fromDbExecutionStatus(
  status: DbExecutionStatus
): CommandExecutionStatus {
  return status.toLowerCase() as CommandExecutionStatus;
}

export function toDbRiskLevel(level: CommandRiskLevel): DbRiskLevel {
  return level.toUpperCase() as DbRiskLevel;
}

export function fromDbRiskLevel(level: DbRiskLevel): CommandRiskLevel {
  return level.toLowerCase() as CommandRiskLevel;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function truncatePreview(text: string, maxLen = 280): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}…`;
}

export function toExecutionSummaryDTO(
  row: CommandExecution
): CommandExecutionSummaryDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    conversationId: row.conversationId,
    planId: row.planId,
    taskId: row.taskId,
    provider: row.provider,
    source: fromDbProjectSource(row.source),
    command: row.command,
    arguments: asStringArray(row.arguments),
    displayCommand: row.displayCommand,
    workingDirectory: row.workingDirectory,
    riskLevel: fromDbRiskLevel(row.riskLevel),
    status: fromDbExecutionStatus(row.status),
    requiresApproval: row.requiresApproval,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    exitCode: row.exitCode,
    signal: row.signal,
    stdoutPreview: truncatePreview(row.stdout),
    stderrPreview: truncatePreview(row.stderr),
    stdoutTruncated: row.stdoutTruncated,
    stderrTruncated: row.stderrTruncated,
    durationMs: row.durationMs,
    timeoutMs: row.timeoutMs,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    createdAt: row.createdAt.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

export function toExecutionDetailDTO(
  row: CommandExecution
): CommandExecutionDetailDTO {
  return {
    ...toExecutionSummaryDTO(row),
    stdout: row.stdout,
    stderr: row.stderr,
    approvedByUserId: row.approvedByUserId,
    cancelledByUserId: row.cancelledByUserId,
    metadata:
      row.metadata && typeof row.metadata === "object"
        ? (row.metadata as Record<string, unknown>)
        : null,
  };
}

export async function createExecutionRecord(input: {
  projectId: string;
  userId: string;
  source: DbProjectSource;
  provider: string;
  conversationId?: string | null;
  planId?: string | null;
  taskId?: string | null;
  command: string;
  args: string[];
  displayCommand: string;
  workingDirectory: string;
  riskLevel: CommandRiskLevel;
  status: CommandExecutionStatus;
  requiresApproval: boolean;
  timeoutMs: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<CommandExecutionDetailDTO> {
  const maxAllowedTimeout = isDependencyInstallCommand(input.command, input.args)
    ? getInstallTimeoutLimits().maxMs
    : MAX_COMMAND_TIMEOUT_MS;
  const safeTimeoutMs = Math.min(
    Math.max(
      toSafePgInteger(input.timeoutMs) ?? MIN_COMMAND_TIMEOUT_MS,
      MIN_COMMAND_TIMEOUT_MS
    ),
    maxAllowedTimeout
  );
  const row = await prisma.commandExecution.create({
    data: {
      projectId: input.projectId,
      userId: input.userId,
      source: input.source,
      provider: input.provider,
      conversationId: input.conversationId ?? null,
      planId: input.planId ?? null,
      taskId: input.taskId ?? null,
      command: input.command,
      arguments: input.args as Prisma.InputJsonValue,
      displayCommand: input.displayCommand,
      workingDirectory: input.workingDirectory,
      riskLevel: toDbRiskLevel(input.riskLevel),
      status: toDbExecutionStatus(input.status),
      requiresApproval: input.requiresApproval,
      timeoutMs: safeTimeoutMs,
      errorCode: input.errorCode ? input.errorCode.slice(0, 128) : null,
      errorMessage: input.errorMessage ?? null,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
  return toExecutionDetailDTO(row);
}

export async function getOwnedExecutionById(
  userId: string,
  projectId: string,
  executionId: string
): Promise<CommandExecutionDetailDTO | null> {
  const row = await prisma.commandExecution.findFirst({
    where: {
      id: executionId,
      projectId,
      userId,
    },
  });
  return row ? toExecutionDetailDTO(row) : null;
}

export async function listProjectExecutions(input: {
  userId: string;
  projectId: string;
  limit?: number;
  offset?: number;
  conversationId?: string;
  planId?: string;
  taskId?: string;
  status?: CommandExecutionStatus;
}): Promise<{ executions: CommandExecutionSummaryDTO[]; total: number }> {
  const limit = Math.min(
    Math.max(input.limit ?? DEFAULT_HISTORY_LIMIT, 1),
    MAX_HISTORY_LIMIT
  );
  const offset = Math.max(input.offset ?? 0, 0);

  const where: Prisma.CommandExecutionWhereInput = {
    userId: input.userId,
    projectId: input.projectId,
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    ...(input.planId ? { planId: input.planId } : {}),
    ...(input.taskId ? { taskId: input.taskId } : {}),
    ...(input.status ? { status: toDbExecutionStatus(input.status) } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.commandExecution.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.commandExecution.count({ where }),
  ]);

  return {
    executions: rows.map(toExecutionSummaryDTO),
    total,
  };
}

export async function markExecutionRunning(
  executionId: string
): Promise<CommandExecutionDetailDTO> {
  const row = await prisma.commandExecution.update({
    where: { id: executionId },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
    },
  });
  return toExecutionDetailDTO(row);
}

export async function recordExecutionApproval(
  executionId: string,
  userId: string
): Promise<CommandExecutionDetailDTO> {
  const row = await prisma.commandExecution.update({
    where: {
      id: executionId,
      userId,
      status: "AWAITING_APPROVAL",
    },
    data: {
      approvedAt: new Date(),
      approvedByUserId: userId,
    },
  });
  return toExecutionDetailDTO(row);
}

export async function markExecutionCancelled(
  executionId: string,
  userId: string,
  reason?: string
): Promise<CommandExecutionDetailDTO> {
  const row = await prisma.commandExecution.update({
    where: { id: executionId },
    data: {
      status: "CANCELLED",
      cancelledAt: new Date(),
      cancelledByUserId: userId,
      completedAt: new Date(),
      errorCode: "CANCELLED",
      errorMessage: reason || "Command execution was cancelled by the user.",
    },
  });
  return toExecutionDetailDTO(row);
}

export async function finalizeExecutionRecord(input: {
  executionId: string;
  status: Extract<
    CommandExecutionStatus,
    "completed" | "failed" | "cancelled" | "timed_out" | "blocked"
  >;
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<CommandExecutionDetailDTO> {
  const safeExitCode = toSafePgInteger(input.exitCode);
  const safeDurationMs = toSafeDurationMs(input.durationMs);
  const safeSignal =
    typeof input.signal === "string" ? input.signal.slice(0, 64) : null;
  const safeErrorCode =
    typeof input.errorCode === "string" ? input.errorCode.slice(0, 128) : null;

  const row = await prisma.commandExecution.update({
    where: { id: input.executionId },
    data: {
      status: toDbExecutionStatus(input.status),
      exitCode: safeExitCode,
      signal: safeSignal,
      stdout: input.stdout,
      stderr: input.stderr,
      stdoutTruncated: input.stdoutTruncated,
      stderrTruncated: input.stderrTruncated,
      durationMs: safeDurationMs,
      errorCode: safeErrorCode,
      errorMessage: input.errorMessage,
      completedAt: new Date(),
      ...(input.status === "cancelled" ? { cancelledAt: new Date() } : {}),
      ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
    },
  });
  return toExecutionDetailDTO(row);
}
