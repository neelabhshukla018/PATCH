import "server-only";
import { prisma } from "@/lib/prisma";
import { loadOwnedProject } from "@/lib/projects/adapters/adapter-helpers";
import { getServerFileOperationAdapter } from "@/lib/agent/tools/adapters/file-operation-registry";
import {
  FileOperationError,
  type ApprovedPlanFileContext,
  type FileOperationCapabilities,
  type FileOperationResult,
  type FileReadData,
  type FileSearchMatch,
  type DirectoryListing,
} from "@/lib/agent/tools/types/file-operation-types";
import {
  assertMutationApproval,
  assertSourceSupportsOperation,
} from "@/lib/agent/tools/security/operation-guard";
import {
  assertFileOperationSecurity,
  getUtf8ByteLength,
} from "@/lib/agent/tools/security/file-security";
import { generateFileDiff } from "@/lib/agent/tools/diff/diff-generator";
import type { FileDiffResult } from "@/lib/agent/tools/diff/diff-types";
import { recordFileOperation } from "@/lib/agent/tools/history/change-history";
import { fromDbProjectSource } from "@/lib/projects/types";

/**
 * Validates optional Stage 4 approved plan / task linkage.
 * Approved plans remain strictly immutable — this only verifies ownership
 * and APPROVED status for auditability.
 */
async function verifyOptionalPlanLinkage(input: {
  userId: string;
  projectId: string;
  planId?: string;
  taskId?: string;
}): Promise<{ planId: string | null; taskId: string | null }> {
  if (!input.planId && !input.taskId) {
    return { planId: null, taskId: null };
  }

  if (!input.planId) {
    throw new FileOperationError(
      "INVALID_PLAN_CONTEXT",
      "A planId is required when associating a file operation with a taskId.",
      400
    );
  }

  const plan = await prisma.agentTaskPlan.findFirst({
    where: {
      id: input.planId,
      userId: input.userId,
      projectId: input.projectId,
    },
    select: { id: true, status: true },
  });

  if (!plan) {
    throw new FileOperationError(
      "INVALID_PLAN_CONTEXT",
      "Referenced task plan was not found for this project.",
      404
    );
  }

  if (plan.status !== "APPROVED") {
    throw new FileOperationError(
      "INVALID_PLAN_CONTEXT",
      "Only APPROVED Stage 4 plans can be linked to file modifications.",
      409
    );
  }

  if (input.taskId) {
    const task = await prisma.agentTask.findFirst({
      where: {
        id: input.taskId,
        planId: plan.id,
      },
      select: { id: true },
    });
    if (!task) {
      throw new FileOperationError(
        "INVALID_PLAN_CONTEXT",
        "Referenced task does not belong to the approved plan.",
        404
      );
    }
  }

  return { planId: plan.id, taskId: input.taskId ?? null };
}

export async function getApprovedPlanFileContext(input: {
  userId: string;
  projectId: string;
  planId: string;
}): Promise<ApprovedPlanFileContext> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);

  const plan = await prisma.agentTaskPlan.findFirst({
    where: {
      id: input.planId,
      userId: input.userId,
      projectId: input.projectId,
    },
    include: {
      tasks: {
        orderBy: [{ executionOrder: "asc" }, { taskKey: "asc" }],
      },
    },
  });

  if (!plan) {
    throw new FileOperationError("INVALID_PLAN_CONTEXT", "Task plan not found.", 404);
  }

  if (plan.status !== "APPROVED") {
    throw new FileOperationError(
      "INVALID_PLAN_CONTEXT",
      "Task plan must be APPROVED before preparing file operations.",
      409
    );
  }

  return {
    planId: plan.id,
    title: plan.title,
    version: plan.version,
    status: "approved",
    source: fromDbProjectSource(project.source),
    capabilities: adapter.getCapabilities(),
    tasks: plan.tasks.map((task) => ({
      id: task.id,
      taskKey: task.taskKey,
      title: task.title,
      description: task.description,
      status: task.status.toLowerCase(),
      riskLevel: task.riskLevel.toLowerCase(),
      fileReferences: Array.isArray(task.fileReferences)
        ? (task.fileReferences as Array<{ path: string; status: string; reason: string }>)
        : [],
    })),
  };
}

export async function getProjectFileCapabilities(
  userId: string,
  projectId: string
): Promise<FileOperationCapabilities> {
  const project = await loadOwnedProject(projectId, userId);
  return getServerFileOperationAdapter(project).getCapabilities();
}

export async function readProjectFileOp(input: {
  userId: string;
  projectId: string;
  path: string;
}): Promise<FileOperationResult<FileReadData>> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  return adapter.readFile(input.path);
}

