import type {
  PlannedTaskInput,
  TaskDependencyGraphResult,
  TaskStatus,
} from "@/lib/agent/planning/task-types";

export interface DependencyNodeInput {
  id: string;
  dependencies: string[];
  status?: TaskStatus;
  executionOrder?: number;
}

/**
 * Validates a task dependency graph as a Directed Acyclic Graph (DAG),
 * detects missing references, self-dependencies, and cycles, and computes
 * deterministic topological execution order and parallelizable levels.
 */
export function resolveTaskDependencies(
  tasks: DependencyNodeInput[]
): TaskDependencyGraphResult {
  const idSet = new Set<string>();
  const errors: string[] = [];
  const nodeById = new Map<string, DependencyNodeInput>();

  for (const task of tasks) {
    if (idSet.has(task.id)) {
      errors.push(`Duplicate task ID detected: "${task.id}".`);
    }
    idSet.add(task.id);
    nodeById.set(task.id, task);
  }

  const dependents: Record<string, string[]> = {};
  const missingDependencies: Record<string, string[]> = {};
  const adjacency = new Map<string, string[]>(); // dep -> dependents
  const inDegree = new Map<string, number>();

  for (const task of tasks) {
    dependents[task.id] = [];
    missingDependencies[task.id] = [];
    adjacency.set(task.id, []);
    inDegree.set(task.id, 0);
  }

  for (const task of tasks) {
    const seenDeps = new Set<string>();
    for (const depId of task.dependencies) {
      if (depId === task.id) {
        errors.push(`Task "${task.id}" cannot depend on itself.`);
        continue;
      }
      if (seenDeps.has(depId)) continue;
      seenDeps.add(depId);

      if (!idSet.has(depId)) {
        missingDependencies[task.id].push(depId);
        errors.push(
          `Task "${task.id}" depends on unknown task "${depId}".`
        );
        continue;
      }

      dependents[depId].push(task.id);
      adjacency.get(depId)!.push(task.id);
      inDegree.set(task.id, (inDegree.get(task.id) ?? 0) + 1);
    }
  }

  // Deterministic tie-breaking by original executionOrder, then input index
  const orderHint = new Map<string, number>();
  tasks.forEach((t, idx) => {
    orderHint.set(t.id, t.executionOrder ?? idx);
  });
  const compareIds = (a: string, b: string) =>
    (orderHint.get(a) ?? 0) - (orderHint.get(b) ?? 0) || a.localeCompare(b);

  // Kahn's algorithm grouped into topological levels for parallelization
  let currentLevel = tasks
    .filter((t) => (inDegree.get(t.id) ?? 0) === 0)
    .map((t) => t.id)
    .sort(compareIds);

  const executionOrder: string[] = [];
  const levels: string[][] = [];
  const remainingInDegree = new Map(inDegree);

  while (currentLevel.length > 0) {
    levels.push(currentLevel);
    const nextLevel: string[] = [];

    for (const nodeId of currentLevel) {
      executionOrder.push(nodeId);
      const nextNodes = adjacency.get(nodeId) ?? [];
      for (const dependentId of nextNodes) {
        const nextDeg = (remainingInDegree.get(dependentId) ?? 0) - 1;
        remainingInDegree.set(dependentId, nextDeg);
        if (nextDeg === 0) {
          nextLevel.push(dependentId);
        }
      }
    }

    currentLevel = nextLevel.sort(compareIds);
  }

  // Detect cycles via DFS if not all nodes were ordered
  const cycles: string[][] = [];
  if (executionOrder.length < idSet.size) {
    const cycleNodes = new Set(
      [...idSet].filter((id) => !executionOrder.includes(id))
    );
    const color = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done
    const stack: string[] = [];
    const seenCycleSignatures = new Set<string>();

    const dfs = (id: string) => {
      color.set(id, 1);
      stack.push(id);

      const node = nodeById.get(id);
      const deps = (node?.dependencies ?? []).filter(
        (d) => cycleNodes.has(d) && d !== id
      );
      for (const dep of deps) {
        const c = color.get(dep) ?? 0;
        if (c === 1) {
          const idx = stack.indexOf(dep);
          const rawCycle = [...stack.slice(idx), dep];
          const signature = [...rawCycle.slice(0, -1)].sort().join("->");
          if (!seenCycleSignatures.has(signature)) {
            seenCycleSignatures.add(signature);
            cycles.push(rawCycle);
          }
        } else if (c === 0) {
          dfs(dep);
        }
      }

      stack.pop();
      color.set(id, 2);
    };

    for (const id of cycleNodes) {
      if ((color.get(id) ?? 0) === 0) {
        dfs(id);
      }
    }

    if (cycles.length > 0) {
      for (const cycle of cycles) {
        errors.push(`Circular dependency detected: ${cycle.join(" -> ")}.`);
      }
    } else {
      errors.push("Circular dependency detected in task graph.");
    }
  }

  // Ready / blocked / independent calculation
  const independentTaskIds: string[] = [];
  const readyTaskIds: string[] = [];
  const blockedTaskIds: string[] = [];

  for (const task of tasks) {
    const validDeps = task.dependencies.filter((d) => idSet.has(d) && d !== task.id);
    if (validDeps.length === 0) {
      independentTaskIds.push(task.id);
    }

    if (task.status === "skipped" || task.status === "completed") {
      continue;
    }

    const unmetDeps = validDeps.filter((depId) => {
      const depStatus = nodeById.get(depId)?.status;
      return depStatus !== "completed" && depStatus !== "skipped";
    });

    if (unmetDeps.length === 0) {
      readyTaskIds.push(task.id);
    } else {
      blockedTaskIds.push(task.id);
    }
  }

  return {
    valid: errors.length === 0,
    executionOrder,
    levels,
    readyTaskIds,
    blockedTaskIds,
    independentTaskIds,
    dependents,
    missingDependencies,
    cycles,
    errors,
  };
}

