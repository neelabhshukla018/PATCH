import crypto from "node:crypto";
import type { ProjectSource } from "@/lib/projects/types";
import type { ProjectIntelligence, ScanStatus } from "@/lib/codebase/types";
import type {
  AffectedFileAssessment,
  ProjectWideImpactAnalysis,
  SourceEvidence,
} from "@/lib/codebase/change-understanding-types";
import { analyzeProjectWideChange } from "@/lib/agent/intelligence/change-understanding-engine";
import {
  buildMultiLayerContextBundle,
  redactSecretsFromContext,
  type ConversationDecisionSnapshot,
  type ExecutionContextSnapshot,
  type MultiLayerContextBundle,
  type TaskContextSnapshot,
} from "@/lib/agent/intelligence/context-engine";
import {
  computeCriticalPath,
  resolveTaskDependencies,
} from "@/lib/agent/planning/dependency-resolver";
import {
  STAGE10_2_READ_ONLY_NOTICE,
  type AdvancedEngineeringPlan,
  type ArchitecturalDecisionRecord,
  type EngineeringArchitecturalContext,
  type EngineeringComplexityLevel,
  type EngineeringComplexitySummary,
  type EngineeringImplementationStrategy,
  type EngineeringPlanValidationChecks,
  type EngineeringPlanValidationReport,
  type EngineeringRiskLevel,
  type EngineeringRiskSummary,
  type EngineeringTask,
  type EngineeringUserDecision,
  type RequirementCategory,
  type StructuredRequirement,
} from "@/lib/agent/planning/engineering-plan-types";
import type {
  TaskCategory,
  TaskComplexity,
  TaskFileReference,
  TaskPriority,
} from "@/lib/agent/planning/task-types";

export interface GenerateAdvancedEngineeringPlanInput {
  projectId: string;
  projectSource: ProjectSource;
  request: string;
  title?: string;
  intelligence: ProjectIntelligence | null;
  scanStatus?: ScanStatus;
  impactAnalysis?: ProjectWideImpactAnalysis;
  recentFileOperations?: Array<{
    path: string;
    createdAt: Date | string;
    status: string;
  }>;
  targetFiles?: string[];
  conversationDecisions?: ConversationDecisionSnapshot[];
  activeTask?: TaskContextSnapshot | null;
  activeExecution?: ExecutionContextSnapshot | null;
  userDecisionResolutions?: Record<string, { selectedOptionId?: string | null; status: "submitted" | "skipped" }>;
}

const RISK_RANK: Record<EngineeringRiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

function maxRisk(a: EngineeringRiskLevel, b: EngineeringRiskLevel): EngineeringRiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

function toStage4Complexity(c: EngineeringComplexityLevel): TaskComplexity {
  return c === "extra_large" ? "large" : c;
}

function mapRequirementToTaskCategory(
  cat: RequirementCategory,
  text: string
): TaskCategory {
  if (cat === "security") {
    if (/\b(auth|token|jwt|session|login|password|middleware|rbac|permission)\b/i.test(text)) {
      return "authentication";
    }
    return "backend";
  }
  if (cat === "testing") return "testing";
  if (cat === "configuration") return "configuration";
  if (cat === "documentation") return "documentation";
  if (cat === "infrastructure") return "infrastructure";
  if (cat === "refactor") return "refactoring";
  if (/\b(ui|component|page|modal|dialog|layout|form|frontend|css|tailwind)\b/i.test(text)) {
    return "frontend";
  }
  if (/\b(prisma|schema|migration|database|sql|table|model)\b/i.test(text)) {
    return "database";
  }
  if (/\b(api|route|endpoint|handler|response|status|middleware)\b/i.test(text)) {
    return "api";
  }
  return "backend";
}

function classifyRequirementCategory(clause: string): RequirementCategory {
  if (/\b(test|tests|testing|spec|unit|integration|e2e|coverage|assert|expired|malformed|valid|missing token)\b/i.test(clause)) {
    return "testing";
  }
  if (/\b(auth|authenticate|authentication|authorize|authorization|middleware|protect|guard|rbac|permission|security|csrf|cors|rate[- ]?limit|token|jwt|session)\b/i.test(clause)) {
    return "security";
  }
  if (/\b(fix|bug|broken|error|crash|regression|issue|debug|resolve)\b/i.test(clause)) {
    return "bug_fix";
  }
  if (/\b(refactor|restructure|reorganize|extract|rename|decouple|simplify|clean\s?up)\b/i.test(clause)) {
    return "refactor";
  }
  if (/\b(perf|performance|optimiz|cache|latency|speed|memory|bundle)\b/i.test(clause)) {
    return "performance";
  }
  if (/\b(config|configure|configuration|env|environment|settings|tsconfig|eslint)\b/i.test(clause)) {
    return "configuration";
  }
  if (/\b(doc|docs|documentation|readme|guide|comment|changelog|openapi|swagger)\b/i.test(clause)) {
    return "documentation";
  }
  if (/\b(deploy|ci|cd|docker|pipeline|monitoring|logging|infra|cron|queue)\b/i.test(clause)) {
    return "infrastructure";
  }
  return "feature";
}

function splitRequestIntoClauses(rawRequest: string): string[] {
  const cleaned = redactSecretsFromContext(rawRequest.trim())
    .replace(/\s+/g, " ")
    .replace(/[.;]\s*$/g, "");

  if (!cleaned) return [];

  // Split on semicolons, newlines, numbered bullets, or ", and " / " and " when clauses are meaningful
  const primaryParts = cleaned
    .split(/(?:;\s*|\n+|,\s+and\s+|\s+and\s+(?=(?:add|create|update|modify|protect|secure|implement|fix|refactor|remove|delete|write|validate|ensure|configure|document|optimize|extract|expose|handle|support|enforce|check|verify)\b))/i)
    .map((s) => s.trim().replace(/^[•\-*\d.)]+\s*/, "").replace(/,$/, ""))
    .filter((s) => s.length >= 6);

  if (primaryParts.length === 0) return [cleaned];

  // Avoid over-fragmenting a short simple sentence
  if (primaryParts.length > 8) {
    return primaryParts.slice(0, 8);
  }
  return primaryParts;
}

function detectTestRunnerCommand(intelligence: ProjectIntelligence | null): string {
  const scripts = intelligence?.testingInfrastructure?.testScripts ?? {};
  if (scripts.test) return "npm test";
  const scriptKeys = Object.keys(scripts);
  if (scriptKeys.length > 0) return `npm run ${scriptKeys[0]}`;
  const frameworks = intelligence?.testingInfrastructure?.frameworks ?? [];
  if (frameworks.some((f) => /vitest/i.test(f))) return "npx vitest run";
  if (frameworks.some((f) => /jest/i.test(f))) return "npx jest";
  if (frameworks.some((f) => /node/i.test(f))) return "node --test";
  return "Run the project test suite (no test script detected in scan)";
}

