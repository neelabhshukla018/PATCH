import "server-only";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { fromDbProjectSource, toDbProjectSource } from "@/lib/projects/types";
import { validateProjectOwnership } from "@/lib/projects/project-service";
import { evaluateCommandPolicy } from "@/lib/agent/execution/command-policy";
import { getExecutionProviderForSource } from "@/lib/agent/execution/provider-registry";
import type { ExecutionProjectContext } from "@/lib/agent/execution/execution-provider";
import { resolveWorkspaceCwd } from "@/lib/agent/execution/workspace-materializer";
import {
  getPythonDependencyCachePaths,
  inspectPackageManifest,
  inspectPythonManifest,
  promotePythonVenvToCache,
  saveWorkspaceNodeModulesToCache,
  verifyWorkspaceDependencies,
} from "@/lib/agent/execution/dependency-manager";
import {
  createNpmOutputProgressParser,
  createPipOutputProgressParser,
} from "@/lib/agent/execution/execution-progress";
import {
  cancelActiveExecution,
  getActiveExecutionCountForUser,
  isExecutionActive,
  runManagedProcess,
} from "@/lib/agent/execution/process-manager";
import { appendAgentMessage } from "@/lib/agent/conversations/conversation-service";
import {
  createExecutionRecord,
  finalizeExecutionRecord,
  getOwnedExecutionById,
  listProjectExecutions,
  markExecutionCancelled,
  markExecutionRunning,
  recordExecutionApproval,
} from "@/lib/agent/execution/execution-history";
import {
  ExecutionError,
  MAX_CONCURRENT_EXECUTIONS_PER_USER,
  isDependencyInstallCommand,
  isNodeDependencyInstallCommand,
  isPythonDependencyInstallCommand,
  type CommandExecutionDetailDTO,
  type CommandExecutionStatus,
  type ExecutionCapabilities,
  type ExecutionEnvironmentInfo,
  type ExecutionProgressStage,
  type ExecutionStreamEvent,
} from "@/lib/agent/execution/execution-types";

async function buildExecutionContext(
  userId: string,
  projectId: string
): Promise<ExecutionProjectContext> {
  const project = await validateProjectOwnership(userId, projectId);
  const source = fromDbProjectSource(project.source);

  const treeNodes = Array.isArray(project.fileTree)
    ? (project.fileTree as Array<{ type?: string }>)
    : [];
  const treeFileCount = treeNodes.filter((n) => n?.type === "file").length;

  return {
    id: project.id,
    userId: project.userId,
    source,
    name: project.name,
    packageManager: project.packageManager,
    framework: project.framework,
    primaryLanguage: project.primaryLanguage,
    selectedBranch: project.selectedBranch,
    defaultBranch: project.defaultBranch,
    treeFileCount,
    loadMaterializableFiles:
      source === "created"
        ? async () => {
            const rows = await prisma.projectFile.findMany({
              where: { projectId: project.id },
              select: { path: true, content: true, size: true },
              orderBy: { path: "asc" },
            });
            return rows;
          }
        : undefined,
  };
}

/**
 * Validates optional conversation/plan/task linkage so executions can only be
 * associated with resources owned by the same user and project.
 */
async function validateLinkage(input: {
  userId: string;
  projectId: string;
  conversationId?: string;
  planId?: string;
  taskId?: string;
}): Promise<{
  conversationId: string | null;
  planId: string | null;
  taskId: string | null;
}> {
  let conversationId: string | null = null;
  let planId: string | null = null;
  let taskId: string | null = null;

  if (input.conversationId) {
    const conv = await prisma.agentConversation.findFirst({
      where: {
        id: input.conversationId,
        projectId: input.projectId,
        userId: input.userId,
      },
      select: { id: true },
    });
    if (!conv) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced conversation was not found for this project.",
        404
      );
    }
    conversationId = conv.id;
  }

  if (input.planId) {
    const plan = await prisma.agentTaskPlan.findFirst({
      where: {
        id: input.planId,
        projectId: input.projectId,
        userId: input.userId,
      },
      select: { id: true },
    });
    if (!plan) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task plan was not found for this project.",
        404
      );
    }
    planId = plan.id;
  }

  if (input.taskId) {
    const task = await prisma.agentTask.findFirst({
      where: {
        id: input.taskId,
        plan: {
          projectId: input.projectId,
          userId: input.userId,
        },
      },
      select: { id: true, planId: true },
    });
    if (!task) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task was not found for this project.",
        404
      );
    }
    if (planId && task.planId !== planId) {
      throw new ExecutionError(
        "COMMAND_INVALID",
        "Referenced task does not belong to the specified plan.",
        400
      );
    }
    taskId = task.id;
    planId = task.planId;
  }

  return { conversationId, planId, taskId };
}

/**
 * Updates an associated Stage 4 AgentTask accurately after command execution finishes.
 * - Failed / timed_out -> marks task FAILED with safe error metadata.
 * - Cancelled -> never marks task COMPLETED.
 * - Completed (exit 0) -> records latestExecution metadata without auto-executing other tasks.
 */
