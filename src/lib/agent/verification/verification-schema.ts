import { z } from "zod";

export const uuidSchema = z.string().uuid("Invalid identifier format.");

export const createVerificationRunSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  changeSetId: uuidSchema.nullable().optional(),
  baselineRunId: uuidSchema.nullable().optional(),
  changedFiles: z.array(z.string().trim().min(1).max(500)).max(500).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
  maxConcurrency: z.number().int().min(1).max(4).optional(),
  autoStart: z.boolean().optional(),
  approvalPlanId: uuidSchema.nullable().optional(),
  approvalPlanVersion: z.number().int().min(1).optional(),
  approvalDecisionId: uuidSchema.nullable().optional(),
  previousFailureKeys: z.array(z.string().trim().min(1).max(160)).max(50).optional(),
  engineeringPlanRequirements: z.array(z.string().trim().min(1).max(300)).max(30).optional(),
});

export const startVerificationRunSchema = z.object({
  approvalPlanId: uuidSchema.nullable().optional(),
  approvalPlanVersion: z.number().int().min(1).optional(),
  approvalDecisionId: uuidSchema.nullable().optional(),
  maxConcurrency: z.number().int().min(1).max(4).optional(),
});

export const cancelVerificationRunSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const listVerificationRunsQuerySchema = z.object({
  changeSetId: uuidSchema.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
