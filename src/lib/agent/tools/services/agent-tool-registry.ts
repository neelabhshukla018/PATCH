import "server-only";
import { z } from "zod";
import {
  applyChangeSchema,
  createDirectorySchema,
  createFileSchema,
  deleteFileSchema,
  editFileSchema,
  generateDiffSchema,
  readFileSchema,
  renameFileSchema,
  rollbackSchema,
  searchFilesSchema,
} from "@/lib/agent/tools/types/file-operation-schema";
import type { FileOperationName } from "@/lib/agent/tools/types/file-operation-types";
import {
  createProjectFileOp,
  deleteProjectFileOp,
  editProjectFileOp,
  previewProjectFileDiffOp,
  readProjectDirectoryOp,
  readProjectFileOp,
  renameProjectFileOp,
  searchProjectFilesOp,
} from "@/lib/agent/tools/services/file-operation-service";
import { rollbackFileOperation } from "@/lib/agent/tools/history/rollback-service";

export interface AgentToolContext {
  userId: string;
  projectId: string;
}

export interface AgentToolDefinition {
  name: FileOperationName;
  description: string;
  mutating: boolean;
  destructive: boolean;
  requiresApproval: boolean;
  inputSchema: z.ZodTypeAny;
  execute(rawArgs: unknown, context: AgentToolContext): Promise<unknown>;
}

const readDirectorySchema = z.object({
  path: z.string().trim().max(500).optional(),
});

/**
 * Typed tool registry ready for Stage 3 context retrieval and future Stage 7
 * execution engines.
 *
 * Security invariants:
 * - Gemini or any LLM can NEVER execute mutating tools autonomously.
 * - Every input is validated by Zod before invocation.
 * - Mutating/destructive tools enforce explicit confirmation flags inside the
 *   service layer AND ownership/capability checks per project source.
 */