function getRelevantFilesForClause(
  clause: string,
  category: RequirementCategory,
  impact: ProjectWideImpactAnalysis
): {
  files: AffectedFileAssessment[];
  evidence: SourceEvidence[];
} {
  const lower = clause.toLowerCase();
  const matched = new Map<string, AffectedFileAssessment>();

  const candidates =
    category === "testing"
      ? [...impact.relatedTests, ...impact.directlyAffectedFiles]
      : category === "configuration"
        ? [...impact.relatedConfigurationFiles, ...impact.relatedDependencyFiles, ...impact.directlyAffectedFiles]
        : category === "documentation"
          ? [...impact.relatedDocumentationFiles, ...impact.directlyAffectedFiles]
          : [...impact.directlyAffectedFiles, ...impact.indirectlyAffectedFiles.slice(0, 8)];

  // Score candidates against clause tokens
  const clauseTokens = lower
    .split(/[^a-z0-9_/]+/)
    .filter((t) => t.length >= 3);

  for (const file of candidates) {
    const haystack = `${file.filePath} ${file.symbols.join(" ")} ${file.routes.join(" ")} ${file.relationship}`.toLowerCase();
    const tokenMatch = clauseTokens.some((tok) => haystack.includes(tok));
    const isDirect = file.impactKind === "direct";
    const isTestMatch = category === "testing" && file.category === "test";

    if (tokenMatch || isDirect || isTestMatch) {
      matched.set(file.filePath, file);
    }
  }

  // Fallback to top direct files so requirements stay grounded in impact analysis
  if (matched.size === 0 && impact.directlyAffectedFiles.length > 0) {
    for (const file of impact.directlyAffectedFiles.slice(0, 3)) {
      matched.set(file.filePath, file);
    }
  }

  const files = Array.from(matched.values()).slice(0, 8);
  const evidence: SourceEvidence[] = [];
  for (const f of files) {
    for (const ev of f.evidence.slice(0, 2)) {
      evidence.push(ev);
    }
  }

  return { files, evidence: evidence.slice(0, 12) };
}

function deriveRequirementAcceptanceCriteria(
  clause: string,
  category: RequirementCategory,
  routes: string[],
  impact: ProjectWideImpactAnalysis
): string[] {
  const criteria: string[] = [];
  const lower = clause.toLowerCase();

  if (category === "testing") {
    const scenarios: string[] = [];
    if (lower.includes("missing")) scenarios.push("missing input/credentials");
    if (lower.includes("malformed") || lower.includes("invalid")) scenarios.push("malformed or invalid input");
    if (lower.includes("expired")) scenarios.push("expired tokens/credentials");
    if (lower.includes("valid")) scenarios.push("valid input/credentials");

    if (scenarios.length > 0) {
      criteria.push(`Automated tests explicitly cover: ${scenarios.join(", ")}.`);
    } else {
      criteria.push(`Automated tests verify the behavior described in: "${clause}".`);
    }
    criteria.push("All new and existing tests pass without regressions.");
    return criteria;
  }

  if (category === "security") {
    if (routes.length > 0) {
      criteria.push(
        `Protected route(s) (${routes.join(", ")}) reject unauthorized requests with appropriate HTTP error status (e.g., 401/403).`
      );
    } else {
      criteria.push(`Security control enforces the requirement: "${clause}".`);
    }
    criteria.push("Authorized requests continue to succeed with expected response contract.");
    criteria.push("Secrets or sensitive token details are never leaked in error responses or logs.");
    return criteria;
  }

  if (category === "bug_fix") {
    criteria.push(`Root cause addressed so "${clause}" no longer reproduces.`);
    criteria.push("Regression check confirms existing unaffected behavior remains intact.");
    return criteria;
  }

  if (category === "refactor") {
    criteria.push(`Code structure matches "${clause}" without changing external contracts unless requested.`);
    criteria.push("All existing importers and tests remain compatible.");
    return criteria;
  }

  if (routes.length > 0) {
    criteria.push(
      `Route(s) ${routes.join(", ")} satisfy the requested behavior: "${clause}".`
    );
  } else {
    criteria.push(`Implementation satisfies the stated requirement: "${clause}".`);
  }

  if (impact.relatedTests.length > 0) {
    criteria.push("Existing related test suites pass after the change.");
  }

  return criteria;
}

export function extractRequirements(
  originalRequest: string,
  impact: ProjectWideImpactAnalysis
): StructuredRequirement[] {
  const safeOriginal = redactSecretsFromContext(originalRequest.trim());
  const clauses = splitRequestIntoClauses(safeOriginal);
  const requirements: StructuredRequirement[] = [];

  clauses.forEach((clause, index) => {
    const reqId = `REQ-${index + 1}`;
    const category = classifyRequirementCategory(clause);
    const { files, evidence } = getRelevantFilesForClause(clause, category, impact);
    const relatedSymbols = Array.from(new Set(files.flatMap((f) => f.symbols))).slice(0, 12);
    const relatedRoutes = Array.from(
      new Set([
        ...impact.requestSummary.mentionedRoutes,
        ...files.flatMap((f) => f.routes),
      ])
    ).slice(0, 8);
    const relatedServices = Array.from(
      new Set(
        files
          .filter((f) => /service|controller|middleware|handler|auth/i.test(f.filePath))
          .map((f) => f.filePath)
      )
    ).slice(0, 6);

    const priority: TaskPriority =
      category === "security" || category === "bug_fix"
        ? "critical"
        : category === "testing" || impact.relatedRoutes.length > 0
          ? "high"
          : category === "documentation"
            ? "low"
            : "medium";

    let riskLevel: EngineeringRiskLevel = "low";
    for (const f of files) {
      riskLevel = maxRisk(riskLevel, f.riskLevel);
    }
    if (category === "security" && relatedRoutes.length > 0) {
      riskLevel = maxRisk(riskLevel, "high");
    }
    if (category === "testing" && files.every((f) => f.category === "test")) {
      riskLevel = "low";
    }

    const assumptions: string[] = [];
    const uncertainties: string[] = [];
    if (impact.freshness.status !== "current") {
      uncertainties.push(
        `Project scan freshness is "${impact.freshness.status}": ${impact.freshness.staleReason ?? "re-scan recommended for full certainty."}`
      );
    }
    if (impact.unresolvedRelationships.length > 0) {
      uncertainties.push(
        `${impact.unresolvedRelationships.length} unresolved relationship(s) in static analysis may hide additional dependents.`
      );
    }
    if (files.length === 0) {
      assumptions.push(
        "No existing file matched this requirement directly; implementation may require creating a new module."
      );
    }

    // Testing requirements depend on preceding non-test requirements
    const dependencies =
      category === "testing"
        ? requirements
            .filter((r) => r.category !== "testing")
            .map((r) => r.id)
        : [];

    requirements.push({
      id: reqId,
      originalIntent: safeOriginal,
      normalizedDescription: clause.charAt(0).toUpperCase() + clause.slice(1),
      category,
      priority,
      acceptanceCriteria: deriveRequirementAcceptanceCriteria(
        clause,
        category,
        relatedRoutes,
        impact
      ),
      affectedFiles: files.map((f) => f.filePath),
      relatedSymbols,
      relatedRoutes,
      relatedServices,
      dependencies,
      assumptions,
      uncertainties,
      riskLevel,
      sourceEvidence: evidence,
    });
  });

  return requirements;
}

