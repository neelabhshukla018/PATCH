import "server-only";
import { prisma } from "@/lib/prisma";
import { evaluateCommandPolicy } from "@/lib/agent/execution/command-policy";
import {
  createValidatedExecution,
  executePreparedCommandStream,
} from "@/lib/agent/execution/execution-service";
import { getCommandTimeoutLimits } from "@/lib/agent/execution/execution-types";
import { emitExecutionEvent } from "@/lib/agent/engine/execution-events";
import { truncateAndScrubOutput } from "@/lib/agent/engine/execution-logger";
import { toVerificationDTO } from "@/lib/agent/engine/execution-mappers";
import type {
  AgentVerificationStatus,
  VerificationDTO,
} from "@/lib/agent/engine/execution-types";

export interface DiscoveredVerificationCheck {
  checkType: "typecheck" | "lint" | "test" | "build" | "pytest";
  command: string;
  args: string[];
  displayCommand: string;
  requiresApproval: boolean;
}

/**
 * Discovers relevant verification checks dynamically from project metadata
 * without assuming every project uses npm or TypeScript.
 */
export function discoverVerificationChecks(metadata: {
  primaryLanguage?: string | null;
  scripts?: Record<string, string>;
  hasPyproject?: boolean;
  hasRequirementsTxt?: boolean;
  hasTsConfig?: boolean;
}): DiscoveredVerificationCheck[] {
  const checks: DiscoveredVerificationCheck[] = [];
  const scripts = metadata.scripts ?? {};
  const lang = (metadata.primaryLanguage ?? "").toLowerCase();

  if (scripts.typecheck) {
    const decision = evaluateCommandPolicy({ command: "npm", args: ["run", "typecheck"] });
    if (decision.allowed) {
      checks.push({
        checkType: "typecheck",
        command: "npm",
        args: ["run", "typecheck"],
        displayCommand: "npm run typecheck",
        requiresApproval: decision.requiresApproval,
      });
    }
  } else if (metadata.hasTsConfig) {
    const decision = evaluateCommandPolicy({ command: "npx", args: ["tsc", "--noEmit"] });
    if (decision.allowed) {
      checks.push({
        checkType: "typecheck",
        command: "npx",
        args: ["tsc", "--noEmit"],
        displayCommand: "npx tsc --noEmit",
        requiresApproval: decision.requiresApproval,
      });
    }
  }

  if (scripts.lint) {
    const decision = evaluateCommandPolicy({ command: "npm", args: ["run", "lint"] });
    if (decision.allowed) {
      checks.push({
        checkType: "lint",
        command: "npm",
        args: ["run", "lint"],
        displayCommand: "npm run lint",
        requiresApproval: decision.requiresApproval,
      });
    }
  }

  if (scripts.test && !/no test specified/i.test(scripts.test)) {
    const decision = evaluateCommandPolicy({ command: "npm", args: ["test"] });
    if (decision.allowed) {
      checks.push({
        checkType: "test",
        command: "npm",
        args: ["test"],
        displayCommand: "npm test",
        requiresApproval: decision.requiresApproval,
      });
    }
  }

  if (lang === "python" || metadata.hasPyproject || metadata.hasRequirementsTxt) {
    const decision = evaluateCommandPolicy({ command: "python", args: ["-m", "pytest"] });
    if (decision.allowed) {
      checks.push({
        checkType: "pytest",
        command: "python",
        args: ["-m", "pytest"],
        displayCommand: "python -m pytest",
        requiresApproval: decision.requiresApproval,
      });
    }
  }

  return checks;
}

/**
 * Loads project manifest metadata from DB (for Created projects) or Project fields.
 */
