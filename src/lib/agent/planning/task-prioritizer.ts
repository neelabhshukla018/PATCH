import type {
  PlannedTaskInput,
  TaskCategory,
  TaskComplexity,
  TaskPlanPriorityCounts,
  TaskPriority,
} from "@/lib/agent/planning/task-types";
import type { RiskLevel } from "@/lib/agent/types";

const CATEGORY_KEYWORDS: Array<{ category: TaskCategory; terms: RegExp }> = [
  {
    category: "investigation",
    terms: /\b(inspect|investigate|audit|review existing|analyze|understand|explore|identify|locate|check existing)\b/i,
  },
  {
    category: "testing",
    terms: /\b(test|tests|testing|spec|unit test|integration test|e2e|playwright|vitest|jest|verify|assertion)\b/i,
  },
  {
    category: "authentication",
    terms: /\b(auth|authentication|login|logout|signup|password|session|jwt|oauth|permission|role|rbac|access control)\b/i,
  },
  {
    category: "database",
    terms: /\b(prisma|schema|migration|database|db|sql|postgres|table|column|index|seed|model)\b/i,
  },
  {
    category: "api",
    terms: /\b(endpoint|route\.ts|api route|rest|graphql|webhook|handler|request|response|controller)\b/i,
  },
  {
    category: "frontend",
    terms: /\b(ui|component|page|layout|dialog|modal|form|button|css|tailwind|responsive|panel|view|frontend|client)\b/i,
  },
  {
    category: "configuration",
    terms: /\b(config|env|environment|\.env|tsconfig|eslint|next\.config|package\.json|settings|flag)\b/i,
  },
  {
    category: "refactoring",
    terms: /\b(refactor|cleanup|clean up|extract|consolidate|simplify|rename|reorganize|deduplicate)\b/i,
  },
  {
    category: "documentation",
    terms: /\b(docs|documentation|readme|guide|comment|changelog|jsdoc)\b/i,
  },
  {
    category: "infrastructure",
    terms: /\b(deploy|deployment|ci|cd|docker|pipeline|monitoring|logging|cache|queue|infra|cron)\b/i,
  },
];

export function inferTaskCategory(text: string, filePaths: string[] = []): TaskCategory {
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.terms.test(text)) {
      return rule.category;
    }
  }

  const joinedPaths = filePaths.join(" ").toLowerCase();
  if (joinedPaths.includes("prisma/") || joinedPaths.includes("migration")) {
    return "database";
  }
  if (joinedPaths.includes("test") || joinedPaths.includes(".spec.")) {
    return "testing";
  }
  if (joinedPaths.includes("/api/") || joinedPaths.endsWith("route.ts")) {
    return "api";
  }
  if (
    joinedPaths.includes("/components/") ||
    joinedPaths.endsWith(".tsx") ||
    joinedPaths.endsWith(".css")
  ) {
    return "frontend";
  }
  if (joinedPaths.endsWith(".md")) {
    return "documentation";
  }
  return "backend";
}

export function inferTaskPriority(input: {
  category: TaskCategory;
  riskLevel: RiskLevel;
  dependentCount: number;
  title: string;
}): TaskPriority {
  if (
    input.riskLevel === "high" ||
    input.category === "authentication" ||
    (input.category === "database" && input.dependentCount >= 1) ||
    /\b(security|critical|blocking|core)\b/i.test(input.title)
  ) {
    return "critical";
  }

  if (
    input.category === "investigation" ||
    input.category === "testing" ||
    input.dependentCount >= 2 ||
    input.riskLevel === "medium"
  ) {
    return "high";
  }

  if (input.category === "documentation" || input.category === "refactoring") {
    return "low";
  }

  return "medium";
}

export function inferTaskComplexity(input: {
  description: string;
  fileCount: number;
  riskLevel: RiskLevel;
}): TaskComplexity {
  if (
    input.fileCount >= 4 ||
    input.description.length > 420 ||
    (input.riskLevel === "high" && input.fileCount >= 2)
  ) {
    return "large";
  }
  if (input.fileCount <= 1 && input.description.length < 180 && input.riskLevel === "low") {
    return "small";
  }
  if (input.fileCount === 0 && input.description.length < 60) {
    return "unknown";
  }
  return "medium";
}

export function computeOverallComplexity(
  tasks: Array<{ complexity: TaskComplexity; status?: string }>
): TaskComplexity {
  const active = tasks.filter((t) => t.status !== "skipped");
  if (active.length === 0) return "unknown";

  let score = 0;
  for (const task of active) {
    if (task.complexity === "small") score += 1;
    else if (task.complexity === "medium") score += 2;
    else if (task.complexity === "large") score += 4;
    else score += 2;
  }

  if (score <= 3 && active.length <= 2) return "small";
  if (score <= 10) return "medium";
  return "large";
}

export function computePriorityCounts(
  tasks: Array<{ priority: TaskPriority; status?: string }>
): TaskPlanPriorityCounts {
  const counts: TaskPlanPriorityCounts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  for (const task of tasks) {
    if (task.status === "skipped") continue;
    counts[task.priority] += 1;
  }
  return counts;
}

export function prioritizeTasks(tasks: PlannedTaskInput[]): PlannedTaskInput[] {
  const dependentCounts = new Map<string, number>();
  for (const task of tasks) {
    for (const dep of task.dependencies) {
      dependentCounts.set(dep, (dependentCounts.get(dep) ?? 0) + 1);
    }
  }

  return tasks.map((task) => ({
    ...task,
    priority:
      task.priority ??
      inferTaskPriority({
        category: task.category,
        riskLevel: task.riskLevel,
        dependentCount: dependentCounts.get(task.id) ?? 0,
        title: task.title,
      }),
  }));
}