function buildSpecificTaskTitle(
  req: StructuredRequirement,
  primaryFile: string | null,
  impact: ProjectWideImpactAnalysis
): string {
  const routes = req.relatedRoutes;
  const routeSuffix = routes.length > 0 ? ` (${routes[0]})` : "";
  const fileSuffix = primaryFile ? ` in ${primaryFile}` : "";

  if (req.category === "security") {
    if (/middleware/i.test(req.normalizedDescription)) {
      return `Implement authentication/security middleware${fileSuffix}`;
    }
    if (/protect|guard|apply|attach/i.test(req.normalizedDescription) && routes.length > 0) {
      return `Protect ${routes[0]} route handler with guard middleware${fileSuffix}`;
    }
    return `Enforce security requirement${routeSuffix}${fileSuffix}`;
  }

  if (req.category === "testing") {
    const scenarios = req.normalizedDescription
      .replace(/^add\s+tests?\s+(for\s+)?/i, "")
      .replace(/^write\s+tests?\s+(for\s+)?/i, "")
      .trim();
    const target = primaryFile ?? (routes[0] || "affected behavior");
    return `Add automated verification tests for ${scenarios || target}`.slice(0, 140);
  }

  if (req.category === "bug_fix") {
    return `Resolve defect: ${req.normalizedDescription}${fileSuffix}`.slice(0, 140);
  }

  if (req.category === "refactor") {
    return `Refactor ${primaryFile ?? "target module"}: ${req.normalizedDescription}`.slice(0, 140);
  }

  if (req.category === "configuration") {
    return `Update configuration${fileSuffix} for ${req.normalizedDescription}`.slice(0, 140);
  }

  if (req.category === "documentation") {
    return `Document ${routes[0] ?? primaryFile ?? "changes"}: ${req.normalizedDescription}`.slice(0, 140);
  }

  const label = req.normalizedDescription.slice(0, 95);
  return `${label}${impact.directlyAffectedFiles.length > 0 && primaryFile && !label.includes(primaryFile) ? ` (${primaryFile})` : ""}`.slice(0, 140);
}

function estimateTaskComplexity(
  fileCount: number,
  riskLevel: EngineeringRiskLevel,
  category: RequirementCategory
): EngineeringComplexityLevel {
  if (fileCount >= 6 || (riskLevel === "critical" && fileCount >= 4)) {
    return "extra_large";
  }
  if (fileCount >= 3 || riskLevel === "high" || riskLevel === "critical") {
    return "large";
  }
  if (fileCount <= 1 && (category === "documentation" || category === "configuration" || riskLevel === "low")) {
    return "small";
  }
  return "medium";
}

function toTaskFileReferences(
  filePaths: string[],
  impact: ProjectWideImpactAnalysis,
  proposedNewPath?: { path: string; reason: string } | null
): TaskFileReference[] {
  const knownFiles = new Map<string, AffectedFileAssessment>();
  for (const f of [
    ...impact.directlyAffectedFiles,
    ...impact.indirectlyAffectedFiles,
    ...impact.relatedTests,
    ...impact.relatedConfigurationFiles,
    ...impact.relatedDependencyFiles,
    ...impact.relatedDocumentationFiles,
  ]) {
    knownFiles.set(f.filePath, f);
  }

  const refs: TaskFileReference[] = [];
  const seen = new Set<string>();

  for (const fp of filePaths) {
    if (seen.has(fp)) continue;
    seen.add(fp);
    const hit = knownFiles.get(fp);
    if (hit) {
      refs.push({
        path: fp,
        status: hit.impactKind === "direct" ? "verified_existing" : "potentially_affected",
        reason: hit.explanation,
      });
    } else {
      refs.push({
        path: fp,
        status: "newly_proposed",
        reason: "Proposed file path not present in the current project scan.",
      });
    }
  }

  if (proposedNewPath && !seen.has(proposedNewPath.path)) {
    refs.push({
      path: proposedNewPath.path,
      status: "newly_proposed",
      reason: proposedNewPath.reason,
    });
  }

  return refs;
}