async function syncLinkedTaskAfterExecution(
  execution: CommandExecutionDetailDTO
): Promise<void> {
  if (!execution.taskId) return;
  try {
    const existing = await prisma.agentTask.findUnique({
      where: { id: execution.taskId },
      select: { id: true, status: true, metadata: true },
    });
    if (!existing) return;

    const existingMeta =
      existing.metadata && typeof existing.metadata === "object"
        ? (existing.metadata as Record<string, unknown>)
        : {};

    const latestExecution = {
      executionId: execution.id,
      displayCommand: execution.displayCommand,
      status: execution.status,
      exitCode: execution.exitCode,
      durationMs: execution.durationMs,
      completedAt: execution.completedAt,
    };

    const nextStatus =
      execution.status === "failed" || execution.status === "timed_out"
        ? "FAILED"
        : existing.status;

    await prisma.agentTask.update({
      where: { id: execution.taskId },
      data: {
        status: nextStatus,
        metadata: {
          ...existingMeta,
          latestExecution,
        },
      },
    });
  } catch (err) {
    console.error(
      "[execution] Failed to sync linked task metadata:",
      err instanceof Error ? err.message : "unknown error"
    );
  }
}

export async function getProjectExecutionCapabilities(
  userId: string,
  projectId: string
): Promise<ExecutionCapabilities> {
  const ctx = await buildExecutionContext(userId, projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  return provider.getCapabilities(ctx);
}

export async function getProjectExecutionEnvironment(
  userId: string,
  projectId: string
): Promise<ExecutionEnvironmentInfo> {
  const ctx = await buildExecutionContext(userId, projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  return provider.detectEnvironment(ctx);
}

export async function getProjectExecutionHistory(input: {
  userId: string;
  projectId: string;
  limit?: number;
  offset?: number;
  conversationId?: string;
  planId?: string;
  taskId?: string;
  status?: CommandExecutionStatus;
}) {
  await validateProjectOwnership(input.userId, input.projectId);
  return listProjectExecutions(input);
}

export async function getProjectExecutionDetail(
  userId: string,
  projectId: string,
  executionId: string
): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(userId, projectId);
  const exec = await getOwnedExecutionById(userId, projectId, executionId);
  if (!exec) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }
  // Honestly detect stale RUNNING records after a server restart
  if (exec.status === "running" && !isExecutionActive(exec.id)) {
    const startedMs = exec.startedAt ? new Date(exec.startedAt).getTime() : Date.now();
    // Grace window (10s) so an execution transitioning from DB RUNNING -> spawn isn't misclassified
    if (Date.now() - startedMs > 10_000) {
      return finalizeExecutionRecord({
        executionId: exec.id,
        status: "failed",
        exitCode: null,
        signal: null,
        stdout: exec.stdout,
        stderr: exec.stderr,
        stdoutTruncated: exec.stdoutTruncated,
        stderrTruncated: exec.stderrTruncated,
        durationMs: Math.max(0, Date.now() - startedMs),
        errorCode: "EXECUTION_INTERRUPTED",
        errorMessage:
          "Execution was interrupted before completion (for example, due to a server restart). Please retry.",
        metadata: {
          ...(exec.metadata ?? {}),
          interrupted: true,
        },
      });
    }
  }
  return exec;
}

/**
 * Validates and creates a CommandExecution record.
 * - Rejects unsupported project sources (LOCAL without bridge, GITHUB read-only).
 * - Blocks dangerous commands permanently (never asks approval for them).
 * - Places mutating commands into `awaiting_approval` regardless of any client flags.
 * - Places permitted read-only commands into `queued` ready for immediate execution.
 */
