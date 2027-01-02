import { z } from "zod";

export const uuidSchema = z.string().uuid();

export const recoveryTargetTypeSchema = z.enum([
  "change_set",
  "execution",
  "verification_run",
  "file_operation",
]);

export const recoveryReasonSchema = z.enum([
  "failed_change_set",
  "partial_change_set",
  "failed_verification",
  "failed_execution",
  "interrupted_execution",
  "user_requested",
  "conflict_recovery",
  "process_interruption",
]);

export const createRecoveryPlanSchema = z.object({
  targetType: recoveryTargetTypeSchema,
  targetId: uuidSchema,
  reason: recoveryReasonSchema.default("user_requested"),
  title: z.string().trim().min(1).max(160).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
  itemKeys: z.array(z.string().trim().min(1).max(128)).max(500).optional(),
});

export const approveRecoverySchema = z.object({
  approved: z.boolean(),
  note: z.string().trim().max(1000).optional(),
  acknowledgeHighRisk: z.boolean().optional(),
});

export const executeRecoverySchema = z.object({
  retryFailedOnly: z.boolean().optional(),
  skipConflicted: z.boolean().default(true),
  runVerificationAfter: z.boolean().optional(),
});

export const cancelRecoverySchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const reconcileRecoverySchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const resolveConflictSchema = z.object({
  itemKey: z.string().trim().min(1).max(128),
  action: z.enum(["skip", "keep_current", "retry_after_ack"]),
  note: z.string().trim().max(1000).optional(),
  acknowledgeRisk: z.boolean().optional(),
});

export const verifyRecoverySchema = z.object({
  autoStart: z.boolean().default(true),
  maxConcurrency: z.number().int().min(1).max(4).optional(),
});

export const listRecoveriesQuerySchema = z.object({
  changeSetId: uuidSchema.optional(),
  executionId: uuidSchema.optional(),
  status: z
    .enum([
      "pending",
      "planning",
      "awaiting_approval",
      "approved",
      "running",
      "partially_recovered",
      "recovered",
      "conflict",
      "failed",
      "cancelled",
    ])
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