function suggestNewTestPath(
  impact: ProjectWideImpactAnalysis,
  intelligence: ProjectIntelligence | null
): string {
  const existingTest = impact.relatedTests[0]?.filePath ?? intelligence?.testingInfrastructure?.testFiles[0];
  if (existingTest) {
    if (existingTest.includes("/")) {
      const dir = existingTest.slice(0, existingTest.lastIndexOf("/"));
      const routeSlug = impact.requestSummary.mentionedRoutes[0]
        ?.replace(/[^a-zA-Z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "change";
      const ext = existingTest.endsWith(".ts") ? ".ts" : existingTest.endsWith(".mjs") ? ".mjs" : ".js";
      return `${dir}/${routeSlug}.test${ext}`;
    }
  }
  const hasTs = intelligence?.languages?.some((l) => /typescript/i.test(l.language));
  return hasTs ? "tests/integration.test.ts" : "tests/integration.test.js";
}

function generateArchitectureAndUserDecisions(input: {
  request: string;
  requirements: StructuredRequirement[];
  impact: ProjectWideImpactAnalysis;
  intelligence: ProjectIntelligence | null;
  resolutions?: Record<string, { selectedOptionId?: string | null; status: "submitted" | "skipped" }>;
}): {
  architecturalDecisions: ArchitecturalDecisionRecord[];
  userDecisions: EngineeringUserDecision[];
} {
  const { request, requirements, impact, intelligence, resolutions } = input;
  const architecturalDecisions: ArchitecturalDecisionRecord[] = [];
  const userDecisions: EngineeringUserDecision[] = [];
  const lower = request.toLowerCase();

  // Confirmed architectural fact from existing codebase scan
  if (intelligence) {
    const fw = intelligence.technologies.map((t) => t.name).join(", ") || "detected stack";
    const testFw = intelligence.testingInfrastructure?.frameworks.join(", ") || "no pre-configured runner detected";
    architecturalDecisions.push({
      id: "ARCH-1",
      title: "Align with existing project stack and structure",
      status: "confirmed",
      decision: `Follow existing ${fw} conventions and test tooling (${testFw}).`,
      rationale: "Confirmed from the latest Stage 2 codebase intelligence snapshot; avoids introducing conflicting frameworks.",
      alternatives: [
        {
          option: `Use existing ${fw} architecture`,
          pros: ["Consistent with existing files and imports", "Minimal regression risk", "Zero extra dependencies"],
          cons: ["Constrained by existing module boundaries"],
        },
        {
          option: "Introduce a parallel framework or pattern",
          pros: ["Could offer newer ergonomics"],
          cons: ["Contradicts project architecture", "Increases maintenance burden and bundle/dependency footprint"],
        },
      ],
      affectedFiles: impact.directlyAffectedFiles.slice(0, 5).map((f) => f.filePath),
      alignedWithArchitecture: true,
      evidence: [
        `Scan ${intelligence.scanId} (${intelligence.completeness}) indexed ${intelligence.statistics.totalFilesIndexed} file(s).`,
      ],
    });
  }

  // Detect existing auth/middleware files in project
  const existingAuthFiles = (intelligence?.architecture.layers ?? [])
    .filter((l) => l.id === "auth" || l.id === "middleware")
    .flatMap((l) => l.files);
  const requestsAuthMiddleware =
    requirements.some((r) => r.category === "security") &&
    /\b(auth|token|jwt|middleware|protect)\b/i.test(lower);

  if (requestsAuthMiddleware) {
    if (existingAuthFiles.length > 0) {
      architecturalDecisions.push({
        id: "ARCH-2",
        title: "Reuse existing authentication/middleware layer",
        status: "confirmed",
        decision: `Extend existing auth/middleware module(s): ${existingAuthFiles.slice(0, 3).join(", ")}.`,
        rationale: "Project scan confirms an existing auth/middleware layer; reusing it prevents fragmented security logic.",
        alternatives: [],
        affectedFiles: existingAuthFiles.slice(0, 3),
        alignedWithArchitecture: true,
        evidence: [`Architecture layer contains: ${existingAuthFiles.slice(0, 3).join(", ")}.`],
      });
    } else {
      // Genuine architectural decision: no auth strategy found in codebase!
      const mentionsJwtExplicitly = /\b(jwt|jsonwebtoken|bearer)\b/i.test(lower);
      if (!mentionsJwtExplicitly) {
        const res = resolutions?.["DEC-AUTH-STRATEGY"];
        const secReqIds = requirements
          .filter((r) => r.category === "security")
          .map((r) => r.id);

        userDecisions.push({
          id: "DEC-AUTH-STRATEGY",
          question: "Which authentication verification strategy should the new middleware enforce?",
          whyItMatters:
            "The scan found no existing authentication middleware module in this project. The verification strategy determines required headers, secrets/env vars, expiration handling, and whether new packages are needed.",
          essential: true,
          options: [
            {
              id: "jwt_bearer",
              label: "Signed JWT Bearer Token",
              description: "Verify Authorization: Bearer <token> using a secret/public key with expiration (exp) validation.",
              pros: ["Stateless and standard for REST APIs", "Supports expiration and claims out of the box"],
              cons: ["Requires secret key configuration and token issuance flow"],
              consequences: "Middleware reads an auth secret env var and rejects missing, malformed, or expired tokens with 401.",
              recommended: true,
            },
            {
              id: "opaque_api_key",
              label: "API Key Header",
              description: "Validate an x-api-key or Bearer key against a configured allowlist or database store.",
              pros: ["Simple to implement with zero extra dependencies", "Easy to rotate per client"],
              cons: ["Does not natively carry user claims or expiration without storage"],
              consequences: "Middleware compares header token using timing-safe comparison; expired-token tests require a TTL store.",
            },
            {
              id: "session_cookie",
              label: "Server-side Session Cookie",
              description: "Verify an HTTP-only session cookie against server-side session storage.",
              pros: ["Instant server-side revocation", "Browser-friendly with HttpOnly/SameSite"],
              cons: ["Requires session store wiring and CSRF protection"],
              consequences: "Adds session lookup dependency and cookie handling to the protected route.",
            },
          ],
          recommendedOptionId: "jwt_bearer",
          affectedRequirementIds: secReqIds,
          affectedTaskIds: [],
          status: res ? res.status : "pending",
          selectedOptionId: res?.selectedOptionId ?? null,
        });
      }
    }
  }

  // Genuine ambiguity decision from Stage 10.1
  if (impact.ambiguity.isAmbiguous && impact.directlyAffectedFiles.length === 0) {
    const res = resolutions?.["DEC-TARGET-SCOPE"];
    userDecisions.push({
      id: "DEC-TARGET-SCOPE",
      question: "Which module or endpoint should this request target?",
      whyItMatters:
        "Stage 10.1 impact analysis found no matching files, routes, or symbols in the current scan. Proceeding without confirming scope risks modifying the wrong file.",
      essential: true,
      options: [
        {
          id: "specify_existing",
          label: "Target an existing file or route",
          description: "I will provide the exact file path or route to modify.",
          pros: ["Prevents unnecessary new files", "Produces accurate dependency tracing"],
          cons: ["Requires clarifying the path first"],
          consequences: "Re-runs impact analysis scoped to the specified file before execution.",
          recommended: true,
        },
        {
          id: "create_new_module",
          label: "Create a new module from scratch",
          description: "Treat the request as net-new functionality outside existing matched files.",
          pros: ["Does not alter existing unrelated code"],
          cons: ["May duplicate existing helpers if the scan is stale"],
          consequences: "Planner proposes new files and marks them as newly_proposed.",
        },
        {
          id: "rescan_first",
          label: "Refresh codebase scan first",
          description: "Re-scan the project to index recently added files before deciding.",
          pros: ["Eliminates stale-scan blind spots"],
          cons: ["Takes one extra scan step before planning"],
          consequences: "Updates Stage 2 intelligence so impact analysis can locate target files.",
        },
      ],
      recommendedOptionId: "specify_existing",
      affectedRequirementIds: requirements.map((r) => r.id),
      affectedTaskIds: [],
      status: res ? res.status : "pending",
      selectedOptionId: res?.selectedOptionId ?? null,
    });
  }

  // Database migration decision when schema files are directly impacted
  const touchesSchema = impact.directlyAffectedFiles.some((f) =>
    /schema\.prisma|migrations?\/|\.sql$/i.test(f.filePath)
  );
  if (touchesSchema) {
    const res = resolutions?.["DEC-DB-MIGRATION"];
    userDecisions.push({
      id: "DEC-DB-MIGRATION",
      question: "How should database schema changes be rolled out?",
      whyItMatters:
        "Impact analysis shows database schema files are directly affected. Schema updates carry backward-compatibility and rollback risk.",
      essential: false,
      options: [
        {
          id: "additive_migration",
          label: "Additive backward-compatible migration",
          description: "Add new nullable columns/tables first so existing code keeps running.",
          pros: ["Safe zero-downtime rollout", "Easy rollback"],
          cons: ["May require a follow-up cleanup step later"],
          consequences: "Generates a non-destructive migration step before application code changes.",
          recommended: true,
        },
        {
          id: "direct_alter",
          label: "Direct schema modification",
          description: "Apply the target schema structure in a single migration.",
          pros: ["Simpler single-step schema state"],
          cons: ["Higher risk if existing rows or queries depend on old fields"],
          consequences: "Requires verification against existing data and coordinated deployment.",
        },
      ],
      recommendedOptionId: "additive_migration",
      affectedRequirementIds: requirements.map((r) => r.id),
      affectedTaskIds: [],
      status: res ? res.status : "pending",
      selectedOptionId: res?.selectedOptionId ?? null,
    });
  }

  return { architecturalDecisions, userDecisions };
}

function generateTasksFromRequirements(input: {
  requirements: StructuredRequirement[];
  impact: ProjectWideImpactAnalysis;
  intelligence: ProjectIntelligence | null;
  userDecisions: EngineeringUserDecision[];
}): EngineeringTask[] {
  const { requirements, impact, intelligence, userDecisions } = input;
  const tasks: EngineeringTask[] = [];
  const testCommand = detectTestRunnerCommand(intelligence);
  const essentialUnresolvedDecisions = userDecisions.filter(
    (d) => d.essential && d.status === "pending"
  );

  // Map requirement IDs -> generated task IDs for dependency chaining
  const reqToTaskIds = new Map<string, string[]>();
  const primaryRoute = impact.requestSummary.mentionedRoutes[0] ?? null;
  const primaryDirectFile = impact.directlyAffectedFiles[0]?.filePath ?? null;

  // Task 1: Evidence & verification baseline when scan is stale/incomplete or critical risk
  const implTaskIds: string[] = [];
  const reqIdsByTask = new Map<string, string[]>();

  requirements.forEach((req, idx) => {
    const taskId = `TASK-${idx + 1}`;
    const isTest = req.category === "testing";
    const isSecurity = req.category === "security";
    const primaryFile = req.affectedFiles[0] ?? primaryDirectFile;

    let proposedNewPath: { path: string; reason: string } | null = null;
    if (isTest && req.affectedFiles.every((f) => !/test|spec/i.test(f))) {
      proposedNewPath = {
        path: suggestNewTestPath(impact, intelligence),
        reason: "Proposed new test file based on project test conventions to cover the requested scenarios.",
      };
    } else if (
      isSecurity &&
      /middleware/i.test(req.normalizedDescription) &&
      !req.affectedFiles.some((f) => /middleware|auth/i.test(f))
    ) {
      const hasTs = intelligence?.languages?.some((l) => /typescript/i.test(l.language));
      proposedNewPath = {
        path: hasTs ? "src/middleware/auth.ts" : "middleware/auth.js",
        reason: "No existing auth middleware module was found in the scan; proposed new middleware file.",
      };
    }

    const fileRefs = toTaskFileReferences(
      req.affectedFiles,
      impact,
      proposedNewPath
    );

    const dependencies: string[] = [];
    for (const depReqId of req.dependencies) {
      const upstreamTasks = reqToTaskIds.get(depReqId) ?? [];
      for (const ut of upstreamTasks) {
        if (!dependencies.includes(ut) && ut !== taskId) {
          dependencies.push(ut);
        }
      }
    }

    const title = buildSpecificTaskTitle(req, primaryFile, impact);
    const objective = req.normalizedDescription;
    const riskLevel = req.riskLevel;
    const complexity = estimateTaskComplexity(fileRefs.length, riskLevel, req.category);

    const blockedByDecisionIds = essentialUnresolvedDecisions
      .filter((d) => d.affectedRequirementIds.includes(req.id))
      .map((d) => d.id);

    for (const d of userDecisions) {
      if (d.affectedRequirementIds.includes(req.id) && !d.affectedTaskIds.includes(taskId)) {
        d.affectedTaskIds.push(taskId);
      }
    }

    const requiresApproval =
      riskLevel === "high" ||
      riskLevel === "critical" ||
      isSecurity ||
      fileRefs.some((f) => /schema\.prisma|package\.json/i.test(f.path));
    const approvalReason = requiresApproval
      ? isSecurity
        ? "Security-sensitive change affecting access control or authentication flow."
        : riskLevel === "critical" || riskLevel === "high"
          ? `Classified as ${riskLevel} risk based on Stage 10.1 impact analysis.`
          : "Modifies shared schema or dependency manifest."
      : null;

    const verificationCommands = isTest
      ? [testCommand]
      : primaryRoute
        ? [`Verify ${primaryRoute} behavior with ${testCommand}`]
        : [testCommand];

    const expectedOutputs = isTest
      ? [
          `Automated test coverage in ${proposedNewPath?.path ?? primaryFile ?? "the project test suite"}`,
          "Passing test output covering all requested scenarios",
        ]
      : [
          `Updated ${fileRefs.map((f) => f.path).slice(0, 3).join(", ") || "target module"} implementing ${objective}`,
        ];

    const descriptionParts = [
      `Objective: ${objective}.`,
      req.relatedRoutes.length > 0
        ? `Target route(s): ${req.relatedRoutes.join(", ")}.`
        : null,
      fileRefs.length > 0
        ? `Affected file(s): ${fileRefs.map((f) => `${f.path} [${f.status}]`).join(", ")}.`
        : "No existing files matched directly; confirm target path before implementation.",
      req.sourceEvidence.length > 0
        ? `Evidence: ${req.sourceEvidence[0].explanation}`
        : null,
    ].filter(Boolean);

    tasks.push({
      taskId,
      title,
      description: descriptionParts.join(" "),
      objective,
      taskType: mapRequirementToTaskCategory(req.category, req.normalizedDescription),
      priority: req.priority,
      affectedFiles: fileRefs,
      relevantSourceEvidence: req.sourceEvidence,
      requiredDependencies: dependencies,
      expectedOutputs,
      acceptanceCriteria: req.acceptanceCriteria,
      verificationCommands,
      verification: verificationCommands.join(" && "),
      riskClassification: riskLevel,
      riskReason:
        fileRefs.length > 0
          ? `Assessed from ${fileRefs.length} affected file(s) and Stage 10.1 impact evidence (${riskLevel}).`
          : `Assessed from requirement category "${req.category}" (${riskLevel}).`,
      estimatedComplexity: complexity,
      complexity: toStage4Complexity(complexity),
      requiresApproval,
      approvalReason,
      requirementIds: [req.id],
      blockedByDecisionIds,
      executionOrder: idx + 1,
      status:
        blockedByDecisionIds.length > 0 || dependencies.length > 0
          ? "blocked"
          : "ready",
    });

    reqToTaskIds.set(req.id, [taskId]);
    reqIdsByTask.set(taskId, [req.id]);
    if (!isTest) implTaskIds.push(taskId);
  });

  // Final verification task dependent on all generated tasks (only if >= 2 tasks exist)
  if (tasks.length >= 2) {
    const verifyTaskId = `TASK-${tasks.length + 1}`;
    const allPrevIds = tasks.map((t) => t.taskId);
    const affectedForVerify = Array.from(
      new Set([
        ...impact.relatedTests.map((t) => t.filePath),
        ...impact.directlyAffectedFiles.slice(0, 3).map((f) => f.filePath),
      ])
    ).slice(0, 6);

    tasks.push({
      taskId: verifyTaskId,
      title: `Run final verification suite for ${primaryRoute ?? "planned changes"}`,
      description: `Execute the project's test and type/lint verification checks across all ${tasks.length} planned task(s) to confirm acceptance criteria are met with no regressions.`,
      objective: "Verify all planned changes together and confirm zero regressions.",
      taskType: "testing",
      priority: "high",
      affectedFiles: toTaskFileReferences(affectedForVerify, impact, null),
      relevantSourceEvidence: impact.evidence.slice(0, 4),
      requiredDependencies: allPrevIds,
      expectedOutputs: [
        "All automated test checks pass",
        "No regressions detected in affected routes or modules",
      ],
      acceptanceCriteria: [
        "All upstream tasks satisfy their acceptance criteria.",
        `Verification command (${testCommand}) completes successfully.`,
      ],
      verificationCommands: [testCommand],
      verification: testCommand,
      riskClassification: "low",
      riskReason: "Read/verify-only task confirming changes before completion.",
      estimatedComplexity: "small",
      complexity: "small",
      requiresApproval: false,
      approvalReason: null,
      requirementIds: requirements.map((r) => r.id),
      blockedByDecisionIds: [],
      executionOrder: tasks.length + 1,
      status: "blocked",
    });
  }

  return tasks;
}

function buildRiskAndComplexitySummaries(
  tasks: EngineeringTask[],
  impact: ProjectWideImpactAnalysis,
  graph: ReturnType<typeof resolveTaskDependencies>
): {
  riskSummary: EngineeringRiskSummary;
  complexitySummary: EngineeringComplexitySummary;
} {
  const counts: Record<EngineeringRiskLevel, number> = {
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  };

  let overallRisk: EngineeringRiskLevel = impact.riskSummary.overallRisk;
  for (const t of tasks) {
    counts[t.riskClassification] += 1;
    overallRisk = maxRisk(overallRisk, t.riskClassification);
  }

  const factors: string[] = [...impact.riskSummary.factors];
  if (counts.critical > 0) {
    factors.push(`${counts.critical} task(s) classified as critical risk.`);
  }
  if (counts.high > 0) {
    factors.push(`${counts.high} task(s) classified as high risk.`);
  }
  if (impact.unresolvedRelationships.length > 0) {
    factors.push(
      `${impact.unresolvedRelationships.length} unresolved relationship(s) introduce static-analysis uncertainty.`
    );
  }
  if (impact.freshness.status !== "current") {
    factors.push(`Scan freshness is "${impact.freshness.status}".`);
  }

  const weightMap: Record<EngineeringComplexityLevel, number> = {
    small: 1,
    medium: 2,
    large: 4,
    extra_large: 6,
  };
  const estimatedWeight = tasks.reduce(
    (sum, t) => sum + (weightMap[t.estimatedComplexity] ?? 2),
    0
  );
  const criticalPathLen = graph.criticalPath?.length ?? 0;

  let overallComplexity: EngineeringComplexityLevel = "small";
  if (estimatedWeight >= 18 || tasks.length >= 8 || criticalPathLen >= 5) {
    overallComplexity = "extra_large";
  } else if (estimatedWeight >= 9 || tasks.length >= 4 || criticalPathLen >= 3) {
    overallComplexity = "large";
  } else if (estimatedWeight >= 4 || tasks.length >= 2) {
    overallComplexity = "medium";
  }

  return {
    riskSummary: {
      overallRisk,
      counts,
      factors: Array.from(new Set(factors)),
      explanation: `Overall risk is "${overallRisk}" based on ${impact.directlyAffectedFiles.length} directly affected file(s), ${impact.indirectlyAffectedFiles.length} indirect dependent(s), dependency depth, and ${tasks.length} planned task(s).`,
    },
    complexitySummary: {
      overallComplexity,
      totalTasks: tasks.length,
      parallelizableGroupsCount: graph.levels.length,
      criticalPathLength: criticalPathLen,
      estimatedWeight,
      explanation: `${tasks.length} task(s) organized into ${graph.levels.length} topological level(s) with a critical path length of ${criticalPathLen} (estimated weight ${estimatedWeight}).`,
    },
  };
}

function buildImplementationStrategy(
  tasks: EngineeringTask[],
  impact: ProjectWideImpactAnalysis,
  intelligence: ProjectIntelligence | null,
  userDecisions: EngineeringUserDecision[]
): EngineeringImplementationStrategy {
  const filesToChange = new Set<string>();
  const filesToCreate = new Set<string>();

  for (const t of tasks) {
    for (const ref of t.affectedFiles) {
      if (ref.status === "newly_proposed") {
        filesToCreate.add(ref.path);
      } else {
        filesToChange.add(ref.path);
      }
    }
  }

  const touchesDb = Array.from(filesToChange).some((f) =>
    /schema\.prisma|migrations?\/|\.sql$/i.test(f)
  );
  const touchesAuth = tasks.some((t) => t.taskType === "authentication");
  const testCommand = detectTestRunnerCommand(intelligence);

  return {
    proposedSequence: tasks.map(
      (t, i) => `${i + 1}. ${t.taskId}: ${t.title} [${t.riskClassification} risk]`
    ),
    filesToChange: Array.from(filesToChange),
    filesToCreate: Array.from(filesToCreate),
    filesToDeleteOrRename: [],
    requiredDependencies: [],
    breakingChanges:
      impact.relatedRoutes.length > 0 && touchesAuth
        ? [
            `Unauthenticated callers of ${impact.relatedRoutes.map((r) => r.routePath).slice(0, 4).join(", ")} will begin receiving 401/403 responses.`,
          ]
        : [],
    databaseMigrationImplications: touchesDb
      ? ["Schema file(s) are affected; plan backward-compatible migration and backup before applying changes."]
      : ["No database migration required based on current impact analysis."],
    securityConsiderations: touchesAuth
      ? [
          "Validate credentials/tokens fail-closed; never accept missing, malformed, or expired tokens.",
          "Load signing secrets from environment variables; never hardcode credentials or leak secrets in responses.",
        ]
      : ["Follow existing input validation, authorization, and error-handling conventions."],
    testingStrategy: [
      `Run existing and newly added tests via: ${testCommand}.`,
      "Verify both happy-path and negative/boundary cases referenced in requirement acceptance criteria.",
    ],
    rollbackConsiderations: [
      "Revert only the files listed under filesToChange and remove any newly created files listed under filesToCreate.",
      touchesDb
        ? "Ensure any database migration has a tested down/rollback procedure before rollout."
        : "No persistent schema rollback required.",
    ],
    knownLimitations: [
      ...impact.limitations,
      ...(userDecisions.some((d) => d.essential && d.status === "pending")
        ? ["One or more essential user decisions remain unresolved; dependent tasks are blocked."]
        : []),
    ],
  };
}

/**
 * Validates all Stage 10.2 plan invariants before presenting a plan as executable.
 */
export function validateEngineeringPlan(
  plan: Pick<
    AdvancedEngineeringPlan,
    | "originalRequest"
    | "requirements"
    | "tasks"
    | "dependencyGraph"
    | "userDecisions"
  >
): EngineeringPlanValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const taskIdSet = new Set(plan.tasks.map((t) => t.taskId));

  // 1. Every requirement has traceable tasks
  let requirementsHaveTasks = true;
  for (const req of plan.requirements) {
    const linked = plan.tasks.some((t) => t.requirementIds.includes(req.id));
    if (!linked) {
      requirementsHaveTasks = false;
      errors.push(`Requirement "${req.id}" has no traceable implementation task.`);
    }
  }

  // 2. Every task has acceptance criteria
  let tasksHaveAcceptanceCriteria = true;
  for (const task of plan.tasks) {
    if (!task.acceptanceCriteria || task.acceptanceCriteria.length === 0) {
      tasksHaveAcceptanceCriteria = false;
      errors.push(`Task "${task.taskId}" is missing acceptance criteria.`);
    }
  }

  // 3. Every task has verification criteria
  let tasksHaveVerification = true;
  for (const task of plan.tasks) {
    if (
      (!task.verification || !task.verification.trim()) &&
      (!task.verificationCommands || task.verificationCommands.length === 0)
    ) {
      tasksHaveVerification = false;
      errors.push(`Task "${task.taskId}" is missing verification criteria.`);
    }
  }

  // 4. Affected files supported by evidence or explicitly marked newly_proposed / inferred
  let affectedFilesSupported = true;
  for (const task of plan.tasks) {
    for (const ref of task.affectedFiles) {
      if (ref.path.includes("..") || ref.path.startsWith("/")) {
        affectedFilesSupported = false;
        errors.push(`Task "${task.taskId}" contains an unsafe file path "${ref.path}".`);
      }
      if (
        ref.status === "verified_existing" &&
        task.relevantSourceEvidence.length === 0 &&
        !ref.reason.trim()
      ) {
        affectedFilesSupported = false;
        errors.push(
          `Task "${task.taskId}" claims "${ref.path}" is verified_existing without supporting evidence.`
        );
      }
    }
  }

  // 5 & 6. Valid dependencies and acyclic DAG
  let dependenciesValid = true;
  for (const task of plan.tasks) {
    for (const dep of task.requiredDependencies) {
      if (!taskIdSet.has(dep) || dep === task.taskId) {
        dependenciesValid = false;
        errors.push(`Task "${task.taskId}" has invalid dependency "${dep}".`);
      }
    }
  }
  const graphAcyclic = plan.dependencyGraph.cycles.length === 0 && plan.dependencyGraph.valid;
  if (!graphAcyclic) {
    errors.push(...plan.dependencyGraph.errors);
  }

  // 7. No unexplained orphan tasks (must link to at least one requirement)
  let noUnexplainedOrphans = true;
  for (const task of plan.tasks) {
    if (task.requirementIds.length === 0) {
      noUnexplainedOrphans = false;
      errors.push(`Task "${task.taskId}" is orphaned with no linked requirement.`);
    }
  }

  // 8. No silent assumptions for unresolved essential decisions
  let noSilentDecisionAssumptions = true;
  for (const dec of plan.userDecisions) {
    if (dec.options.length > 4) {
      noSilentDecisionAssumptions = false;
      errors.push(`Decision "${dec.id}" exceeds the maximum of 4 options.`);
    }
    if (dec.essential && dec.status === "pending") {
      if (dec.selectedOptionId !== null) {
        noSilentDecisionAssumptions = false;
        errors.push(
          `Essential decision "${dec.id}" is pending but has a pre-selected option.`
        );
      }
      const unblockedAffected = plan.tasks.filter(
        (t) =>
          dec.affectedTaskIds.includes(t.taskId) &&
          !t.blockedByDecisionIds.includes(dec.id)
      );
      if (unblockedAffected.length > 0) {
        noSilentDecisionAssumptions = false;
        errors.push(
          `Unresolved essential decision "${dec.id}" does not block affected task(s): ${unblockedAffected.map((t) => t.taskId).join(", ")}.`
        );
      } else {
        warnings.push(
          `Essential decision "${dec.id}" requires user input before dependent task(s) can proceed.`
        );
      }
    }
  }

  // 9. Scope check: every requirement must preserve the original request
  let withinRequestScope = true;
  const trimmedReq = plan.originalRequest.trim();
  for (const req of plan.requirements) {
    if (trimmedReq && req.originalIntent.trim() !== trimmedReq) {
      withinRequestScope = false;
      errors.push(`Requirement "${req.id}" does not trace back to the original user request.`);
    }
  }

  const checks: EngineeringPlanValidationChecks = {
    requirementsHaveTasks,
    tasksHaveAcceptanceCriteria,
    tasksHaveVerification,
    affectedFilesSupported,
    dependenciesValid,
    graphAcyclic,
    noUnexplainedOrphans,
    noSilentDecisionAssumptions,
    withinRequestScope,
  };

  const valid = errors.length === 0;
  const status: EngineeringPlanValidationReport["status"] = !valid
    ? "invalid"
    : warnings.length > 0
      ? "valid_with_warnings"
      : "valid";

  return { valid, status, errors: Array.from(new Set(errors)), warnings: Array.from(new Set(warnings)), checks };
}

/**
 * Stage 10.2 Advanced Engineering Planner.
 * Strictly read-only: orchestrates Stage 9.2 context, Stage 10.1 impact analysis,
 * requirement extraction, architecture-aware task generation, DAG resolution,
 * risk/complexity scoring, decision identification, and validation.
 */
export function generateAdvancedEngineeringPlan(
  input: GenerateAdvancedEngineeringPlanInput
): AdvancedEngineeringPlan {
  const safeOriginalRequest = redactSecretsFromContext(input.request.trim());
  const createdAt = new Date().toISOString();
  const planId = `engplan_${crypto.randomUUID().slice(0, 12)}`;

  // 1. Run or reuse Stage 10.1 Project-Wide Change Understanding Engine
  const impactAnalysis =
    input.impactAnalysis ??
    analyzeProjectWideChange({
      projectId: input.projectId,
      projectSource: input.projectSource,
      request: safeOriginalRequest,
      intelligence: input.intelligence,
      scanStatus: input.scanStatus,
      recentFileOperations: input.recentFileOperations,
      targetFiles: input.targetFiles,
      conversationDecisions: input.conversationDecisions,
      activeTask: input.activeTask,
    });

  // 2. Build Stage 9.2 Multi-Layer Context Bundle (freshness + symbols + env names + testing)
  const contextBundle: MultiLayerContextBundle = buildMultiLayerContextBundle({
    query: safeOriginalRequest,
    intelligence: input.intelligence,
    recentFileOperations: input.recentFileOperations,
    conversationDecisions: input.conversationDecisions,
    activeTask: input.activeTask,
    activeExecution: input.activeExecution,
  });

  // 3. Extract structured requirements (traceable to originalRequest)
  const requirements = extractRequirements(safeOriginalRequest, impactAnalysis);

  // 4. Identify architectural decisions & genuine user decision points
  const { architecturalDecisions, userDecisions } =
    generateArchitectureAndUserDecisions({
      request: safeOriginalRequest,
      requirements,
      impact: impactAnalysis,
      intelligence: input.intelligence,
      resolutions: input.userDecisionResolutions,
    });

  // 5. Generate architecture-aware, specific engineering tasks
  const rawTasks = generateTasksFromRequirements({
    requirements,
    impact: impactAnalysis,
    intelligence: input.intelligence,
    userDecisions,
  });

  // 6. Build and validate DAG using existing dependency-resolver.ts
  const dependencyGraph = resolveTaskDependencies(
    rawTasks.map((t) => ({
      id: t.taskId,
      dependencies: t.requiredDependencies,
      status: t.status,
      executionOrder: t.executionOrder,
      complexity: t.estimatedComplexity,
    }))
  );

  // Apply topological order and computed critical path
  const orderMap = new Map<string, number>();
  dependencyGraph.executionOrder.forEach((id, idx) => orderMap.set(id, idx + 1));
  const readySet = new Set(dependencyGraph.readyTaskIds);

  const orderedTasks: EngineeringTask[] = rawTasks
    .map((t) => ({
      ...t,
      executionOrder: orderMap.get(t.taskId) ?? t.executionOrder,
      status:
        t.blockedByDecisionIds.length > 0
          ? ("blocked" as const)
          : readySet.has(t.taskId)
            ? ("ready" as const)
            : ("blocked" as const),
    }))
    .sort((a, b) => a.executionOrder - b.executionOrder || a.taskId.localeCompare(b.taskId));

  const critical = computeCriticalPath(
    orderedTasks.map((t) => ({
      id: t.taskId,
      dependencies: t.requiredDependencies,
      status: t.status,
      executionOrder: t.executionOrder,
      complexity: t.estimatedComplexity,
    })),
    dependencyGraph
  );

  // 7. Risk & complexity summaries
  const { riskSummary, complexitySummary } = buildRiskAndComplexitySummaries(
    orderedTasks,
    impactAnalysis,
    dependencyGraph
  );

  // 8. Implementation strategy
  const implementationStrategy = buildImplementationStrategy(
    orderedTasks,
    impactAnalysis,
    input.intelligence,
    userDecisions
  );

  // 9. Architectural context summary
  const architecturalContext: EngineeringArchitecturalContext = {
    projectSource: input.projectSource,
    framework: input.intelligence?.technologies[0]?.name ?? null,
    primaryLanguage: input.intelligence?.primaryLanguage ?? input.intelligence?.languages[0]?.language ?? null,
    testingFrameworks: input.intelligence?.testingInfrastructure?.frameworks ?? [],
    testScripts: input.intelligence?.testingInfrastructure?.testScripts ?? {},
    layersInvolved: Array.from(
      new Set([
        ...impactAnalysis.directlyAffectedFiles.flatMap((f) => f.layers),
        ...impactAnalysis.indirectlyAffectedFiles.flatMap((f) => f.layers),
      ])
    ),
    entryPoints: impactAnalysis.entryPoints.map((e) => e.path),
    scanFreshness: impactAnalysis.freshness.status,
    scanId: impactAnalysis.freshness.scanId,
    scannedAt: impactAnalysis.freshness.scannedAt,
    completeness: impactAnalysis.completeness,
    contextHighlights: contextBundle.projectHighlights,
  };

  // 10. Plan validation
  const validation = validateEngineeringPlan({
    originalRequest: safeOriginalRequest,
    requirements,
    tasks: orderedTasks,
    dependencyGraph,
    userDecisions,
  });

  const normalizedRequest =
    safeOriginalRequest.length > 220
      ? `${safeOriginalRequest.slice(0, 217)}...`
      : safeOriginalRequest;

  const title =
    input.title?.trim() ||
    (normalizedRequest.length > 80
      ? `${normalizedRequest.slice(0, 77)}...`
      : normalizedRequest) ||
    "Advanced Engineering Plan";

  return {
    planId,
    projectId: input.projectId,
    originalRequest: safeOriginalRequest,
    normalizedRequest,
    title,
    objective: normalizedRequest,
    expectedOutcome: `Complete ${requirements.length} requirement(s) across ${orderedTasks.length} dependency-ordered task(s) with automated verification.`,
    requirements,
    architecturalContext,
    impactAnalysisReference: {
      analysisId: impactAnalysis.analysisId,
      generatedAt: impactAnalysis.generatedAt,
      overallRisk: impactAnalysis.riskSummary.overallRisk,
      directFileCount: impactAnalysis.directlyAffectedFiles.length,
      indirectFileCount: impactAnalysis.indirectlyAffectedFiles.length,
      relatedTestCount: impactAnalysis.relatedTests.length,
      relatedRouteCount: impactAnalysis.relatedRoutes.length,
      unresolvedRelationshipCount: impactAnalysis.unresolvedRelationships.length,
      freshnessStatus: impactAnalysis.freshness.status,
      isAmbiguous: impactAnalysis.ambiguity.isAmbiguous,
    },
    tasks: orderedTasks,
    dependencyGraph,
    executionOrder: dependencyGraph.executionOrder,
    parallelGroups: dependencyGraph.levels,
    criticalPath: critical.path,
    implementationStrategy,
    architecturalDecisions,
    userDecisions,
    riskSummary,
    complexitySummary,
    verificationStrategy: implementationStrategy.testingStrategy,
    rollbackStrategy: implementationStrategy.rollbackConsiderations,
    unresolvedQuestions: Array.from(
      new Set([
        ...impactAnalysis.ambiguity.clarifyingQuestions,
        ...userDecisions.filter((d) => d.status === "pending").map((d) => d.question),
      ])
    ),
    assumptions: Array.from(
      new Set([
        ...impactAnalysis.assumptions,
        ...requirements.flatMap((r) => r.assumptions),
      ])
    ),
    limitations: Array.from(
      new Set([
        ...impactAnalysis.limitations,
        ...(input.projectSource === "github"
          ? ["GitHub project access is strictly read-only; planning does not modify repository files."]
          : []),
      ])
    ),
    validationStatus: validation.status,
    validation,
    readOnlyNotice: STAGE10_2_READ_ONLY_NOTICE,
    createdAt,
  };
}
