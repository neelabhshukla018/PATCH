import type {
  ImplementationPlan,
  PlanFileReference,
} from "@/lib/agent/types";
import type { ProjectSource } from "@/lib/projects/types";
import {
  applyDependencyStateToTasks,
  resolveTaskDependencies,
} from "@/lib/agent/planning/dependency-resolver";
import {
  computeOverallComplexity,
  inferTaskCategory,
  inferTaskComplexity,
  inferTaskPriority,
} from "@/lib/agent/planning/task-prioritizer";
import type {
  PlannedTaskInput,
  TaskComplexity,
  TaskDependencyGraphResult,
  TaskFileReference,
  TaskSourceContext,
} from "@/lib/agent/planning/task-types";
import { STAGE4_READ_ONLY_NOTICE } from "@/lib/agent/planning/task-types";

export interface DecomposePlanInput {
  implementationPlan: ImplementationPlan;
  title?: string;
  source: ProjectSource;
  knownProjectPaths: Set<string>;
  sourceAvailable: boolean;
  sourceStatus?: "available" | "partial" | "needs_reconnect" | "disconnected";
  capabilityNotes?: string[];
}

export interface DecomposePlanResult {
  title: string;
  objective: string;
  expectedOutcome: string;
  overallComplexity: TaskComplexity;
  tasks: PlannedTaskInput[];
  dependencyGraph: TaskDependencyGraphResult;
  sourceContext: TaskSourceContext;
  warnings: string[];
}

function normalizePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

function mapFileReference(
  ref: PlanFileReference,
  knownProjectPaths: Set<string>,
  sourceAvailable: boolean,
  hasKnownSet: boolean
): { mapped: TaskFileReference; warning?: string } {
  const path = normalizePath(ref.path);

  // If the project source is disconnected/unavailable, mark non-proposed files honestly
  if (!sourceAvailable && ref.status !== "newly_proposed") {
    return {
      mapped: {
        path,
        status: "unavailable",
        reason: `${ref.reason} (source is currently disconnected or inaccessible; reconnect to verify)`,
      },
      warning: `File "${path}" could not be verified because the project source is currently unavailable.`,
    };
  }

  if (hasKnownSet && knownProjectPaths.has(path)) {
    return {
      mapped: {
        path,
        status:
          ref.status === "potentially_affected"
            ? "potentially_affected"
            : "verified_existing",
        reason: ref.reason,
      },
    };
  }

  if (ref.status === "newly_proposed") {
    return {
      mapped: {
        path,
        status: "newly_proposed",
        reason: ref.reason,
      },
    };
  }

  // Never allow unverified path to remain labeled verified_existing
  if (hasKnownSet && ref.status === "verified_existing") {
    return {
      mapped: {
        path,
        status: "newly_proposed",
        reason: `${ref.reason} (not found in current project scan; treated as newly proposed)`,
      },
      warning: `File "${path}" was not found in known project paths and was relabeled as newly proposed.`,
    };
  }

  if (hasKnownSet && !knownProjectPaths.has(path)) {
    return {
      mapped: {
        path,
        status: "unavailable",
        reason: `${ref.reason} (path not present in current project scan)`,
      },
      warning: `Referenced file "${path}" is not present in the current project scan.`,
    };
  }

  return {
    mapped: {
      path,
      status: ref.status,
      reason: ref.reason,
    },
  };
}

function buildAcceptanceCriteria(
  expectedResult: string,
  verification: string,
  title: string
): string[] {
  const criteria: string[] = [];
  if (expectedResult.trim()) {
    criteria.push(expectedResult.trim());
  }
  if (verification.trim()) {
    criteria.push(`Verified by: ${verification.trim()}`);
  }
  if (criteria.length === 0) {
    criteria.push(`Completed outcome matches task scope: ${title}`);
  }
  return criteria;
}

function derivePlanTitle(objective: string, explicitTitle?: string): string {
  if (explicitTitle?.trim()) {
    return explicitTitle.trim().slice(0, 160);
  }
  const clean = objective.replace(/\s+/g, " ").trim();
  if (!clean) return "Implementation Task Plan";
  return clean.length > 80 ? `${clean.slice(0, 77)}...` : clean;
}

function buildDefaultSourceContext(
  source: ProjectSource,
  sourceAvailable: boolean,
  sourceStatus?: "available" | "partial" | "needs_reconnect" | "disconnected",
  capabilityNotes?: string[]
): TaskSourceContext {
  const notes = [...(capabilityNotes ?? [])];

  if (source === "local") {
    if (!sourceAvailable) {
      notes.push(
        "Local browser folder handle is disconnected. Reconnect the folder to verify local file contents."
      );
    } else {
      notes.push(
        "Local project uses browser directory permissions; server-side filesystem access is never assumed."
      );
    }
  } else if (source === "created") {
    notes.push(
      "Created project uses PATCH database-backed virtual storage (ProjectFile)."
    );
  } else if (source === "github") {
    notes.push(
      "GitHub repository access is read-only via the GitHub App installation."
    );
  }

  const resolvedStatus =
    sourceStatus ?? (sourceAvailable ? "available" : "needs_reconnect");

  return {
    source,
    sourceStatus: resolvedStatus,
    readOnlyNotice: STAGE4_READ_ONLY_NOTICE,
    capabilityNotes: notes,
    requiresReconnect:
      source === "local" && !sourceAvailable ? true : undefined,
  };
}