export async function readProjectDirectoryOp(input: {
  userId: string;
  projectId: string;
  path?: string;
}): Promise<FileOperationResult<DirectoryListing>> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  return adapter.readDirectory(input.path ?? "");
}

export async function searchProjectFilesOp(input: {
  userId: string;
  projectId: string;
  query: string;
}): Promise<FileOperationResult<FileSearchMatch[]>> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  return adapter.searchFiles(input.query);
}

export async function previewProjectFileDiffOp(input: {
  userId: string;
  projectId: string;
  path: string;
  newPath?: string;
  operation: "create_file" | "edit_file" | "delete_file" | "rename_file";
  originalContent?: string;
  proposedContent?: string;
}): Promise<{
  diff: FileDiffResult;
  currentFingerprint: string | null;
  source: ReturnType<typeof fromDbProjectSource>;
}> {
  const project = await loadOwnedProject(input.projectId, input.userId);
  const source = fromDbProjectSource(project.source);
  const safePath = assertFileOperationSecurity(input.path, { entryType: "file" });
  const safeNewPath = input.newPath
    ? assertFileOperationSecurity(input.newPath, { entryType: "file" })
    : undefined;

  let originalContent = input.originalContent ?? "";
  let currentFingerprint: string | null = null;

  if (source !== "local" && input.operation !== "create_file") {
    const adapter = getServerFileOperationAdapter(project);
    const readRes = await adapter.readFile(safePath);
    if (readRes.success && readRes.data) {
      currentFingerprint = readRes.data.fingerprint;
      if (input.originalContent === undefined) {
        originalContent = readRes.data.content;
      }
    }
  }

  const diff = generateFileDiff({
    path: safePath,
    newPath: safeNewPath,
    operation: input.operation,
    originalContent,
    proposedContent: input.proposedContent ?? originalContent,
  });

  return { diff, currentFingerprint, source };
}

export async function createProjectFileOp(input: {
  userId: string;
  projectId: string;
  path: string;
  content: string;
  type: "file" | "dir";
  confirmMutation: boolean;
  summary?: string;
  planId?: string;
  taskId?: string;
}): Promise<FileOperationResult<FileReadData | { createdPath: string }>> {
  const opName = input.type === "dir" ? "create_directory" : "create_file";
  assertMutationApproval({ operation: opName, confirmMutation: input.confirmMutation });

  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  assertSourceSupportsOperation(adapter.getCapabilities(), opName);

  const linkage = await verifyOptionalPlanLinkage(input);

  const result =
    input.type === "dir"
      ? await adapter.createDirectory(input.path)
      : await adapter.createFile(input.path, input.content);

  const diffStats =
    input.type === "file" && result.success
      ? generateFileDiff({
          path: result.path,
          operation: "create_file",
          proposedContent: input.content,
        }).stats
      : null;

  const history = await recordFileOperation({
    projectId: project.id,
    userId: input.userId,
    source: project.source,
    planId: linkage.planId,
    taskId: linkage.taskId,
    operation: opName,
    status: result.success ? "applied" : "failed",
    path: result.path,
    summary: input.summary ?? `Created ${input.type} "${result.path}".`,
    previousFingerprint: null,
    newFingerprint: result.currentVersion ?? null,
    newSize: input.type === "file" ? getUtf8ByteLength(input.content) : null,
    newContent: input.type === "file" ? input.content : null,
    diffStats,
    errorCode: result.error?.code ?? null,
    errorMessage: result.error?.message ?? null,
  });

  return { ...result, operationId: history.id };
}

export async function editProjectFileOp(input: {
  userId: string;
  projectId: string;
  path: string;
  content: string;
  expectedFingerprint?: string | null;
  confirmMutation: boolean;
  summary?: string;
  planId?: string;
  taskId?: string;
}): Promise<FileOperationResult<FileReadData>> {
  assertMutationApproval({
    operation: "edit_file",
    confirmMutation: input.confirmMutation,
  });

  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  assertSourceSupportsOperation(adapter.getCapabilities(), "edit_file");

  const linkage = await verifyOptionalPlanLinkage(input);

  // Capture previous content for diff stats and recoverable rollback backup
  const prevRead = await adapter.readFile(input.path);
  const previousContent = prevRead.success && prevRead.data ? prevRead.data.content : null;
  const previousSize = prevRead.success && prevRead.data ? prevRead.data.size : null;

  const result = await adapter.editFile(input.path, input.content, {
    expectedFingerprint: input.expectedFingerprint,
  });

  const diffStats = result.success
    ? generateFileDiff({
        path: result.path,
        operation: "edit_file",
        originalContent: previousContent ?? "",
        proposedContent: input.content,
      }).stats
    : null;

  const status = result.success
    ? "applied"
    : result.error?.code === "VERSION_CONFLICT"
      ? "conflict"
      : "failed";

  const history = await recordFileOperation({
    projectId: project.id,
    userId: input.userId,
    source: project.source,
    planId: linkage.planId,
    taskId: linkage.taskId,
    operation: "edit_file",
    status,
    path: result.path,
    summary: input.summary ?? `Edited "${result.path}".`,
    previousFingerprint: result.previousVersion ?? null,
    newFingerprint: result.currentVersion ?? null,
    previousSize,
    newSize: getUtf8ByteLength(input.content),
    previousContent,
    newContent: input.content,
    diffStats,
    errorCode: result.error?.code ?? null,
    errorMessage: result.error?.message ?? null,
  });

  return { ...result, operationId: history.id };
}

