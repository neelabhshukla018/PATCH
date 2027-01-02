import { z } from "zod";

export const uuidSchema = z.string().uuid();

export const engineeringOperationTypeSchema = z.enum([
  "change_set",
  "execution",
  "plan",
  "recovery",
  "project",
]);

export const engineeringReadinessStatusSchema = z.enum([
  "READY",
  "READY_WITH_LIMITATIONS",
  "NEEDS_ATTENTION",
  "BLOCKED",
  "INCOMPLETE",
]);

export const generateReportSchema = z.object({
  operationType: engineeringOperationTypeSchema.default("project"),
  changeSetId: uuidSchema.optional(),
  executionId: uuidSchema.optional(),
  planId: uuidSchema.optional(),
  verificationRunId: uuidSchema.optional(),
  recoveryRunId: uuidSchema.optional(),
  title: z.string().trim().min(1).max(160).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  requireApproval: z.boolean().optional(),
});

export const listReportsQuerySchema = z.object({
  operationType: engineeringOperationTypeSchema.optional(),
  readinessStatus: engineeringReadinessStatusSchema.optional(),
  changeSetId: uuidSchema.optional(),
  executionId: uuidSchema.optional(),
  planId: uuidSchema.optional(),
  includeStale: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(5000).default(0),
});

export const exportFormatSchema = z.enum(["json", "markdown"]).default("json");

export const evidenceQuerySchema = z.object({
  type: z.string().trim().min(1).max(64).optional(),
  evidenceId: z.string().trim().min(1).max(128).optional(),
});
