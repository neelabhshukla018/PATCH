import { resolveTaskDependencies } from "@/lib/agent/planning/dependency-resolver";
import type {
  PlannedTaskInput,
  TaskFileReference,
  TaskValidationResult,
} from "@/lib/agent/planning/task-types";
import type { ProjectSource } from "@/lib/projects/types";

export interface ValidateTaskPlanOptions {
  source?: ProjectSource;
  knownProjectPaths?: Set<string>;
  sourceAvailable?: boolean;
  allowEmpty?: boolean;
}

function normalizePath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

function validateFileReference(
  ref: TaskFileReference,
  knownProjectPaths: Set<string>,
  hasKnownSet: boolean,
  sourceAvailable: boolean
): { ref: TaskFileReference; warning?: string } {
  const path = normalizePath(ref.path);

  if (!sourceAvailable && ref.status !== "newly_proposed") {
    return {
      ref: {
        ...ref,
        path,
        status: "unavailable",
      },
      warning: `File "${path}" is unavailable because the project source is disconnected.`,
    };
  }

  if (hasKnownSet && ref.status === "verified_existing" && !knownProjectPaths.has(path)) {
    return {
      ref: {
        ...ref,
        path,
        status: "newly_proposed",
        reason: `${ref.reason} (not found in known project paths; relabeled as newly proposed)`,
      },
      warning: `File "${path}" could not be verified in the current project scan and was marked as newly proposed.`,
    };
  }

  return { ref: { ...ref, path } };
}

/**
 * Validates a full set of tasks, checking:
 * - Non-empty plan requirement (unless allowEmpty is true)
 * - Unique, valid task IDs
 * - No dangerous path traversal or unverified "verified_existing" claims
 * - Valid DAG dependency graph (no missing refs, self-deps, or cycles)
 * - No premature "completed" status during Stage 4 planning
 */
export function validateTaskPlan(
  tasks: PlannedTaskInput[],
  options: ValidateTaskPlanOptions = {}
): TaskValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const knownProjectPaths = options.knownProjectPaths ?? new Set<string>();
  const hasKnownSet = knownProjectPaths.size > 0;
  const sourceAvailable = options.sourceAvailable ?? true;

  if (!options.allowEmpty && tasks.length === 0) {
    errors.push("A task plan must contain at least one task.");
  }

  const normalizedTasks: PlannedTaskInput[] = tasks.map((task) => {
    const fileReferences: TaskFileReference[] = [];
    for (const rawRef of task.fileReferences) {
      if (rawRef.path.includes("..") || rawRef.path.startsWith("/")) {
        errors.push(
          `Task "${task.id}" contains an unsafe file path: "${rawRef.path}".`
        );
        continue;
      }
      const checked = validateFileReference(
        rawRef,
        knownProjectPaths,
        hasKnownSet,
        sourceAvailable
      );
      fileReferences.push(checked.ref);
      if (checked.warning) warnings.push(checked.warning);
    }

    if (!task.title.trim()) {
      errors.push(`Task "${task.id}" must have a title.`);
    }

    return {
      ...task,
      title: task.title.trim(),
      description: task.description.trim(),
      fileReferences,
      // Stage 4 never allows tasks to be marked completed during planning/approval
      status: task.status === "completed" ? "pending" : task.status,
    };
  });

  const dependencyGraph = resolveTaskDependencies(normalizedTasks);
  if (!dependencyGraph.valid) {
    errors.push(...dependencyGraph.errors);
  }

  return {
    valid: errors.length === 0,
    errors: Array.from(new Set(errors)),
    warnings: Array.from(new Set(warnings)),
    normalizedTasks,
    dependencyGraph,
  };
}