async function inspectProjectVerificationMetadata(projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      id: true,
      source: true,
      primaryLanguage: true,
      files: {
        where: {
          path: {
            in: ["package.json", "tsconfig.json", "pyproject.toml", "requirements.txt"],
          },
        },
        select: { path: true, content: true },
      },
    },
  });

  if (!project) {
    return { primaryLanguage: null, scripts: {}, hasPyproject: false, hasRequirementsTxt: false, hasTsConfig: false };
  }

  let scripts: Record<string, string> = {};
  const pkg = project.files.find((f) => f.path === "package.json");
  if (pkg) {
    try {
      const parsed = JSON.parse(pkg.content) as { scripts?: Record<string, string> };
      if (parsed && parsed.scripts && typeof parsed.scripts === "object") {
        scripts = parsed.scripts;
      }
    } catch {
      scripts = {};
    }
  }

  return {
    primaryLanguage: project.primaryLanguage,
    scripts,
    hasPyproject: project.files.some((f) => f.path === "pyproject.toml"),
    hasRequirementsTxt: project.files.some((f) => f.path === "requirements.txt"),
    hasTsConfig: project.files.some((f) => f.path === "tsconfig.json"),
  };
}

/**
 * Global sequential lock for heavy verification commands (tsc, lint, tests, build)
 * so concurrent tasks/runs do not saturate CPU and trigger false timeouts.
 */
const verificationQueueState =
  (globalThis as unknown as { __patchVerificationTail?: Promise<void> });

async function withVerificationSlot<T>(
  signal: AbortSignal | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const prev = verificationQueueState.__patchVerificationTail ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  verificationQueueState.__patchVerificationTail = prev.then(() => current, () => current);

  try {
    await prev;
    if (signal?.aborted) {
      throw new Error("Verification cancelled while queued.");
    }
    return await fn();
  } finally {
    release();
  }
}

/**
 * Runs applicable verification checks via Stage 6 Secure Terminal.
 * Never reports a check as passed unless it actually ran and exited with code 0.
 * Heavy quality checks run sequentially inside a shared slot to prevent CPU contention.
 */