export async function deleteProjectFileOp(input: {
  userId: string;
  projectId: string;
  path: string;
  type: "file" | "dir";
  expectedFingerprint?: string | null;
  confirmMutation: boolean;
  confirmDestructive: boolean;
  summary?: string;
  planId?: string;
  taskId?: string;
}): Promise<
  FileOperationResult<{
    deletedPath: string;
    previousContent?: string;
    previousSize?: number;
  }>
> {
  assertMutationApproval({
    operation: "delete_file",
    confirmMutation: input.confirmMutation,
    confirmDestructive: input.confirmDestructive,
  });

  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  assertSourceSupportsOperation(adapter.getCapabilities(), "delete_file");

  const linkage = await verifyOptionalPlanLinkage(input);

  const result = await adapter.deleteFile(input.path, {
    type: input.type,
    expectedFingerprint: input.expectedFingerprint,
  });

  const prevContent = result.data?.previousContent ?? null;
  const diffStats =
    result.success && input.type === "file" && prevContent !== null
      ? generateFileDiff({
          path: result.path,
          operation: "delete_file",
          originalContent: prevContent,
        }).stats
      : null;

  const status = result.success
    ? "applied"
    : result.error?.code === "VERSION_CONFLICT"
      ? "conflict"
      : "failed";

  const history = await recordFileOperation({
    projectId: project.id,
    userId: input.userId,
    source: project.source,
    planId: linkage.planId,
    taskId: linkage.taskId,
    operation: "delete_file",
    status,
    path: result.path,
    summary: input.summary ?? `Deleted ${input.type} "${result.path}".`,
    previousFingerprint: result.previousVersion ?? null,
    newFingerprint: null,
    previousSize: result.data?.previousSize ?? null,
    previousContent: prevContent,
    diffStats,
    errorCode: result.error?.code ?? null,
    errorMessage: result.error?.message ?? null,
  });

  return {
    ...result,
    operationId: history.id,
    data: result.data ? { deletedPath: result.data.deletedPath } : undefined,
  };
}

export async function renameProjectFileOp(input: {
  userId: string;
  projectId: string;
  oldPath: string;
  newPath: string;
  type: "file" | "dir";
  expectedFingerprint?: string | null;
  confirmMutation: boolean;
  summary?: string;
  planId?: string;
  taskId?: string;
}): Promise<FileOperationResult<{ oldPath: string; newPath: string }>> {
  const opName = input.type === "dir" ? "rename_directory" : "rename_file";
  assertMutationApproval({ operation: opName, confirmMutation: input.confirmMutation });

  const project = await loadOwnedProject(input.projectId, input.userId);
  const adapter = getServerFileOperationAdapter(project);
  assertSourceSupportsOperation(adapter.getCapabilities(), opName);

  const linkage = await verifyOptionalPlanLinkage(input);

  const result = await adapter.renameFile(input.oldPath, input.newPath, {
    type: input.type,
    expectedFingerprint: input.expectedFingerprint,
  });

  const status = result.success
    ? "applied"
    : result.error?.code === "VERSION_CONFLICT"
      ? "conflict"
      : "failed";

  const history = await recordFileOperation({
    projectId: project.id,
    userId: input.userId,
    source: project.source,
    planId: linkage.planId,
    taskId: linkage.taskId,
    operation: opName,
    status,
    path: result.path,
    newPath: result.newPath ?? input.newPath,
    summary: input.summary ?? `Renamed "${result.path}" to "${result.newPath ?? input.newPath}".`,
    previousFingerprint: result.previousVersion ?? null,
    newFingerprint: result.currentVersion ?? null,
    diffStats: result.success
      ? {
          addedLines: 0,
          removedLines: 0,
          modifiedLines: 0,
          hunkCount: 0,
          isRename: true,
        }
      : null,
    errorCode: result.error?.code ?? null,
    errorMessage: result.error?.message ?? null,
  });

  return { ...result, operationId: history.id };
}
