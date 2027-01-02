import { z } from "zod";
import { uuidSchema } from "@/lib/agent/changes/change-set-schema";
import {
  MAX_REVIEW_COMMENT_LENGTH,
  MAX_REVIEW_SUMMARY_LENGTH,
} from "@/lib/agent/changes/review-types";

export const diffQuerySchema = z.object({
  itemKey: z.string().trim().min(1).max(64).optional(),
  contextLines: z.coerce.number().int().min(0).max(20).optional(),
  format: z.enum(["unified", "side-by-side", "auto"]).optional(),
});

export const addReviewCommentSchema = z.object({
  itemId: uuidSchema.optional(),
  itemKey: z.string().trim().min(1).max(64).optional(),
  parentCommentId: uuidSchema.nullable().optional(),
  diffSide: z.enum(["original", "proposed", "file"]).default("file"),
  lineNumber: z.number().int().min(1).max(1_000_000).nullable().optional(),
  body: z
    .string()
    .trim()
    .min(1, "Comment cannot be empty.")
    .max(
      MAX_REVIEW_COMMENT_LENGTH,
      `Comment cannot exceed ${MAX_REVIEW_COMMENT_LENGTH} characters.`
    ),
});

export const resolveReviewCommentSchema = z.object({
  resolved: z.boolean(),
});

export const markItemReviewedSchema = z.object({
  itemId: uuidSchema.optional(),
  itemKey: z.string().trim().min(1).max(64).optional(),
  reviewed: z.boolean(),
  approved: z.boolean().optional(),
});

export const submitReviewDecisionSchema = z.object({
  decision: z.enum(["approved", "changes_requested", "rejected"]),
  summary: z
    .string()
    .trim()
    .max(
      MAX_REVIEW_SUMMARY_LENGTH,
      `Review summary cannot exceed ${MAX_REVIEW_SUMMARY_LENGTH} characters.`
    )
    .optional(),
  confirmApproval: z.boolean().optional(),
  expectedVersion: z.number().int().min(1).optional(),
  expectedSnapshotHash: z.string().trim().max(128).nullable().optional(),
});