export async function runTaskVerification(input: {
  userId: string;
  projectId: string;
  executionId: string;
  taskId: string;
  planApproved: boolean;
  signal?: AbortSignal;
}): Promise<{
  overallStatus: AgentVerificationStatus;
  verifications: VerificationDTO[];
}> {
  const metadata = await inspectProjectVerificationMetadata(input.projectId);
  const discovered = discoverVerificationChecks(metadata);

  if (discovered.length === 0) {
    const row = await prisma.agentVerification.create({
      data: {
        executionId: input.executionId,
        taskId: input.taskId,
        checkType: "discovery",
        command: "none",
        status: "NOT_AVAILABLE",
        summary: "No executable verification scripts or test suites were discovered for this project.",
        completedAt: new Date(),
      },
    });
    const dto = toVerificationDTO(row);
    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "verification.completed",
      payload: {
        verificationId: dto.id,
        status: "not_available",
        summary: dto.summary,
      },
    });
    return { overallStatus: "not_available", verifications: [dto] };
  }

  const results: VerificationDTO[] = [];
  let anyFailed = false;
  let anyPassed = false;

  for (const check of discovered) {
    if (input.signal?.aborted) break;

    // Only auto-run read-only checks; mutating checks require explicit plan approval
    if (check.requiresApproval && !input.planApproved) {
      const skippedRow = await prisma.agentVerification.create({
        data: {
          executionId: input.executionId,
          taskId: input.taskId,
          checkType: check.checkType,
          command: check.displayCommand,
          status: "SKIPPED",
          summary: `Verification "${check.displayCommand}" skipped because command approval is required.`,
          completedAt: new Date(),
        },
      });
      results.push(toVerificationDTO(skippedRow));
      continue;
    }

    const startedAt = new Date();
    const record = await prisma.agentVerification.create({
      data: {
        executionId: input.executionId,
        taskId: input.taskId,
        checkType: check.checkType,
        command: check.displayCommand,
        status: "RUNNING",
        startedAt,
      },
    });

    await emitExecutionEvent({
      executionId: input.executionId,
      taskId: input.taskId,
      type: "verification.started",
      payload: {
        verificationId: record.id,
        checkType: check.checkType,
        command: check.displayCommand,
      },
    });

    const timeoutLimits = getCommandTimeoutLimits(check.command, check.args);
    const timeoutMs = timeoutLimits.defaultMs;

    try {
      const outcome = await withVerificationSlot(input.signal, async () => {
        const prepared = await createValidatedExecution({
          userId: input.userId,
          projectId: input.projectId,
          command: check.command,
          args: check.args,
          timeoutMs,
        });

        // Safe: mutating verification checks only reached here if planApproved === true
        if (prepared.execution.requiresApproval && input.planApproved) {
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

        let exitCode: number | null = null;
        let stdout = "";
        let stderr = "";
        let execStatus = "failed";
        let errorMessage: string | null = null;
        let errorCode: string | null = null;

        for await (const evt of stream) {
          if (evt.type === "done") {
            exitCode = evt.execution.exitCode;
            stdout = evt.execution.stdout;
            stderr = evt.execution.stderr;
            execStatus = evt.execution.status;
            errorMessage = evt.execution.errorMessage;
            errorCode = evt.execution.errorCode;
          }
        }

        return {
          commandExecutionId: prepared.execution.id,
          exitCode,
          stdout,
          stderr,
          execStatus,
          errorMessage,
          errorCode,
        };
      });

      const {
        commandExecutionId,
        exitCode,
        stdout,
        stderr,
        execStatus,
        errorMessage,
        errorCode,
      } = outcome;

      const timedOut = execStatus === "timed_out" || errorCode === "TIMEOUT";
      const cancelled = execStatus === "cancelled" || errorCode === "CANCELLED";
      const passed = execStatus === "completed" && exitCode === 0;
      const terminationReason = timedOut
        ? "timeout"
        : cancelled
          ? "cancelled"
          : passed
            ? "completed"
            : "exit_code";
      const durationMs = Date.now() - startedAt.getTime();
      const safeOut = truncateAndScrubOutput(stdout, 16_000).value;
      const safeErr = truncateAndScrubOutput(stderr, 16_000).value;

      if (passed) anyPassed = true;
      else if (!cancelled) anyFailed = true;

      const summary = passed
        ? `${check.checkType} passed (exit 0) in ${durationMs}ms.`
        : timedOut
          ? `${check.checkType} timed out after ${durationMs}ms (limit: ${Math.round(timeoutMs / 1000)}s).`
          : cancelled
            ? `${check.checkType} was cancelled after ${durationMs}ms.`
            : `${check.checkType} failed (exit ${exitCode ?? "unknown"}) in ${durationMs}ms.`;

      const updated = await prisma.agentVerification.update({
        where: { id: record.id },
        data: {
          commandExecutionId,
          status: passed ? "PASSED" : cancelled ? "SKIPPED" : "FAILED",
          exitCode,
          stdout: safeOut,
          stderr: safeErr,
          durationMs,
          summary,
          errorMessage: passed
            ? null
            : timedOut
              ? errorMessage ?? summary
              : cancelled
                ? "Verification was cancelled."
                : errorMessage ?? (safeErr || "Check failed."),
          completedAt: new Date(),
        },
      });

      const dto = toVerificationDTO(updated);
      results.push(dto);

      await emitExecutionEvent({
        executionId: input.executionId,
        taskId: input.taskId,
        type: "verification.completed",
        payload: {
          verificationId: dto.id,
          checkType: dto.checkType,
          command: dto.command,
          status: dto.status,
          exitCode: dto.exitCode,
          durationMs: dto.durationMs,
          terminationReason,
          timeoutMs,
        },
      });
    } catch (err) {
      const durationMs = Date.now() - startedAt.getTime();
      const safeMsg = truncateAndScrubOutput(
        err instanceof Error ? err.message : "Verification could not be executed.",
        1000
      ).value;

      const updated = await prisma.agentVerification.update({
        where: { id: record.id },
        data: {
          status: "NOT_AVAILABLE",
          durationMs,
          summary: safeMsg,
          errorMessage: safeMsg,
          completedAt: new Date(),
        },
      });
      const dto = toVerificationDTO(updated);
      results.push(dto);

      await emitExecutionEvent({
        executionId: input.executionId,
        taskId: input.taskId,
        type: "verification.completed",
        payload: {
          verificationId: dto.id,
          checkType: dto.checkType,
          command: dto.command,
          status: "not_available",
          error: safeMsg,
        },
      });
    }
  }

  const overallStatus: AgentVerificationStatus = anyFailed
    ? "failed"
    : anyPassed
      ? "passed"
      : "not_available";

  return { overallStatus, verifications: results };
}