/**
 * Deterministically converts a validated Stage 3 ImplementationPlan into a
 * structured, dependency-aware list of Stage 4 development tasks.
 */
export function decomposeImplementationPlan(
  input: DecomposePlanInput
): DecomposePlanResult {
  const { implementationPlan, source, knownProjectPaths, sourceAvailable } = input;
  const hasKnownSet = knownProjectPaths.size > 0;
  const warnings: string[] = [];

  // Map original step IDs (and numeric/title variants) -> stable TASK-N keys
  const stepIdToTaskKey = new Map<string, string>();
  implementationPlan.steps.forEach((step, idx) => {
    const taskKey = `TASK-${idx + 1}`;
    stepIdToTaskKey.set(step.id, taskKey);
    stepIdToTaskKey.set(step.id.toLowerCase(), taskKey);
    stepIdToTaskKey.set(String(idx + 1), taskKey);
    stepIdToTaskKey.set(taskKey.toLowerCase(), taskKey);
  });

  // First pass: construct raw tasks with resolved file refs and mapped dependencies
  const draftTasks: PlannedTaskInput[] = implementationPlan.steps.map(
    (step, idx) => {
      const taskKey = `TASK-${idx + 1}`;
      const fileReferences: TaskFileReference[] = [];
      const seenPaths = new Set<string>();

      for (const ref of step.relevantFiles) {
        const { mapped, warning } = mapFileReference(
          ref,
          knownProjectPaths,
          sourceAvailable,
          hasKnownSet
        );
        if (!seenPaths.has(mapped.path)) {
          seenPaths.add(mapped.path);
          fileReferences.push(mapped);
        }
        if (warning) warnings.push(warning);
      }

      const mappedDeps: string[] = [];
      const seenDeps = new Set<string>();
      for (const rawDep of step.dependencies) {
        const resolved =
          stepIdToTaskKey.get(rawDep) ??
          stepIdToTaskKey.get(rawDep.toLowerCase());
        if (!resolved) {
          warnings.push(
            `Step "${step.title}" referenced unknown dependency "${rawDep}" which was omitted.`
          );
          continue;
        }
        if (resolved === taskKey) {
          warnings.push(
            `Step "${step.title}" referenced itself as a dependency; self-dependency removed.`
          );
          continue;
        }
        if (!seenDeps.has(resolved)) {
          seenDeps.add(resolved);
          mappedDeps.push(resolved);
        }
      }

      const category = inferTaskCategory(
        `${step.title} ${step.description}`,
        fileReferences.map((f) => f.path)
      );
      const complexity = inferTaskComplexity({
        description: step.description,
        fileCount: fileReferences.length,
        riskLevel: step.riskLevel,
      });
      const expectedOutcome = step.expectedResult.trim();
      const verification = step.verification.trim();

      return {
        id: taskKey,
        title: step.title.trim(),
        description: step.description.trim(),
        category,
        priority: "medium", // refined in second pass once dependent counts are known
        complexity,
        status: "pending",
        dependencies: mappedDeps,
        fileReferences,
        expectedOutcome,
        acceptanceCriteria: buildAcceptanceCriteria(
          expectedOutcome,
          verification,
          step.title
        ),
        verification,
        riskLevel: step.riskLevel,
        executionOrder: idx + 1,
        metadata: {
          sourceStepId: step.id,
          sourcePlanSchemaVersion: implementationPlan.schemaVersion,
        },
      };
    }
  );

  // Second pass: calculate priorities using actual fan-out (dependent counts)
  const dependentCounts = new Map<string, number>();
  for (const task of draftTasks) {
    for (const dep of task.dependencies) {
      dependentCounts.set(dep, (dependentCounts.get(dep) ?? 0) + 1);
    }
  }

  const prioritizedTasks = draftTasks.map((task) => ({
    ...task,
    priority: inferTaskPriority({
      category: task.category,
      riskLevel: task.riskLevel,
      dependentCount: dependentCounts.get(task.id) ?? 0,
      title: task.title,
    }),
  }));

  // Third pass: run DAG dependency resolution & apply execution order / readiness
  const dependencyGraph = resolveTaskDependencies(prioritizedTasks);
  if (!dependencyGraph.valid) {
    warnings.push(...dependencyGraph.errors);
  }

  const orderedTasks = applyDependencyStateToTasks(
    prioritizedTasks,
    dependencyGraph,
    { planApproved: false }
  );

  const uniqueWarnings = Array.from(new Set(warnings));
  const overallComplexity = computeOverallComplexity(orderedTasks);
  const sourceContext = buildDefaultSourceContext(
    source,
    sourceAvailable,
    input.sourceStatus,
    input.capabilityNotes
  );

  return {
    title: derivePlanTitle(implementationPlan.objective, input.title),
    objective: implementationPlan.objective.trim(),
    expectedOutcome: implementationPlan.expectedOutcome.trim(),
    overallComplexity,
    tasks: orderedTasks,
    dependencyGraph,
    sourceContext,
    warnings: uniqueWarnings,
  };
}
