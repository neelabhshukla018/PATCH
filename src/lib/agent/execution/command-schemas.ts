import { z } from "zod";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  DEFAULT_HISTORY_LIMIT,
  MAX_COMMAND_TIMEOUT_MS,
  MAX_HISTORY_LIMIT,
  MIN_COMMAND_TIMEOUT_MS,
} from "@/lib/agent/execution/execution-types";

export const executionUuidSchema = z.string().uuid();

export const createExecutionSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1, "Command executable is required.")
    .max(64, "Command executable is too long."),
  args: z
    .array(z.string().max(256, "Argument is too long."))
    .max(20, "Too many command arguments.")
    .default([]),
  workingDirectory: z
    .string()
    .trim()
    .max(300, "Working directory path is too long.")
    .optional()
    .default("."),
  timeoutMs: z
    .number()
    .int()
    .min(MIN_COMMAND_TIMEOUT_MS)
    .max(MAX_COMMAND_TIMEOUT_MS)
    .optional()
    .default(DEFAULT_COMMAND_TIMEOUT_MS),
  conversationId: z.string().uuid().optional(),
  planId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  stream: z.boolean().optional().default(false),
});

export const approveExecutionSchema = z.object({
  confirmApproval: z.literal(true, {
    message: "Explicit approval confirmation is required.",
  }),
  stream: z.boolean().optional().default(false),
});

export const cancelExecutionSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

export const listExecutionsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_HISTORY_LIMIT)
    .optional()
    .default(DEFAULT_HISTORY_LIMIT),
  offset: z.coerce.number().int().min(0).optional().default(0),
  conversationId: z.string().uuid().optional(),
  planId: z.string().uuid().optional(),
  taskId: z.string().uuid().optional(),
  status: z
    .enum([
      "queued",
      "validating",
      "awaiting_approval",
      "running",
      "completed",
      "failed",
      "cancelled",
      "timed_out",
      "blocked",
    ])
    .optional(),
});

export type CreateExecutionInput = z.infer<typeof createExecutionSchema>;
export type ApproveExecutionInput = z.infer<typeof approveExecutionSchema>;
export type ListExecutionsQuery = z.infer<typeof listExecutionsQuerySchema>;