export const AGENT_FILE_TOOLS: Record<string, AgentToolDefinition> = {
  read_file: {
    name: "read_file",
    description: "Read the contents and SHA-256 version fingerprint of a project file.",
    mutating: false,
    destructive: false,
    requiresApproval: false,
    inputSchema: readFileSchema,
    execute: (rawArgs, ctx) => {
      const args = readFileSchema.parse(rawArgs);
      return readProjectFileOp({ ...ctx, path: args.path });
    },
  },
  search_files: {
    name: "search_files",
    description: "Search file paths and supported file contents inside the project.",
    mutating: false,
    destructive: false,
    requiresApproval: false,
    inputSchema: searchFilesSchema,
    execute: (rawArgs, ctx) => {
      const args = searchFilesSchema.parse(rawArgs);
      return searchProjectFilesOp({ ...ctx, query: args.query });
    },
  },
  read_directory: {
    name: "read_directory",
    description: "List directory structure for the project or a relative subdirectory.",
    mutating: false,
    destructive: false,
    requiresApproval: false,
    inputSchema: readDirectorySchema,
    execute: (rawArgs, ctx) => {
      const args = readDirectorySchema.parse(rawArgs);
      return readProjectDirectoryOp({ ...ctx, path: args.path });
    },
  },
  generate_diff: {
    name: "generate_diff",
    description: "Generate a unified diff and line statistics between original and proposed content.",
    mutating: false,
    destructive: false,
    requiresApproval: false,
    inputSchema: generateDiffSchema,
    execute: (rawArgs, ctx) => {
      const args = generateDiffSchema.parse(rawArgs);
      return previewProjectFileDiffOp({ ...ctx, ...args });
    },
  },
  create_file: {
    name: "create_file",
    description: "Create a new file in the project (requires explicit user approval).",
    mutating: true,
    destructive: false,
    requiresApproval: true,
    inputSchema: createFileSchema,
    execute: (rawArgs, ctx) => {
      const args = createFileSchema.parse(rawArgs);
      return createProjectFileOp({ ...ctx, ...args });
    },
  },
  edit_file: {
    name: "edit_file",
    description: "Modify an existing file with SHA-256 conflict checking (requires explicit approval).",
    mutating: true,
    destructive: false,
    requiresApproval: true,
    inputSchema: editFileSchema,
    execute: (rawArgs, ctx) => {
      const args = editFileSchema.parse(rawArgs);
      return editProjectFileOp({ ...ctx, ...args });
    },
  },
  delete_file: {
    name: "delete_file",
    description: "Delete a file or directory (requires explicit destructive confirmation).",
    mutating: true,
    destructive: true,
    requiresApproval: true,
    inputSchema: deleteFileSchema,
    execute: (rawArgs, ctx) => {
      const args = deleteFileSchema.parse(rawArgs);
      return deleteProjectFileOp({ ...ctx, ...args });
    },
  },
  rename_file: {
    name: "rename_file",
    description: "Rename or move a file or directory (requires explicit user approval).",
    mutating: true,
    destructive: false,
    requiresApproval: true,
    inputSchema: renameFileSchema,
    execute: (rawArgs, ctx) => {
      const args = renameFileSchema.parse(rawArgs);
      return renameProjectFileOp({ ...ctx, ...args });
    },
  },
  create_directory: {
    name: "create_directory",
    description: "Create a directory in the project (requires explicit user approval).",
    mutating: true,
    destructive: false,
    requiresApproval: true,
    inputSchema: createDirectorySchema,
    execute: (rawArgs, ctx) => {
      const args = createDirectorySchema.parse(rawArgs);
      return createProjectFileOp({
        ...ctx,
        path: args.path,
        content: "",
        type: "dir",
        confirmMutation: args.confirmMutation,
        summary: args.summary,
        planId: args.planId,
        taskId: args.taskId,
      });
    },
  },
  apply_change: {
    name: "apply_change",
    description: "Apply a reviewed, explicitly approved file mutation.",
    mutating: true,
    destructive: false,
    requiresApproval: true,
    inputSchema: applyChangeSchema,
    execute: (rawArgs, ctx) => {
      const args = applyChangeSchema.parse(rawArgs);
      if (args.operation === "create_file") {
        return createProjectFileOp({
          ...ctx,
          path: args.path,
          content: args.content ?? "",
          type: "file",
          confirmMutation: args.confirmMutation,
          summary: args.summary,
          planId: args.planId,
          taskId: args.taskId,
        });
      }
      if (args.operation === "create_directory") {
        return createProjectFileOp({
          ...ctx,
          path: args.path,
          content: "",
          type: "dir",
          confirmMutation: args.confirmMutation,
          summary: args.summary,
          planId: args.planId,
          taskId: args.taskId,
        });
      }
      if (args.operation === "edit_file") {
        return editProjectFileOp({
          ...ctx,
          path: args.path,
          content: args.content ?? "",
          expectedFingerprint: args.expectedFingerprint,
          confirmMutation: args.confirmMutation,
          summary: args.summary,
          planId: args.planId,
          taskId: args.taskId,
        });
      }
      if (args.operation === "delete_file") {
        return deleteProjectFileOp({
          ...ctx,
          path: args.path,
          type: args.type ?? "file",
          expectedFingerprint: args.expectedFingerprint,
          confirmMutation: args.confirmMutation,
          confirmDestructive: Boolean(args.confirmDestructive),
          summary: args.summary,
          planId: args.planId,
          taskId: args.taskId,
        });
      }
      return renameProjectFileOp({
        ...ctx,
        oldPath: args.path,
        newPath: args.newPath ?? args.path,
        type: args.type ?? "file",
        expectedFingerprint: args.expectedFingerprint,
        confirmMutation: args.confirmMutation,
        summary: args.summary,
        planId: args.planId,
        taskId: args.taskId,
      });
    },
  },
  revert_change: {
    name: "revert_change",
    description: "Safely revert a previously applied file operation after version check.",
    mutating: true,
    destructive: true,
    requiresApproval: true,
    inputSchema: rollbackSchema,
    execute: (rawArgs, ctx) => {
      const args = rollbackSchema.parse(rawArgs);
      return rollbackFileOperation({ ...ctx, ...args });
    },
  },
};

export function listRegisteredFileTools() {
  return Object.values(AGENT_FILE_TOOLS).map((tool) => ({
    name: tool.name,
    description: tool.description,
    mutating: tool.mutating,
    destructive: tool.destructive,
    requiresApproval: tool.requiresApproval,
  }));
}

export async function invokeRegisteredFileTool(
  name: string,
  rawArgs: unknown,
  context: AgentToolContext
): Promise<unknown> {
  const tool = AGENT_FILE_TOOLS[name];
  if (!tool) {
    throw new Error(`Unknown file tool "${name}".`);
  }
  return tool.execute(rawArgs, context);
}

export {
  AGENT_EXECUTION_TOOLS,
  invokeRegisteredExecutionTool,
  listRegisteredExecutionTools,
} from "@/lib/agent/execution/agent-execution-tools";