export async function createValidatedExecution(input: {
  userId: string;
  projectId: string;
  command: string;
  args: string[];
  workingDirectory?: string;
  timeoutMs?: number;
  conversationId?: string;
  planId?: string;
  taskId?: string;
}): Promise<{
  execution: CommandExecutionDetailDTO;
  canRunImmediately: boolean;
}> {
  const ctx = await buildExecutionContext(input.userId, input.projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  const capabilities = await provider.getCapabilities(ctx);

  if (!capabilities.supported) {
    throw new ExecutionError(
      capabilities.requiresBridge ? "BRIDGE_REQUIRED" : "EXECUTION_NOT_SUPPORTED",
      capabilities.blockedReason ||
        "Command execution is not supported for this project source.",
      501
    );
  }

  const links = await validateLinkage({
    userId: input.userId,
    projectId: input.projectId,
    conversationId: input.conversationId,
    planId: input.planId,
    taskId: input.taskId,
  });

  const decision = evaluateCommandPolicy({
    command: input.command,
    args: input.args,
    workingDirectory: input.workingDirectory,
    timeoutMs: input.timeoutMs,
  });

  if (!decision.allowed) {
    const blockedRecord = await createExecutionRecord({
      projectId: ctx.id,
      userId: ctx.userId,
      source: toDbProjectSource(ctx.source),
      provider: provider.id,
      conversationId: links.conversationId,
      planId: links.planId,
      taskId: links.taskId,
      command: decision.normalizedCommand,
      args: decision.normalizedArgs,
      displayCommand: decision.displayCommand,
      workingDirectory: decision.normalizedWorkingDirectory,
      riskLevel: "dangerous",
      status: "blocked",
      requiresApproval: false,
      timeoutMs: decision.timeoutMs,
      errorCode: decision.code ?? "COMMAND_BLOCKED",
      errorMessage: decision.reason ?? "Command blocked by PATCH security policy.",
    });

    throw new ExecutionError(
      decision.code ?? "COMMAND_BLOCKED",
      decision.reason ?? "Command blocked by PATCH security policy.",
      403,
      { executionId: blockedRecord.id }
    );
  }

  const needsApproval = decision.requiresApproval;
  const record = await createExecutionRecord({
    projectId: ctx.id,
    userId: ctx.userId,
    source: toDbProjectSource(ctx.source),
    provider: provider.id,
    conversationId: links.conversationId,
    planId: links.planId,
    taskId: links.taskId,
    command: decision.normalizedCommand,
    args: decision.normalizedArgs,
    displayCommand: decision.displayCommand,
    workingDirectory: decision.normalizedWorkingDirectory,
    riskLevel: decision.riskLevel,
    status: needsApproval ? "awaiting_approval" : "queued",
    requiresApproval: needsApproval,
    timeoutMs: decision.timeoutMs,
  });

  return {
    execution: record,
    canRunImmediately: !needsApproval,
  };
}

/**
 * Runs a queued or server-approved execution while streaming real stdout/stderr events.
 * Always cleans up the isolated temp workspace in a `finally` block.
 */
export async function* executePreparedCommandStream(input: {
  userId: string;
  projectId: string;
  executionId: string;
  signal?: AbortSignal;
}): AsyncGenerator<ExecutionStreamEvent, CommandExecutionDetailDTO, unknown> {
  const ctx = await buildExecutionContext(input.userId, input.projectId);
  const provider = getExecutionProviderForSource(ctx.source);
  const execution = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );

  if (!execution) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }

  if (execution.requiresApproval && !execution.approvedAt) {
    throw new ExecutionError(
      "APPROVAL_REQUIRED",
      "This command requires explicit server-side approval before running.",
      403
    );
  }

  if (execution.status !== "queued" && execution.status !== "awaiting_approval") {
    throw new ExecutionError(
      "EXECUTION_ALREADY_FINISHED",
      `Execution cannot run from status "${execution.status}".`,
      409
    );
  }

  if (getActiveExecutionCountForUser(input.userId) >= MAX_CONCURRENT_EXECUTIONS_PER_USER) {
    throw new ExecutionError(
      "CONCURRENCY_LIMIT_EXCEEDED",
      `Too many concurrent executions running (max ${MAX_CONCURRENT_EXECUTIONS_PER_USER}). Stop or wait for an existing command.`,
      429
    );
  }

  // Re-validate command policy before spawning (defense in depth)
  const decision = evaluateCommandPolicy({
    command: execution.command,
    args: execution.arguments,
    workingDirectory: execution.workingDirectory,
    timeoutMs: execution.timeoutMs,
  });
  if (!decision.allowed) {
    const blocked = await finalizeExecutionRecord({
      executionId: execution.id,
      status: "blocked",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: "",
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 0,
      errorCode: decision.code ?? "COMMAND_BLOCKED",
      errorMessage: decision.reason ?? "Command blocked by security policy.",
    });
    yield { type: "done", execution: blocked };
    return blocked;
  }

  const running = await markExecutionRunning(execution.id);
  yield { type: "meta", execution: running };
  yield {
    type: "status",
    executionId: execution.id,
    status: "running",
    message: "Preparing isolated workspace…",
  };

  let workspace: Awaited<ReturnType<typeof provider.prepareWorkspace>> | null = null;
  const queuedEvents: ExecutionStreamEvent[] = [];
  let notifyWaiter: (() => void) | null = null;
  let finished = false;

  const pushEvent = (evt: ExecutionStreamEvent) => {
    queuedEvents.push(evt);
    notifyWaiter?.();
    notifyWaiter = null;
  };

  let result: Awaited<ReturnType<typeof runManagedProcess>>;
  let isPackageInstallCommand = false;
  let isPythonInstall = false;
  let cacheSaved = false;
  let verifiedCount = 0;
  let effectiveArgs = decision.normalizedArgs;
  let pythonStagingRoot: string | null = null;

  const progressEvent = (
    stage: ExecutionProgressStage,
    label: string,
    detail?: string
  ): ExecutionStreamEvent => ({
    type: "progress",
    executionId: execution.id,
    stage,
    label,
    detail,
    timestamp: new Date().toISOString(),
  });

  try {
    workspace = await provider.prepareWorkspace(ctx);
    const resolvedCwd = await resolveWorkspaceCwd(
      workspace.rootDir,
      decision.normalizedWorkingDirectory
    );

    const cmd = decision.normalizedCommand;
    const firstArg = (decision.normalizedArgs[0] ?? "").toLowerCase();
    const isVersionCheck =
      decision.normalizedArgs.length === 1 &&
      (firstArg === "--version" || firstArg === "-v");
    const isNodeInstall = isNodeDependencyInstallCommand(cmd, decision.normalizedArgs);
    isPythonInstall = isPythonDependencyInstallCommand(cmd, decision.normalizedArgs);
    isPackageInstallCommand = isDependencyInstallCommand(cmd, decision.normalizedArgs);

    const isPythonTestCommand =
      (cmd === "pytest") ||
      ((cmd === "python" || cmd === "python3") &&
        firstArg === "-m" &&
        ((decision.normalizedArgs[1] ?? "").toLowerCase() === "pytest" ||
          (decision.normalizedArgs[1] ?? "").toLowerCase() === "unittest"));

    const needsPackageJson =
      !isVersionCheck &&
      (cmd === "npm" ||
        cmd === "pnpm" ||
        cmd === "yarn" ||
        isNodeInstall);

    const needsDependencies =
      !isVersionCheck &&
      !isNodeInstall &&
      ((cmd === "npm" &&
        (firstArg === "run" || firstArg === "run-script" || firstArg === "test" || firstArg === "t")) ||
        cmd === "tsc" ||
        cmd === "eslint");

    if (isPythonInstall) {
      if (!workspace.hasPythonManifest) {
        throw new ExecutionError(
          "INVALID_PYTHON_MANIFEST",
          `No Python dependency manifest (pyproject.toml or requirements.txt) was found in the materialized workspace (${workspace.fileCount} files materialized).`,
          422
        );
      }
      if (workspace.pythonManifestValid === false) {
        throw new ExecutionError(
          "INVALID_PYTHON_MANIFEST",
          workspace.pythonManifestError ||
            "Python dependency manifest could not be parsed.",
          422
        );
      }
      if (!workspace.pythonDependencyCacheKey) {
        throw new ExecutionError(
          "DEPENDENCY_INSTALL_FAILED",
          "Unable to compute a Python dependency cache key for this project.",
          422
        );
      }
    }

    if (
      isPythonTestCommand &&
      workspace.hasPythonManifest &&
      (workspace.pythonDependenciesDeclared ?? 0) > 0 &&
      !workspace.pythonHasVenv
    ) {
      const hintCmd = workspace.pythonInstallArgs
        ? `python ${workspace.pythonInstallArgs.join(" ")}`
        : 'python -m pip install -e ".[dev]"';
      throw new ExecutionError(
        "DEPENDENCIES_NOT_INSTALLED",
        `Python dependencies are not installed in the isolated execution cache (${workspace.pythonDependenciesDeclared} declared in ${workspace.pythonManifestType ?? "manifest"}). Approve and run "${hintCmd}" first before running "${decision.displayCommand}".`,
        422
      );
    }

    if (needsPackageJson) {
      if (workspace.fileCount === 0 && (ctx.treeFileCount ?? 0) > 0) {
        throw new ExecutionError(
          "PROJECT_NOT_INITIALIZED",
          `Project is not initialized in database storage (${ctx.treeFileCount} entries exist in the file tree, but 0 files were persisted to ProjectFile). Re-create the project or save its files before running "${decision.displayCommand}".`,
          422
        );
      }
      if (!workspace.hasPackageJson) {
        throw new ExecutionError(
          "MISSING_PACKAGE_JSON",
          `package.json was not found in the materialized workspace (${workspace.fileCount} files materialized). Initialize the project or create a valid package.json before running "${decision.displayCommand}".`,
          422
        );
      }
      if (workspace.packageJsonValid === false) {
        throw new ExecutionError(
          "INVALID_PACKAGE_JSON",
          workspace.packageJsonError ||
            "package.json in this project contains invalid JSON.",
          422
        );
      }
      if (
        isNodeInstall &&
        workspace.packageManager &&
        workspace.packageManager !== "npm"
      ) {
        throw new ExecutionError(
          "UNSUPPORTED_PACKAGE_MANAGER",
          `Project uses ${workspace.packageManager}, which is not currently supported for isolated dependency installation. Only npm is supported.`,
          422
        );
      }
      if (isNodeInstall && firstArg === "ci" && !workspace.hasLockfile) {
        throw new ExecutionError(
          "MISSING_PACKAGE_JSON",
          "Cannot run `npm ci` without a package-lock.json file. Run `npm install` instead.",
          422
        );
      }
      if (
        cmd === "npm" &&
        (firstArg === "run" || firstArg === "run-script") &&
        decision.normalizedArgs[1]
      ) {
        const scriptName = decision.normalizedArgs[1];
        const scripts = workspace.packageJsonScripts ?? [];
        if (!scripts.includes(scriptName)) {
          const availableMsg =
            scripts.length > 0
              ? ` Available scripts: ${scripts.join(", ")}.`
              : " No scripts are defined in package.json.";
          throw new ExecutionError(
            "MISSING_SCRIPT",
            `Script "${scriptName}" is not defined in package.json.${availableMsg}`,
            422
          );
        }
      }
    }

    if (
      needsDependencies &&
      (workspace.dependenciesDeclared ?? 0) > 0 &&
      !workspace.hasNodeModules
    ) {
      throw new ExecutionError(
        "DEPENDENCIES_NOT_INSTALLED",
        `Dependencies are not installed in the isolated execution cache (${workspace.dependenciesDeclared} declared in package.json). Approve and run "npm install" first before running "${decision.displayCommand}".`,
        422
      );
    }

    if (isPythonInstall && workspace.pythonDependencyCacheKey) {
      const cacheKey = workspace.pythonDependencyCacheKey;
      const cachePaths = await getPythonDependencyCachePaths(cacheKey);
      pythonStagingRoot = path.join(
        cachePaths.cacheDir,
        `.staging-${crypto.randomUUID()}`
      );
      const stagingVenvDir = path.join(pythonStagingRoot, "venv");
      await fs.mkdir(pythonStagingRoot, { recursive: true, mode: 0o700 });

      yield progressEvent(
        "manifest_validated",
        "Python dependency manifest validated.",
        workspace.pythonDependenciesDeclared
          ? `${workspace.pythonDependenciesDeclared} declared ${workspace.pythonDependenciesDeclared === 1 ? "dependency" : "dependencies"}`
          : undefined
      );
      yield progressEvent(
        "workspace_prepared",
        "Isolated temporary workspace prepared.",
        `${workspace.fileCount} files materialized`
      );
      yield {
        type: "status",
        executionId: execution.id,
        status: "running",
        message: "Creating isolated Python virtual environment…",
      };
      yield progressEvent(
        "installing",
        "Creating isolated Python virtual environment…",
        "python -m venv"
      );

      // Step 1: Create the isolated venv using host Python (never installs globally)
      const venvResult = await runManagedProcess({
        executionId: `${execution.id}:venv`,
        userId: input.userId,
        command: cmd,
        args: ["-m", "venv", stagingVenvDir],
        cwd: resolvedCwd,
        workspaceRoot: workspace.rootDir,
        timeoutMs: Math.min(decision.timeoutMs, 120_000),
        signal: input.signal,
        onStdout: (chunk, truncated) => {
          pushEvent({ type: "stdout", executionId: execution.id, chunk, truncated });
        },
        onStderr: (chunk, truncated) => {
          pushEvent({ type: "stderr", executionId: execution.id, chunk, truncated });
        },
      });

      while (queuedEvents.length > 0) {
        yield queuedEvents.shift()!;
      }

      if (venvResult.status !== "completed") {
        result = {
          ...venvResult,
          errorCode:
            venvResult.status === "cancelled" || venvResult.status === "timed_out"
              ? venvResult.errorCode
              : "DEPENDENCY_INSTALL_FAILED",
          errorMessage:
            venvResult.errorMessage ||
            "Failed to create isolated Python virtual environment.",
        };
        yield progressEvent(
          result.status === "cancelled"
            ? "cancelled"
            : result.status === "timed_out"
              ? "timed_out"
              : "failed",
          "Failed to create isolated Python virtual environment.",
          result.errorMessage ?? undefined
        );
      } else {
        // Step 2: Install declared dependencies using the isolated venv's own pip
        yield {
          type: "status",
          executionId: execution.id,
          status: "running",
          message: "Installing Python dependencies into isolated virtual environment…",
        };
        const pipProgressParser = createPipOutputProgressParser((sig) => {
          pushEvent(progressEvent(sig.stage, sig.label, sig.detail));
        });

        const pipPromise = runManagedProcess({
          executionId: execution.id,
          userId: input.userId,
          command: "python",
          args: effectiveArgs,
          cwd: resolvedCwd,
          workspaceRoot: workspace.rootDir,
          pythonVenvDir: stagingVenvDir,
          timeoutMs: decision.timeoutMs,
          signal: input.signal,
          onStdout: (chunk, truncated) => {
            pushEvent({ type: "stdout", executionId: execution.id, chunk, truncated });
            pipProgressParser.push(chunk);
          },
          onStderr: (chunk, truncated) => {
            pushEvent({ type: "stderr", executionId: execution.id, chunk, truncated });
            pipProgressParser.push(chunk);
          },
        }).then((processResult) => {
          pipProgressParser.flush();
          finished = true;
          notifyWaiter?.();
          notifyWaiter = null;
          return processResult;
        });

        while (!finished || queuedEvents.length > 0) {
          if (queuedEvents.length > 0) {
            const next = queuedEvents.shift()!;
            yield next;
            continue;
          }
          await new Promise<void>((resolve) => {
            notifyWaiter = resolve;
          });
        }

        result = await pipPromise;

        if (result.status === "completed") {
          yield progressEvent(
            "verifying",
            "Verifying isolated Python virtual environment…"
          );

          const projectFiles = ctx.loadMaterializableFiles
            ? await ctx.loadMaterializableFiles()
            : [];
          const pyManifest = inspectPythonManifest(projectFiles);
          const allDeclared = [
            ...pyManifest.dependencies,
            ...pyManifest.devDependencies,
            ...pyManifest.requirementsDependencies,
          ];
          const declaresPytest = allDeclared.some((spec) =>
            /^pytest(\b|[<>=!~;\s\[])/i.test(spec.trim())
          );

          let verifyFailedReason: string | null = null;
          if (declaresPytest) {
            const checkRes = await runManagedProcess({
              executionId: `${execution.id}:verify-pytest`,
              userId: input.userId,
              command: "python",
              args: ["-m", "pytest", "--version"],
              cwd: resolvedCwd,
              workspaceRoot: workspace.rootDir,
              pythonVenvDir: stagingVenvDir,
              timeoutMs: 15_000,
            });
            if (checkRes.status !== "completed") {
              verifyFailedReason =
                "pytest was declared in the Python manifest, but `python -m pytest --version` failed inside the isolated virtual environment.";
            }
          }

          if (verifyFailedReason) {
            result = {
              ...result,
              status: "failed",
              errorCode: "DEPENDENCY_INSTALL_FAILED",
              errorMessage: verifyFailedReason,
              stderr: result.stderr
                ? `${result.stderr}\n${verifyFailedReason}`
                : verifyFailedReason,
            };
            yield progressEvent(
              "failed",
              "Python environment verification failed.",
              verifyFailedReason
            );
          } else {
            verifiedCount = pyManifest.declaredDependencyCount;
            yield progressEvent(
              "caching",
              "Saving verified Python virtual environment cache…"
            );
            cacheSaved = await promotePythonVenvToCache(
              stagingVenvDir,
              cacheKey,
              {
                pythonVersion: workspace.pythonVersion ?? null,
                extras: pyManifest.selectedExtras,
                installedBy: `python ${effectiveArgs.join(" ")}`,
                verifiedCount,
                manifestType: pyManifest.manifestType,
              }
            );
            if (cacheSaved) {
              yield progressEvent(
                "completed",
                "Python dependencies installed, verified, and cached.",
                `${verifiedCount} declared ${verifiedCount === 1 ? "dependency" : "dependencies"} verified`
              );
            } else {
              yield progressEvent(
                "completed",
                "Python dependencies installed and verified (cache could not be saved).",
                `${verifiedCount} declared ${verifiedCount === 1 ? "dependency" : "dependencies"} verified`
              );
            }
          }
        } else if (result.status === "failed") {
          result = {
            ...result,
            errorCode: "DEPENDENCY_INSTALL_FAILED",
            errorMessage:
              result.errorMessage ||
              "Python dependency installation failed. Inspect stderr for details.",
          };
          yield progressEvent(
            "failed",
            "Python dependency installation failed.",
            result.errorMessage ?? undefined
          );
        } else if (result.status === "cancelled") {
          yield progressEvent(
            "cancelled",
            "Python dependency installation was cancelled."
          );
        } else if (result.status === "timed_out") {
          yield progressEvent(
            "timed_out",
            "Python dependency installation exceeded its configured timeout and was terminated.",
            result.errorMessage ?? undefined
          );
        }
      }
    } else {
      if (isNodeInstall) {
        yield progressEvent(
          "manifest_validated",
          "Project manifest validated.",
          workspace.dependenciesDeclared
            ? `${workspace.dependenciesDeclared} declared dependencies`
            : undefined
        );
        yield progressEvent(
          "workspace_prepared",
          "Isolated temporary workspace prepared.",
          `${workspace.fileCount} files materialized`
        );
        // Enforce safe install flags so arbitrary lifecycle scripts never run.
        effectiveArgs = [firstArg, "--ignore-scripts", "--no-audit", "--no-fund"];
        yield {
          type: "status",
          executionId: execution.id,
          status: "running",
          message: "Installing declared dependencies with --ignore-scripts…",
        };
        yield progressEvent(
          "installing",
          "Installing npm dependencies…",
          `npm ${effectiveArgs.join(" ")}`
        );
      }

      const npmProgressParser = isNodeInstall
        ? createNpmOutputProgressParser((signal) => {
            pushEvent(progressEvent(signal.stage, signal.label, signal.detail));
          })
        : null;

      const runPromise = runManagedProcess({
        executionId: execution.id,
        userId: input.userId,
        command: cmd,
        args: effectiveArgs,
        cwd: resolvedCwd,
        workspaceRoot: workspace.rootDir,
        pythonVenvDir:
          isPythonTestCommand && workspace.pythonHasVenv
            ? workspace.pythonVenvDir
            : undefined,
        timeoutMs: decision.timeoutMs,
        signal: input.signal,
        onStdout: (chunk, truncated) => {
          pushEvent({ type: "stdout", executionId: execution.id, chunk, truncated });
          npmProgressParser?.push(chunk);
        },
        onStderr: (chunk, truncated) => {
          pushEvent({ type: "stderr", executionId: execution.id, chunk, truncated });
          npmProgressParser?.push(chunk);
        },
      }).then((processResult) => {
        npmProgressParser?.flush();
        finished = true;
        notifyWaiter?.();
        notifyWaiter = null;
        return processResult;
      });

      while (!finished || queuedEvents.length > 0) {
        if (queuedEvents.length > 0) {
          const next = queuedEvents.shift()!;
          yield next;
          continue;
        }
        await new Promise<void>((resolve) => {
          notifyWaiter = resolve;
        });
      }

      result = await runPromise;

      if (isNodeInstall && result.status === "completed") {
        yield progressEvent("verifying", "Verifying installed dependencies…");

        const projectFiles = ctx.loadMaterializableFiles
          ? await ctx.loadMaterializableFiles()
          : [];
        const manifest = inspectPackageManifest(projectFiles);
        const verification = await verifyWorkspaceDependencies(
          workspace.rootDir,
          manifest
        );
        verifiedCount = verification.verifiedCount;

        if (!verification.ok) {
          const reason =
            verification.reason ||
            "Dependency verification failed after npm install completed.";
          result = {
            ...result,
            status: "failed",
            errorCode: "DEPENDENCY_INSTALL_FAILED",
            errorMessage: reason,
            stderr: result.stderr ? `${result.stderr}\n${reason}` : reason,
          };
          yield progressEvent("failed", "Dependency verification failed.", reason);
        } else if (workspace.dependencyCacheKey) {
          yield progressEvent("caching", "Saving verified dependency cache…");
          cacheSaved = await saveWorkspaceNodeModulesToCache(
            workspace.rootDir,
            workspace.dependencyCacheKey,
            {
              installedBy: `npm ${firstArg} --ignore-scripts`,
              lockfileUsed: Boolean(workspace.hasLockfile),
              verifiedCount: verification.verifiedCount,
            }
          );
          if (cacheSaved) {
            yield progressEvent(
              "completed",
              "Dependencies installed, verified, and cached.",
              `${verification.verifiedCount}/${verification.totalRequired} packages verified`
            );
          } else {
            yield progressEvent(
              "completed",
              "Dependencies installed and verified (cache could not be saved).",
              `${verification.verifiedCount}/${verification.totalRequired} packages verified`
            );
          }
        } else {
          yield progressEvent(
            "completed",
            "Dependencies installed and verified.",
            `${verification.verifiedCount}/${verification.totalRequired} packages verified`
          );
        }
      } else if (isNodeInstall && result.status === "failed") {
        result = {
          ...result,
          errorCode: "DEPENDENCY_INSTALL_FAILED",
          errorMessage:
            result.errorMessage ||
            "Dependency installation failed. Inspect stderr for details.",
        };
        yield progressEvent(
          "failed",
          "Dependency installation failed.",
          result.errorMessage ?? undefined
        );
      } else if (isNodeInstall && result.status === "cancelled") {
        yield progressEvent(
          "cancelled",
          "Dependency installation was cancelled."
        );
      } else if (isNodeInstall && result.status === "timed_out") {
        yield progressEvent(
          "timed_out",
          "Dependency installation exceeded its configured timeout and was terminated.",
          result.errorMessage ?? undefined
        );
      }
    }
  } catch (error) {
    const message =
      error instanceof ExecutionError
        ? error.message
        : "Unable to prepare isolated workspace or launch command.";
    const code = error instanceof ExecutionError ? error.code : "INTERNAL_ERROR";
    console.error(
      "[execution/stream] Workspace/process error:",
      error instanceof Error ? error.message : "unknown error"
    );

    const finalized = await finalizeExecutionRecord({
      executionId: execution.id,
      status: "failed",
      exitCode: null,
      signal: null,
      stdout: "",
      stderr: message,
      stdoutTruncated: false,
      stderrTruncated: false,
      durationMs: 0,
      errorCode: code,
      errorMessage: message,
      metadata: workspace
        ? {
            materializedFileCount: workspace.fileCount,
            materializedBytes: workspace.totalBytes,
            rootFileNames: workspace.rootFileNames ?? [],
            hasPackageJson: workspace.hasPackageJson ?? false,
            packageJsonValid: workspace.packageJsonValid ?? null,
            hasNodeModules: workspace.hasNodeModules ?? false,
            dependenciesDeclared: workspace.dependenciesDeclared ?? 0,
            writesPersisted: false,
          }
        : undefined,
    });
    await syncLinkedTaskAfterExecution(finalized);
    yield { type: "error", executionId: execution.id, code, message };
    yield { type: "done", execution: finalized };
    return finalized;
  } finally {
    if (pythonStagingRoot) {
      await fs.rm(pythonStagingRoot, { recursive: true, force: true }).catch(() => undefined);
    }
    if (workspace) {
      await workspace.cleanup();
    }
  }

  try {
    const finalized = await finalizeExecutionRecord({
      executionId: execution.id,
      status: result.status,
      exitCode: result.exitCode,
      signal: result.signal,
      stdout: result.stdout,
      stderr: result.stderr,
      stdoutTruncated: result.stdoutTruncated,
      stderrTruncated: result.stderrTruncated,
      durationMs: result.durationMs,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      metadata: {
        materializedFileCount: workspace.fileCount,
        materializedBytes: workspace.totalBytes,
        skippedSensitiveCount: workspace.skippedSensitiveCount,
        skippedLargeCount: workspace.skippedLargeCount,
        rootFileNames: workspace.rootFileNames ?? [],
        hasPackageJson: workspace.hasPackageJson ?? false,
        packageJsonValid: workspace.packageJsonValid ?? null,
        hasNodeModules: workspace.hasNodeModules ?? false,
        dependenciesDeclared: workspace.dependenciesDeclared ?? 0,
        dependencyCacheKey: workspace.dependencyCacheKey ?? null,
        hasPythonManifest: workspace.hasPythonManifest ?? false,
        pythonManifestType: workspace.pythonManifestType ?? null,
        pythonVersion: workspace.pythonVersion ?? null,
        pythonHasVenv: workspace.pythonHasVenv ?? false,
        pythonDependencyCacheKey: workspace.pythonDependencyCacheKey ?? null,
        runtime: isPythonInstall ? "python" : undefined,
        cacheSaved,
        dependenciesVerified: isPackageInstallCommand && result.status === "completed",
        verifiedPackageCount: verifiedCount,
        writesPersisted: false,
        ...(isPackageInstallCommand ? { effectiveArgs } : {}),
        ...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
      },
    });

    await syncLinkedTaskAfterExecution(finalized);

    // Persist final dependency installation result in conversation context when linked
    if (isPackageInstallCommand && finalized.conversationId) {
      try {
        const durationSec = finalized.durationMs
          ? `${(finalized.durationMs / 1000).toFixed(1)}s`
          : "unknown time";
        const summaryLines =
          finalized.status === "completed"
            ? [
                "✓ Project manifest validated.",
                "✓ Temporary workspace prepared.",
                `✓ Dependencies installed (${durationSec}).`,
                `✓ ${verifiedCount} declared package${verifiedCount === 1 ? "" : "s"} verified.`,
                cacheSaved
                  ? "✓ Dependency cache saved."
                  : "Note: Dependency cache could not be saved; next run may reinstall.",
                "",
                isPythonInstall
                  ? "Your Python project is ready to run `python -m pytest` from the isolated virtual environment."
                  : "Your project is ready for build and type checking.",
              ]
            : finalized.status === "cancelled"
              ? [
                  `Dependency installation was cancelled after ${durationSec}.`,
                  "No partial cache entry was saved.",
                ]
              : finalized.status === "timed_out"
                ? [
                    `Dependency installation timed out after ${durationSec} (limit: ${Math.round(finalized.timeoutMs / 1000)}s).`,
                    finalized.errorMessage ?? "",
                    "No partial cache entry was saved.",
                  ].filter(Boolean)
                : [
                    `Dependency installation failed (${durationSec}).`,
                    finalized.errorMessage ?? "Inspect the Terminal tab for full stderr details.",
                    "No partial cache entry was saved.",
                  ];

        await appendAgentMessage({
          conversationId: finalized.conversationId,
          role: "assistant",
          content: summaryLines.join("\n"),
          metadata: {
            warnings:
              finalized.status === "completed"
                ? []
                : [finalized.errorMessage ?? `Execution ended with status ${finalized.status}.`],
          },
        });
      } catch (convErr) {
        console.error(
          "[execution/stream] Failed to persist conversation summary:",
          convErr instanceof Error ? convErr.message : "unknown error"
        );
      }
    }

    yield { type: "done", execution: finalized };
    return finalized;
  } catch (persistError) {
    const persistMsg =
      persistError instanceof Error ? persistError.message : "unknown error";
    console.error(
      "[execution/stream] Failed to persist execution result:",
      persistMsg
    );
    const fallbackErrorMessage =
      result.errorMessage ??
      "Command finished, but its result could not be persisted to execution history.";
    const fallbackCode = result.errorCode ?? "PERSISTENCE_ERROR";

    try {
      const fallback = await finalizeExecutionRecord({
        executionId: execution.id,
        status: result.status === "completed" ? "completed" : "failed",
        exitCode: null,
        signal: null,
        stdout: result.stdout,
        stderr: result.stderr,
        stdoutTruncated: result.stdoutTruncated,
        stderrTruncated: result.stderrTruncated,
        durationMs: result.durationMs,
        errorCode: fallbackCode,
        errorMessage: fallbackErrorMessage,
      });
      await syncLinkedTaskAfterExecution(fallback);
      yield { type: "done", execution: fallback };
      return fallback;
    } catch {
      yield {
        type: "error",
        executionId: execution.id,
        code: "INTERNAL_ERROR",
        message: fallbackErrorMessage,
        status: 500,
      };
      throw new ExecutionError("INTERNAL_ERROR", fallbackErrorMessage, 500);
    }
  }
}

