import { z } from "zod";
import { implementationPlanSchema } from "@/lib/agent/planning/implementation-plan";

export const taskCategorySchema = z.enum([
  "frontend",
  "backend",
  "database",
  "api",
  "authentication",
  "testing",
  "configuration",
  "refactoring",
  "documentation",
  "infrastructure",
  "investigation",
]);

export const taskPrioritySchema = z.enum(["critical", "high", "medium", "low"]);

export const taskComplexitySchema = z.enum([
  "small",
  "medium",
  "large",
  "unknown",
]);

export const taskStatusSchema = z.enum([
  "pending",
  "ready",
  "blocked",
  "approved",
  "skipped",
  "completed",
  "failed",
]);

export const taskPlanStatusSchema = z.enum([
  "draft",
  "awaiting_review",
  "approved",
  "rejected",
  "cancelled",
  "superseded",
]);

export const taskRiskLevelSchema = z.enum(["low", "medium", "high"]);

export const taskFileStatusSchema = z.enum([
  "verified_existing",
  "potentially_affected",
  "newly_proposed",
  "unavailable",
]);

export const taskFileReferenceSchema = z.object({
  path: z.string().trim().min(1).max(500),
  status: taskFileStatusSchema,
  reason: z.string().trim().min(1).max(400),
});

export const taskKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[A-Za-z0-9_-]+$/, "Task ID must use letters, numbers, '-' or '_'.");

export const createPlanRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  sourceMessageId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(160).optional(),
  implementationPlan: implementationPlanSchema,
  localHandleActive: z.boolean().optional(),
});

export const createTaskInputSchema = z.object({
  taskKey: taskKeySchema.optional(),
  title: z.string().trim().min(1, "Task title is required.").max(200),
  description: z.string().trim().min(1, "Task description is required.").max(2000),
  category: taskCategorySchema.default("backend"),
  priority: taskPrioritySchema.default("medium"),
  complexity: taskComplexitySchema.default("medium"),
  dependencies: z.array(taskKeySchema).max(30).default([]),
  fileReferences: z.array(taskFileReferenceSchema).max(30).default([]),
  expectedOutcome: z.string().trim().max(600).default(""),
  acceptanceCriteria: z
    .array(z.string().trim().min(1).max(400))
    .max(20)
    .default([]),
  verification: z.string().trim().max(600).default(""),
  riskLevel: taskRiskLevelSchema.default("medium"),
});

export const updateTaskInputSchema = z.object({
  taskKey: taskKeySchema,
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().min(1).max(2000).optional(),
  category: taskCategorySchema.optional(),
  priority: taskPrioritySchema.optional(),
  complexity: taskComplexitySchema.optional(),
  dependencies: z.array(taskKeySchema).max(30).optional(),
  fileReferences: z.array(taskFileReferenceSchema).max(30).optional(),
  expectedOutcome: z.string().trim().max(600).optional(),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(400)).max(20).optional(),
  verification: z.string().trim().max(600).optional(),
  riskLevel: taskRiskLevelSchema.optional(),
  skipped: z.boolean().optional(),
});

/**
 * Explicitly excludes client-supplied plan statuses, approval timestamps, or
 * execution completion flags — the server enforces all state transitions.
 */
export const patchPlanRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  title: z.string().trim().min(1).max(160).optional(),
  objective: z.string().trim().min(1).max(600).optional(),
  expectedOutcome: z.string().trim().max(600).optional(),
  summary: z.string().trim().max(300).optional(),
  addTasks: z.array(createTaskInputSchema).max(20).optional(),
  updateTasks: z.array(updateTaskInputSchema).max(50).optional(),
  removeTaskKeys: z
    .array(
      z.object({
        taskKey: taskKeySchema,
        cascadeDependencies: z.boolean().optional(),
      })
    )
    .max(30)
    .optional(),
  reorderTaskKeys: z.array(taskKeySchema).max(60).optional(),
});

export const approvePlanRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  confirmApproval: z.literal(true, {
    error: "Explicit user confirmation is required to approve a plan.",
  }),
});

export const rejectPlanRequestSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  reason: z.string().trim().max(600).optional(),
});

export const cancelPlanRequestSchema = z.object({
  expectedVersion: z.number().int().min(1).optional(),
  reason: z.string().trim().max(600).optional(),
});

export const duplicatePlanRequestSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
});

export const revisePlanRequestSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  summary: z.string().trim().max(300).optional(),
});
