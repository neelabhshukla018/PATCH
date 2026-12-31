import { resolveTaskDependencies } from "@/lib/agent/planning/dependency-resolver";
import type { TaskStatus } from "@/lib/agent/planning/task-types";
import {
  AgentEngineError,
  type AgentExecutionTaskStatus,
} from "@/lib/agent/engine/execution-types";

export interface SchedulableTask {
  id: string;
  taskKey: string;
  dependencies: string[];
  relevantFilePaths: string[];
  status: AgentExecutionTaskStatus;
  executionOrder: number;
}

function toPlannerStatus(status: AgentExecutionTaskStatus): TaskStatus {
  switch (status) {
    case "completed":
      return "completed";
    case "skipped":
      return "skipped";
    case "failed":
      return "failed";
    case "blocked":
      return "blocked";
    case "ready":
      return "ready";
    default:
      return "pending";
  }
}

/**
 * Validates the task graph as a DAG (reusing Stage 4's resolveTaskDependencies),
 * rejecting cycles and unknown dependencies.
 */
export function validateExecutionDag(tasks: SchedulableTask[]) {
  const result = resolveTaskDependencies(
    tasks.map((t) => ({
      id: t.taskKey,
      dependencies: t.dependencies,
      status: toPlannerStatus(t.status),
      executionOrder: t.executionOrder,
    }))
  );

  if (!result.valid) {
    throw new AgentEngineError(
      result.cycles.length > 0 ? "DAG_CYCLE_DETECTED" : "INVALID_TASK_DAG",
      result.errors[0] ?? "Task dependency graph is invalid.",
      400,
      { errors: result.errors, cycles: result.cycles }
    );
  }

  return result;
}

/**
 * Checks whether two tasks can safely run in parallel:
 * - Neither depends on the other (guaranteed by same DAG level).
 * - They do not touch overlapping file paths.
 */
export function areTasksSafeForParallel(
  a: SchedulableTask,
  b: SchedulableTask
): boolean {
  if (a.dependencies.includes(b.taskKey) || b.dependencies.includes(a.taskKey)) {
    return false;
  }
  const pathsA = new Set(a.relevantFilePaths.map((p) => p.toLowerCase()));
  for (const p of b.relevantFilePaths) {
    if (pathsA.has(p.toLowerCase())) {
      return false;
    }
  }
  return true;
}

/**
 * Selects the next batch of tasks eligible to run right now, respecting:
 * - DAG dependencies (never runs before all dependencies are completed/skipped).
 * - Duplicate execution prevention (never returns currently running tasks).
 * - Concurrency limits (defaults to sequential maxConcurrency = 1).
 * - File overlap safety when maxConcurrency > 1.
 */
export function selectNextRunnableTasks(
  tasks: SchedulableTask[],
  maxConcurrency = 1
): SchedulableTask[] {
  const limit = Math.max(1, maxConcurrency);
  const byKey = new Map(tasks.map((t) => [t.taskKey, t]));
  const runningTasks = tasks.filter((t) => t.status === "running");
  const availableSlots = limit - runningTasks.length;

  if (availableSlots <= 0) return [];

  const candidates = tasks
    .filter((t) => t.status === "pending" || t.status === "ready")
    .filter((t) =>
      t.dependencies.every((depKey) => {
        const dep = byKey.get(depKey);
        return dep && (dep.status === "completed" || dep.status === "skipped");
      })
    )
    .sort((a, b) => a.executionOrder - b.executionOrder || a.taskKey.localeCompare(b.taskKey));

  const selected: SchedulableTask[] = [];
  for (const candidate of candidates) {
    if (selected.length >= availableSlots) break;

    if (limit === 1) {
      selected.push(candidate);
      break;
    }

    const safeAgainstRunning = runningTasks.every((r) =>
      areTasksSafeForParallel(r, candidate)
    );
    const safeAgainstSelected = selected.every((s) =>
      areTasksSafeForParallel(s, candidate)
    );

    if (safeAgainstRunning && safeAgainstSelected) {
      selected.push(candidate);
    }
  }

  return selected;
}

/**
 * Computes all transitive dependent task IDs that must be blocked when a task fails.
 */
export function findTransitiveDependents(
  tasks: SchedulableTask[],
  failedTaskKey: string
): SchedulableTask[] {
  const dependentsMap = new Map<string, SchedulableTask[]>();
  for (const task of tasks) {
    for (const dep of task.dependencies) {
      const list = dependentsMap.get(dep) ?? [];
      list.push(task);
      dependentsMap.set(dep, list);
    }
  }

  const visited = new Set<string>();
  const blocked: SchedulableTask[] = [];
  const queue: string[] = [failedTaskKey];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = dependentsMap.get(current) ?? [];
    for (const child of children) {
      if (visited.has(child.taskKey)) continue;
      visited.add(child.taskKey);
      if (child.status !== "completed" && child.status !== "skipped") {
        blocked.push(child);
        queue.push(child.taskKey);
      }
    }
  }

  return blocked;
}

/**
 * Finds tasks that are blocked only because of a failed dependency,
 * and can be unblocked after that dependency completes or is skipped.
 */
export function findNewlyReadyTasks(tasks: SchedulableTask[]): SchedulableTask[] {
  const byKey = new Map(tasks.map((t) => [t.taskKey, t]));
  return tasks.filter(
    (t) =>
      (t.status === "blocked" || t.status === "pending") &&
      t.dependencies.every((depKey) => {
        const dep = byKey.get(depKey);
        return dep && (dep.status === "completed" || dep.status === "skipped");
      })
  );
}
