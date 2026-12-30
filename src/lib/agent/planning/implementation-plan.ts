import { z } from "zod";
import type {
  ImplementationPlan,
  PlanFileReference,
} from "@/lib/agent/types";

export const PLAN_BLOCK_START = "```patch-plan";
export const PLAN_BLOCK_END = "```";

const planFileReferenceSchema = z.object({
  path: z.string().trim().min(1).max(500),
  status: z.enum([
    "verified_existing",
    "potentially_affected",
    "newly_proposed",
  ]),
  reason: z.string().trim().min(1).max(400),
});

const implementationPlanStepSchema = z.object({
  id: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(1500),
  relevantFiles: z.array(planFileReferenceSchema).max(30).default([]),
  dependencies: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  expectedResult: z.string().trim().min(1).max(600),
  riskLevel: z.enum(["low", "medium", "high"]).default("medium"),
  verification: z.string().trim().min(1).max(600),
});

export const implementationPlanSchema = z.object({
  schemaVersion: z.literal("1.0").default("1.0"),
  objective: z.string().trim().min(1).max(600),
  projectUnderstanding: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  filesInvolved: z.array(planFileReferenceSchema).max(50).default([]),
  steps: z.array(implementationPlanStepSchema).min(1).max(25),
  risks: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  missingInformation: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  expectedOutcome: z.string().trim().min(1).max(600),
  generatedAt: z.string().optional(),
  readOnlyNotice: z.string().optional(),
});

/**
 * Normalizes file statuses against the actual known project file set so a model
 * can never label an unverified path as "verified_existing".
 */
function groundPlanFiles(
  refs: PlanFileReference[],
  knownPaths: Set<string>
): PlanFileReference[] {
  return refs.map((ref) => {
    if (knownPaths.has(ref.path)) {
      return ref;
    }
    if (ref.status === "verified_existing") {
      return {
        ...ref,
        status: "newly_proposed",
        reason: `${ref.reason} (not found in current scan; treated as newly proposed)`,
      };
    }
    return ref;
  });
}

/**
 * Extracts and validates a ```patch-plan JSON block from assistant output.
 * Returns both the cleaned visible prose and the validated plan if present.
 */
export function extractAndValidateImplementationPlan(
  rawText: string,
  knownProjectPaths: Set<string> = new Set()
): { cleanText: string; plan: ImplementationPlan | null; parseWarning?: string } {
  const regex = /```patch-plan\s*([\s\S]*?)\s*```/i;
  const match = rawText.match(regex);
  if (!match) {
    return { cleanText: rawText, plan: null };
  }

  const jsonBody = match[1]?.trim() ?? "";
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(jsonBody);
  } catch {
    return {
      cleanText: rawText,
      plan: null,
      parseWarning:
        "Model emitted a patch-plan block that could not be parsed as valid JSON.",
    };
  }

  const validated = implementationPlanSchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      cleanText: rawText,
      plan: null,
      parseWarning:
        "Model emitted a patch-plan block that failed schema validation.",
    };
  }

  const data = validated.data;
  const hasKnownSet = knownProjectPaths.size > 0;

  const plan: ImplementationPlan = {
    schemaVersion: "1.0",
    objective: data.objective,
    projectUnderstanding: data.projectUnderstanding,
    filesInvolved: hasKnownSet
      ? groundPlanFiles(data.filesInvolved, knownProjectPaths)
      : data.filesInvolved,
    steps: data.steps.map((step) => ({
      ...step,
      relevantFiles: hasKnownSet
        ? groundPlanFiles(step.relevantFiles, knownProjectPaths)
        : step.relevantFiles,
    })),
    risks: data.risks,
    missingInformation: data.missingInformation,
    expectedOutcome: data.expectedOutcome,
    generatedAt: data.generatedAt ?? new Date().toISOString(),
    readOnlyNotice:
      "Planning only — PATCH Stage 3 has not modified, created, or deleted any files.",
  };

  const cleanText = rawText.replace(regex, "").trim();
  return { cleanText: cleanText || rawText, plan };
}