/**
 * Checks whether a user-supplied ordering of task IDs respects all dependency
 * constraints (every dependency must appear before the task that depends on it).
 */
export function validateManualOrder(
  tasks: DependencyNodeInput[],
  orderedIds: string[]
): { valid: boolean; errors: string[] } {
  const position = new Map<string, number>();
  const errors: string[] = [];

  orderedIds.forEach((id, idx) => {
    position.set(id, idx);
  });

  if (position.size !== tasks.length) {
    errors.push("Reorder list must include every task exactly once.");
    return { valid: false, errors };
  }

  for (const task of tasks) {
    const taskPos = position.get(task.id);
    if (taskPos === undefined) {
      errors.push(`Task "${task.id}" is missing from the requested order.`);
      continue;
    }
    for (const depId of task.dependencies) {
      const depPos = position.get(depId);
      if (depPos !== undefined && depPos > taskPos) {
        errors.push(
          `Cannot place "${task.id}" before its dependency "${depId}".`
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Applies computed topological execution order and derives accurate initial
 * readiness statuses (ready / blocked / skipped) without ever marking tasks
 * completed in Stage 4.
 */
export function applyDependencyStateToTasks(
  tasks: PlannedTaskInput[],
  graph: TaskDependencyGraphResult,
  options?: { planApproved?: boolean }
): PlannedTaskInput[] {
  const orderMap = new Map<string, number>();
  graph.executionOrder.forEach((id, idx) => orderMap.set(id, idx + 1));

  const readySet = new Set(graph.readyTaskIds);
  const blockedSet = new Set(graph.blockedTaskIds);

  return tasks.map((task, idx) => {
    let nextStatus: TaskStatus = task.status;

    if (task.status === "skipped") {
      nextStatus = "skipped";
    } else if (options?.planApproved) {
      nextStatus = "approved";
    } else if (readySet.has(task.id)) {
      nextStatus = "ready";
    } else if (blockedSet.has(task.id)) {
      nextStatus = "blocked";
    } else {
      nextStatus = "pending";
    }

    return {
      ...task,
      executionOrder: orderMap.get(task.id) ?? idx + 1,
      status: nextStatus,
    };
  });
}
