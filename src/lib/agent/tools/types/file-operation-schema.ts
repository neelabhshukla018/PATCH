import { z } from "zod";
import { MAX_FILE_OPERATION_BYTES } from "@/lib/agent/tools/types/file-operation-types";

export const uuidSchema = z.string().uuid("Invalid identifier.");

export const relativePathSchema = z
  .string()
  .trim()
  .min(1, "Path is required.")
  .max(500, "Path exceeds 500 characters.");

export const optionalPlanContextSchema = z.object({
  planId: uuidSchema.optional(),
  taskId: uuidSchema.optional(),
});

export const readFileSchema = z.object({
  path: relativePathSchema,
});

export const searchFilesSchema = z.object({
  query: z.string().trim().min(1, "Search query is required.").max(200),
  limit: z.number().int().min(1).max(100).optional(),
});

export const createFileSchema = z
  .object({
    path: relativePathSchema,
    content: z.string().max(MAX_FILE_OPERATION_BYTES, "File exceeds the 512 KB limit."),
    type: z.enum(["file", "dir"]).default("file"),
    confirmMutation: z.literal(true, {
      error: "Explicit confirmation is required to create a file or directory.",
    }),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const editFileSchema = z
  .object({
    path: relativePathSchema,
    content: z.string().max(MAX_FILE_OPERATION_BYTES, "File exceeds the 512 KB limit."),
    expectedFingerprint: z.string().trim().min(1).max(128).nullable().optional(),
    confirmMutation: z.literal(true, {
      error: "Explicit confirmation is required to edit a file.",
    }),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const deleteFileSchema = z
  .object({
    path: relativePathSchema,
    type: z.enum(["file", "dir"]).default("file"),
    expectedFingerprint: z.string().trim().min(1).max(128).nullable().optional(),
    confirmMutation: z.literal(true, {
      error: "Explicit confirmation is required to delete a file or directory.",
    }),
    confirmDestructive: z.literal(true, {
      error: "Destructive deletion requires explicit confirmation.",
    }),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const renameFileSchema = z
  .object({
    oldPath: relativePathSchema,
    newPath: relativePathSchema,
    type: z.enum(["file", "dir"]).default("file"),
    expectedFingerprint: z.string().trim().min(1).max(128).nullable().optional(),
    confirmMutation: z.literal(true, {
      error: "Explicit confirmation is required to rename a file or directory.",
    }),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const createDirectorySchema = z
  .object({
    path: relativePathSchema,
    confirmMutation: z.literal(true, {
      error: "Explicit confirmation is required to create a directory.",
    }),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const generateDiffSchema = z.object({
  path: relativePathSchema,
  newPath: relativePathSchema.optional(),
  operation: z
    .enum(["create_file", "edit_file", "delete_file", "rename_file"])
    .default("edit_file"),
  originalContent: z.string().max(MAX_FILE_OPERATION_BYTES).optional(),
  proposedContent: z.string().max(MAX_FILE_OPERATION_BYTES).optional(),
});

export const applyChangeSchema = z
  .object({
    operation: z.enum([
      "create_file",
      "edit_file",
      "delete_file",
      "rename_file",
      "create_directory",
    ]),
    path: relativePathSchema,
    newPath: relativePathSchema.optional(),
    type: z.enum(["file", "dir"]).optional(),
    content: z.string().max(MAX_FILE_OPERATION_BYTES).optional(),
    expectedFingerprint: z.string().trim().min(1).max(128).nullable().optional(),
    confirmMutation: z.literal(true, {
      error: "Explicit user approval is required before applying changes.",
    }),
    confirmDestructive: z.boolean().optional(),
    summary: z.string().trim().max(300).optional(),
  })
  .merge(optionalPlanContextSchema);

export const rollbackSchema = z.object({
  operationId: uuidSchema,
  confirmRollback: z.literal(true, {
    error: "Explicit confirmation is required to roll back a file operation.",
  }),
  expectedCurrentFingerprint: z.string().trim().min(1).max(128).nullable().optional(),
});

export const recordLocalOperationSchema = z
  .object({
    operation: z.enum([
      "create_file",
      "edit_file",
      "delete_file",
      "rename_file",
      "create_directory",
      "rollback",
    ]),
    status: z.enum(["applied", "failed", "conflict", "rejected", "rolled_back"]),
    path: relativePathSchema,
    newPath: relativePathSchema.optional(),
    summary: z.string().trim().max(300).optional(),
    previousFingerprint: z.string().trim().max(128).nullable().optional(),
    newFingerprint: z.string().trim().max(128).nullable().optional(),
    previousSize: z.number().int().min(0).nullable().optional(),
    newSize: z.number().int().min(0).nullable().optional(),
    diffStats: z
      .object({
        addedLines: z.number().int().min(0),
        removedLines: z.number().int().min(0),
        modifiedLines: z.number().int().min(0),
        hunkCount: z.number().int().min(0),
        isNewFile: z.boolean().optional(),
        isDeletedFile: z.boolean().optional(),
        isRename: z.boolean().optional(),
      })
      .nullable()
      .optional(),
    errorCode: z.string().trim().max(64).nullable().optional(),
    errorMessage: z.string().trim().max(500).nullable().optional(),
  })
  .merge(optionalPlanContextSchema);