/**
 * Convenience non-streaming runner used by JSON API requests and agent tools.
 */
export async function executePreparedCommand(input: {
  userId: string;
  projectId: string;
  executionId: string;
  signal?: AbortSignal;
}): Promise<CommandExecutionDetailDTO> {
  let finalExecution: CommandExecutionDetailDTO | null = null;
  for await (const event of executePreparedCommandStream(input)) {
    if (event.type === "done") {
      finalExecution = event.execution;
    }
  }
  if (!finalExecution) {
    return getProjectExecutionDetail(
      input.userId,
      input.projectId,
      input.executionId
    );
  }
  return finalExecution;
}

/**
 * Records server-side approval for an `awaiting_approval` command.
 * Never trusts client-provided `approved: true` without verifying the DB row.
 */
export async function approveExecution(input: {
  userId: string;
  projectId: string;
  executionId: string;
}): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );
  if (!existing) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }
  if (existing.status !== "awaiting_approval") {
    throw new ExecutionError(
      "APPROVAL_INVALID",
      `Execution cannot be approved from status "${existing.status}".`,
      409
    );
  }
  try {
    return await recordExecutionApproval(existing.id, input.userId);
  } catch (error) {
    console.error(
      "[execution/approve] Failed to persist approval:",
      error instanceof Error ? error.message : "unknown error"
    );
    throw new ExecutionError(
      "INTERNAL_ERROR",
      "Unable to persist command approval in execution history.",
      500
    );
  }
}

