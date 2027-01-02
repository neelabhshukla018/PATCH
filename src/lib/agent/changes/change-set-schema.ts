import { z } from "zod";
import { MAX_FILE_OPERATION_BYTES } from "@/lib/agent/tools/types/file-operation-types";
import {
  MAX_CHANGE_SET_DESCRIPTION_LENGTH,
  MAX_CHANGE_SET_ITEMS,
  MAX_CHANGE_SET_TITLE_LENGTH,
} from "@/lib/agent/changes/change-set-types";

export const uuidSchema = z.string().uuid("Invalid identifier.");

export const changeSetOperationSchema = z.enum([
  "create",
  "modify",
  "delete",
  "rename",
]);

export const changeSetItemInputSchema = z.object({
  itemKey: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/, "Item key may only contain letters, numbers, dots, underscores, and hyphens.")
    .optional(),
  operation: changeSetOperationSchema,
  path: z.string().trim().min(1, "File path is required.").max(500),
  newPath: z.string().trim().min(1).max(500).nullable().optional(),
  summary: z.string().trim().max(300).optional(),
  taskKey: z.string().trim().max(64).nullable().optional(),
  dependsOn: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  originalExists: z.boolean().optional(),
  originalHash: z.string().trim().max(128).nullable().optional(),
  originalSize: z.number().int().min(0).nullable().optional(),
  originalContent: z.string().max(MAX_FILE_OPERATION_BYTES).nullable().optional(),
  proposedContent: z.string().max(MAX_FILE_OPERATION_BYTES).nullable().optional(),
  expectedHash: z.string().trim().max(128).nullable().optional(),
});

export const createChangeSetSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(MAX_CHANGE_SET_TITLE_LENGTH),
  description: z.string().trim().max(MAX_CHANGE_SET_DESCRIPTION_LENGTH).optional(),
  planId: uuidSchema.optional(),
  conversationId: uuidSchema.optional(),
  executionId: uuidSchema.optional(),
  idempotencyKey: z.string().trim().min(1).max(160).optional(),
  items: z
    .array(changeSetItemInputSchema)
    .min(1, "A Change Set must include at least one file operation.")
    .max(MAX_CHANGE_SET_ITEMS, `A Change Set may contain at most ${MAX_CHANGE_SET_ITEMS} operations.`),
  runImpactAnalysis: z.boolean().optional(),
});

export const updateChangeSetSchema = z.object({
  title: z.string().trim().min(1).max(MAX_CHANGE_SET_TITLE_LENGTH).optional(),
  description: z.string().trim().max(MAX_CHANGE_SET_DESCRIPTION_LENGTH).optional(),
  items: z
    .array(changeSetItemInputSchema)
    .min(1, "A Change Set must include at least one file operation.")
    .max(MAX_CHANGE_SET_ITEMS)
    .optional(),
});

export const prepareFromPlanSchema = z.object({
  planId: uuidSchema,
  title: z.string().trim().min(1).max(MAX_CHANGE_SET_TITLE_LENGTH).optional(),
  description: z.string().trim().max(MAX_CHANGE_SET_DESCRIPTION_LENGTH).optional(),
  idempotencyKey: z.string().trim().min(1).max(160).optional(),
});

export const validateChangeSetSchema = z.object({
  /** Optional browser-read live file states for LOCAL projects. */
  localLiveStates: z
    .record(
      z.string().max(500),
      z.object({
        exists: z.boolean(),
        hash: z.string().max(128).nullable(),
        size: z.number().int().min(0).nullable().optional(),
      })
    )
    .optional(),
});

export const approveChangeSetSchema = z.object({
  confirmApproval: z.literal(true, {
    error: "Explicit user approval is required to approve a Change Set.",
  }),
  note: z.string().trim().max(500).optional(),
});

export const rejectChangeSetSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const cancelChangeSetSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const applyChangeSetSchema = z.object({
  confirmApply: z.literal(true, {
    error: "Explicit confirmation is required before applying a Change Set.",
  }),
  confirmDestructive: z.boolean().optional(),
  stopOnError: z.boolean().optional(),
});

export const rollbackChangeSetSchema = z.object({
  confirmRollback: z.literal(true, {
    error: "Explicit confirmation is required before rolling back a Change Set.",
  }),
});

export const recordLocalResultSchema = z.object({
  results: z
    .array(
      z.object({
        itemKey: z.string().trim().min(1).max(64),
        status: z.enum(["applied", "skipped", "conflict", "failed"]),
        appliedHash: z.string().trim().max(128).nullable().optional(),
        errorCode: z.string().trim().max(64).nullable().optional(),
        errorMessage: z.string().trim().max(500).nullable().optional(),
        conflictDetails: z.array(z.any()).nullable().optional(),
      })
    )
    .min(1)
    .max(MAX_CHANGE_SET_ITEMS),
});
