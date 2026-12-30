import type {
  ArchitectureLayerId,
} from "@/lib/codebase/types";
import type {
  ClassifiedIntent,
  IntentCategory,
} from "@/lib/agent/types";
import {
  extractExplicitPathHints,
  extractSearchKeywords,
} from "@/lib/agent/retrieval/code-search";

const LAYER_RULES: Array<{ layer: ArchitectureLayerId; terms: string[] }> = [
  { layer: "auth", terms: ["auth", "login", "signup", "signin", "session", "oauth", "password", "verify"] },
  { layer: "database", terms: ["db", "database", "prisma", "sql", "schema", "migration", "model", "postgres", "neon"] },
  { layer: "api", terms: ["api", "route", "endpoint", "webhook", "handler", "rest"] },
  { layer: "frontend", terms: ["page", "ui", "frontend", "css", "tailwind", "layout", "theme", "responsive"] },
  { layer: "components", terms: ["component", "modal", "dialog", "button", "form", "sidebar", "header", "card"] },
  { layer: "hooks", terms: ["hook", "useeffect", "usestate", "use"] },
  { layer: "services", terms: ["service", "adapter", "registry", "provider", "client"] },
  { layer: "middleware", terms: ["middleware", "proxy", "guard"] },
  { layer: "tests", terms: ["test", "tests", "testing", "spec", "unit", "integration", "e2e"] },
  { layer: "config", terms: ["config", "env", "tsconfig", "package.json", "build", "deploy"] },
  { layer: "documentation", terms: ["readme", "docs", "documentation", "guide"] },
];

function detectLayers(keywords: string[], textLower: string): ArchitectureLayerId[] {
  const found = new Set<ArchitectureLayerId>();
  for (const rule of LAYER_RULES) {
    if (
      rule.terms.some(
        (term) => keywords.includes(term) || textLower.includes(term)
      )
    ) {
      found.add(rule.layer);
    }
  }
  return Array.from(found);
}

function detectCategory(textLower: string): {
  category: IntentCategory;
  requiresCodeChange: boolean;
  confidence: number;
} {
  const trimmed = textLower.trim();
  const startsWithQuestion =
    /^(how|what|where|when|why|which|who|can you explain|could you explain|explain|describe|walk me through|tell me)\b/.test(
      trimmed
    );

  // Testing requests
  if (
    /\b(which tests|what tests|run after changing|test coverage|tests should i run)\b/.test(
      trimmed
    )
  ) {
    return { category: "testing_request", requiresCodeChange: false, confidence: 0.88 };
  }

  // Bug investigation
  if (
    /\b(crash|crashing|error|bug|broken|failing|fails|doesn't work|not working|exception|undefined|null pointer|500|404|stack trace|debug)\b/.test(
      trimmed
    )
  ) {
    return { category: "bug_investigation", requiresCodeChange: false, confidence: 0.85 };
  }

  // Explicit planning requests
  if (
    /\b(plan|roadmap|what needs to change|how should i implement|how would we add|design the|steps to add|architecture plan)\b/.test(
      trimmed
    )
  ) {
    return { category: "planning_request", requiresCodeChange: true, confidence: 0.9 };
  }

  // Refactoring requests
  if (
    /\b(refactor|reusable|clean up|simplify|decouple|extract|reorganize|split this|optimize)\b/.test(
      trimmed
    ) &&
    !startsWithQuestion
  ) {
    return { category: "refactoring", requiresCodeChange: true, confidence: 0.84 };
  }

  // Feature requests (action verbs requesting new functionality)
  if (
    /\b(add|implement|build|create|integrate|support|introduce|enable)\b/.test(
      trimmed
    ) &&
    !startsWithQuestion
  ) {
    return { category: "feature_request", requiresCodeChange: true, confidence: 0.86 };
  }

  // Architecture questions
  if (
    /\b(architecture|data flow|how does .* flow|frontend to backend|layers|overall design|how is .* structured|folder structure|relationships|dependencies)\b/.test(
      trimmed
    )
  ) {
    return { category: "architecture_question", requiresCodeChange: false, confidence: 0.84 };
  }

  // Code explanation
  if (
    /\b(explain|walk through|what does this|how does this)\b/.test(trimmed) &&
    /\b(route|file|function|component|module|adapter|service|api|hook|class|schema|auth)\b/.test(
      trimmed
    )
  ) {
    return { category: "code_explanation", requiresCodeChange: false, confidence: 0.83 };
  }

  // General question
  return { category: "question", requiresCodeChange: false, confidence: startsWithQuestion ? 0.82 : 0.65 };
}

function buildExpectedOutcome(category: IntentCategory): string {
  switch (category) {
    case "feature_request":
      return "Produce a structured, evidence-based implementation plan detailing files, steps, dependencies, risks, and verification without modifying files.";
    case "planning_request":
      return "Produce a clear technical implementation plan grounded in verified repository evidence.";
    case "refactoring":
      return "Produce a safe refactoring plan preserving existing behavior and identifying impacted files and tests.";
    case "bug_investigation":
      return "Identify likely root causes backed by retrieved code evidence, note missing runtime details, and suggest concrete verification steps.";
    case "code_explanation":
      return "Explain the referenced code accurately using verified file excerpts and relationships.";
    case "architecture_question":
      return "Describe the project's actual architecture, layers, entry points, and data flow using scan evidence.";
    case "testing_request":
      return "Identify the most relevant existing tests and testing gaps for the requested area.";
    case "question":
      return "Answer the user's question accurately using verified project evidence.";
  }
}

export function classifyUserIntent(message: string): ClassifiedIntent {
  const cleaned = message.trim();
  const textLower = cleaned.toLowerCase();
  const keywords = extractSearchKeywords(cleaned);
  const relevantFileHints = extractExplicitPathHints(cleaned);
  const relevantLayers = detectLayers(keywords, textLower);
  const { category, requiresCodeChange, confidence } = detectCategory(textLower);

  const constraints: string[] = [
    "Stage 3 read-only mode: do not claim files were edited, created, deleted, or commands executed.",
  ];
  const missingInformation: string[] = [];

  if (
    category === "bug_investigation" &&
    !/\b(error|stack|trace|message|line|status)\b/.test(textLower)
  ) {
    missingInformation.push(
      "No exact error message or stack trace was provided."
    );
  }

  if (
    category === "feature_request" &&
    cleaned.split(/\s+/).length < 6
  ) {
    missingInformation.push(
      "Detailed acceptance criteria and edge-case requirements were not specified."
    );
  }

  return {
    category,
    requiresCodeChange,
    userObjective: cleaned.slice(0, 300),
    relevantFileHints,
    relevantLayers,
    expectedOutcome: buildExpectedOutcome(category),
    constraints,
    missingInformation,
    confidence,
    keywords,
  };
}