/**
 * Cancels an active running process or cancels a queued/awaiting_approval command.
 */
export async function cancelExecution(input: {
  userId: string;
  projectId: string;
  executionId: string;
  reason?: string;
}): Promise<CommandExecutionDetailDTO> {
  await validateProjectOwnership(input.userId, input.projectId);
  const existing = await getOwnedExecutionById(
    input.userId,
    input.projectId,
    input.executionId
  );
  if (!existing) {
    throw new ExecutionError(
      "EXECUTION_NOT_FOUND",
      "Command execution record not found.",
      404
    );
  }

  if (existing.status === "queued" || existing.status === "awaiting_approval") {
    const cancelled = await markExecutionCancelled(
      existing.id,
      input.userId,
      input.reason
    );
    await syncLinkedTaskAfterExecution(cancelled);
    return cancelled;
  }

  if (existing.status === "running") {
    const signalled = cancelActiveExecution(existing.id, input.userId);
    if (!signalled) {
      const cancelled = await markExecutionCancelled(
        existing.id,
        input.userId,
        input.reason
      );
      await syncLinkedTaskAfterExecution(cancelled);
      return cancelled;
    }
    const cancelled = await markExecutionCancelled(
      existing.id,
      input.userId,
      input.reason
    );
    await syncLinkedTaskAfterExecution(cancelled);
    return cancelled;
  }

  throw new ExecutionError(
    "EXECUTION_NOT_CANCELLABLE",
    `Execution in status "${existing.status}" cannot be cancelled.`,
    409
  );
}
