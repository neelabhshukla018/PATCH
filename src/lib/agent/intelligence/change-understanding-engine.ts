import crypto from "node:crypto";
import type { ProjectSource } from "@/lib/projects/types";
import type {
  ApiRouteInfo,
  ArchitectureLayerId,
  CodeSymbolInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  EnvVariableReference,
  ProjectIntelligence,
  ScanStatus,
} from "@/lib/codebase/types";
import {
  DEFAULT_CHANGE_ANALYSIS_LIMITS,
  type AffectedFileAssessment,
  type ChangeAnalysisLimits,
  type ChangeRiskLevel,
  type FreshnessDetails,
  type ImpactCategory,
  type ProjectWideImpactAnalysis,
  type RelatedDependencyItem,
  type RequestAmbiguityInfo,
  type RequestUnderstandingSummary,
  type ScanFreshnessStatus,
  type SourceEvidence,
  type UnresolvedRelationshipItem,
} from "@/lib/codebase/change-understanding-types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import {
  detectContextFreshness,
  redactSecretsFromContext,
  type ConversationDecisionSnapshot,
  type TaskContextSnapshot,
} from "@/lib/agent/intelligence/context-engine";

export interface ChangeUnderstandingInput {
  projectId: string;
  projectSource: ProjectSource;
  request: string;
  intelligence: ProjectIntelligence | null;
  scanStatus?: ScanStatus;
  recentFileOperations?: Array<{
    path: string;
    createdAt: Date | string;
    status: string;
  }>;
  targetFiles?: string[];
  conversationDecisions?: ConversationDecisionSnapshot[];
  activeTask?: TaskContextSnapshot | null;
  limits?: Partial<ChangeAnalysisLimits>;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "onto",
  "your", "our", "their", "have", "has", "had", "will", "would", "could",
  "should", "can", "may", "might", "must", "shall", "not", "but", "are",
  "was", "were", "been", "being", "about", "after", "before", "when",
  "where", "what", "which", "who", "how", "why", "all", "any", "each",
  "some", "more", "most", "other", "such", "only", "also", "very", "just",
  "than", "then", "now", "here", "there", "please", "need", "want", "make",
  "like", "using", "used", "use", "file", "files", "code", "project",
  "change", "changes", "impact", "analyze", "analysis", "update", "adding",
]);

const ACTION_PATTERNS: Array<[RequestUnderstandingSummary["actionType"], RegExp]> = [
  ["secure", /\b(auth|authenticate|authentication|authorize|authorization|rbac|role[- ]?based|permission|guard|protect|security|csrf|cors|rate[- ]?limit)\b/i],
  ["remove", /\b(remove|delete|drop|deprecate|strip|disable|clean\s?up)\b/i],
  ["refactor", /\b(refactor|restructure|reorganize|split|extract|rename|migrate|decouple|simplify)\b/i],
  ["fix", /\b(fix|bug|broken|error|crash|regression|issue|resolve|debug|patch)\b/i],
  ["test", /\b(test|tests|testing|spec|coverage|e2e|unit|integration)\b/i],
  ["configure", /\b(config|configure|configuration|env|environment|settings|setup|build|deploy|ci)\b/i],
  ["modify", /\b(modify|change|alter|edit|update|extend|adjust|replace|response|structure|schema|format)\b/i],
  ["add", /\b(add|create|implement|introduce|build|new|support|enable|integrate)\b/i],
  ["analyze", /\b(analyze|inspect|review|understand|audit|check|trace|explain|evaluate)\b/i],
];

const RISK_ORDER: Record<ChangeRiskLevel, number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

function maxRisk(a: ChangeRiskLevel, b: ChangeRiskLevel): ChangeRiskLevel {
  return RISK_ORDER[a] >= RISK_ORDER[b] ? a : b;
}

function classifyScanFreshness(input: {
  intelligence: ProjectIntelligence | null;
  recentFileOperations: Array<{
    path: string;
    createdAt: Date | string;
    status: string;
  }>;
}): FreshnessDetails {
  const base = detectContextFreshness({
    intelligence: input.intelligence,
    recentFileOperations: input.recentFileOperations,
  });

  if (!input.intelligence) {
    return {
      status: "missing",
      scanId: null,
      scannedAt: null,
      staleReason: base.staleReason ?? "No project scan is available yet.",
      filesModifiedSinceScan: [],
      needsRefresh: true,
    };
  }

  let status: ScanFreshnessStatus = "current";
  let reason: string | null = null;
  let needsRefresh = false;

  if (base.isStale) {
    status = "stale";
    reason = base.staleReason;
    needsRefresh = true;
  } else if (
    input.intelligence.completeness === "partial" ||
    input.intelligence.completeness === "metadata-only"
  ) {
    status = "incomplete";
    reason =
      input.intelligence.completeness === "metadata-only"
        ? "Latest scan is metadata-only; source content, imports, and symbols were not analyzed."
        : "Latest scan is partial; some files could not be analyzed completely.";
    needsRefresh = true;
  }

  return {
    status,
    scanId: base.scanId,
    scannedAt: base.scannedAt,
    staleReason: reason,
    filesModifiedSinceScan: base.filesModifiedSinceScan,
    needsRefresh,
  };
}

function understandRequest(rawRequest: string): RequestUnderstandingSummary {
  const safeRaw = redactSecretsFromContext(rawRequest.trim());
  const lower = safeRaw.toLowerCase();

  // Extract route paths like /api/status, /users/:id
  const routeMatches = safeRaw.match(/\/[a-zA-Z0-9._\-/:[\]]{1,80}/g) ?? [];
  const mentionedRoutes = Array.from(
    new Set(
      routeMatches
        .map((r) => r.replace(/[.,;:!?)'"]+$/, ""))
        .filter((r) => r.length > 1 && !/\.(ts|tsx|js|jsx|mjs|cjs|json|prisma|md|css|py|go|rs)$/i.test(r))
        .filter((r) => !r.startsWith("//"))
    )
  ).slice(0, 10);

  // Extract explicit file paths like src/app/page.tsx or server.js
  const pathMatches =
    safeRaw.match(
      /\b(?:[a-zA-Z0-9._-]+\/)+[a-zA-Z0-9._-]+\.[a-zA-Z0-9]{1,8}\b|\b[a-zA-Z0-9._-]+\.(?:ts|tsx|js|jsx|mjs|cjs|json|prisma|sql|py|go|rs|java|md|yml|yaml)\b/g
    ) ?? [];
  const mentionedPaths = Array.from(
    new Set(pathMatches.map((p) => p.replace(/^\/+/, "")))
  ).slice(0, 15);

  // Extract HTTP methods when explicitly uppercase or preceded by method words
  const methodMatches = safeRaw.match(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g) ?? [];
  const mentionedMethods = Array.from(new Set(methodMatches));

  // Action classification
  let actionType: RequestUnderstandingSummary["actionType"] = "unknown";
  for (const [type, pattern] of ACTION_PATTERNS) {
    if (pattern.test(safeRaw)) {
      actionType = type;
      break;
    }
  }

  // Meaningful domain tokens
  const rawTokens = lower
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  const extractedTerms = Array.from(new Set(rawTokens)).slice(0, 20);

  // Broad domain labels detected purely from the user's request terms
  const matchedDomains: string[] = [];
  if (/\b(auth|login|session|token|jwt|role|rbac|permission|access)\b/i.test(safeRaw)) {
    matchedDomains.push("auth");
  }
  if (/\b(api|route|endpoint|handler|middleware|response|request|http|rest|graphql)\b/i.test(safeRaw)) {
    matchedDomains.push("api");
  }
  if (/\b(db|database|schema|migration|model|prisma|sql|query|table|drizzle)\b/i.test(safeRaw)) {
    matchedDomains.push("database");
  }
  if (/\b(ui|page|component|dashboard|modal|form|hook|frontend|view|style|css|layout)\b/i.test(safeRaw)) {
    matchedDomains.push("frontend");
  }
  if (/\b(service|backend|server|worker|queue|cron|job|express)\b/i.test(safeRaw)) {
    matchedDomains.push("backend");
  }
  if (/\b(test|spec|jest|vitest|playwright|coverage|verify)\b/i.test(safeRaw)) {
    matchedDomains.push("tests");
  }
  if (/\b(config|env|environment|package|dependency|build|tsconfig|eslint)\b/i.test(safeRaw)) {
    matchedDomains.push("configuration");
  }

  return {
    rawRequest: safeRaw,
    normalizedIntent:
      safeRaw.length > 180 ? `${safeRaw.slice(0, 177)}...` : safeRaw,
    actionType,
    extractedTerms,
    mentionedPaths,
    mentionedRoutes,
    mentionedMethods,
    matchedDomains,
  };
}

function scoreRiskForFile(input: {
  filePath: string;
  impactKind: "direct" | "indirect";
  category: ImpactCategory;
  depth: number;
  layers: ArchitectureLayerId[];
  directImporterCount: number;
  transitiveDependentCount: number;
  routeCount: number;
  isEntryPoint: boolean;
  hasServerStartup: boolean;
  hasExportedTypesWithImporters: boolean;
  hasSchema: boolean;
  unresolvedCountForFile: number;
}): { riskLevel: ChangeRiskLevel; riskReasons: string[] } {
  const reasons: string[] = [];
  let level: ChangeRiskLevel = "low";

  const sensitiveLayers = input.layers.filter(
    (l) => l === "auth" || l === "database" || l === "middleware"
  );

  if (sensitiveLayers.length > 0) {
    reasons.push(`Belongs to sensitive layer(s): ${sensitiveLayers.join(", ")}.`);
    level = maxRisk(level, input.impactKind === "direct" ? "high" : "medium");
  }

  if (input.hasSchema) {
    reasons.push("Contains database schema or migration definitions.");
    level = maxRisk(level, "critical");
  }

  if (input.isEntryPoint && input.hasServerStartup) {
    reasons.push("Application entry point containing server startup logic.");
    level = maxRisk(level, "high");
  } else if (input.isEntryPoint) {
    reasons.push("Application entry point; changes can affect boot or routing.");
    level = maxRisk(level, input.routeCount >= 2 ? "high" : "medium");
  }

  if (input.routeCount >= 4) {
    reasons.push(`Exposes or affects ${input.routeCount} API route(s).`);
    level = maxRisk(level, "high");
  } else if (input.routeCount > 0) {
    reasons.push(`Directly associated with ${input.routeCount} API route(s).`);
    level = maxRisk(level, "medium");
  }

  if (
    sensitiveLayers.includes("auth") &&
    (input.routeCount > 0 || input.directImporterCount >= 2)
  ) {
    reasons.push("Security-sensitive layer with active routes or multiple consumers.");
    level = maxRisk(level, "critical");
  }

  if (input.transitiveDependentCount >= 10) {
    reasons.push(`Wide blast radius: ${input.transitiveDependentCount} transitive dependent(s).`);
    level = maxRisk(level, "critical");
  } else if (input.transitiveDependentCount >= 4) {
    reasons.push(`${input.transitiveDependentCount} transitive dependent(s) rely on this file.`);
    level = maxRisk(level, "high");
  } else if (input.directImporterCount >= 3) {
    reasons.push(`Directly imported by ${input.directImporterCount} file(s).`);
    level = maxRisk(level, "medium");
  } else if (input.directImporterCount > 0) {
    reasons.push(`Imported by ${input.directImporterCount} file(s).`);
  }

  if (input.hasExportedTypesWithImporters) {
    reasons.push("Exports types, interfaces, or classes consumed by other files.");
    level = maxRisk(level, "medium");
  }

  if (input.category === "configuration" || input.category === "dependency") {
    reasons.push(
      input.category === "dependency"
        ? "Dependency manifest change can affect the entire project."
        : "Configuration change can affect runtime or build behavior."
    );
    level = maxRisk(level, "medium");
  }

  if (input.category === "test" || input.category === "documentation") {
    if (level === "low" || (input.category === "documentation" && level === "medium")) {
      reasons.push(
        input.category === "test"
          ? "Test file impacted for verification."
          : "Documentation file may need updating."
      );
      level = input.category === "documentation" ? "low" : level;
    }
  }

  if (input.unresolvedCountForFile > 0) {
    reasons.push(`${input.unresolvedCountForFile} unresolved import(s) limit full impact certainty.`);
  }

  if (reasons.length === 0) {
    reasons.push(
      input.impactKind === "indirect"
        ? `Transitively connected at depth ${input.depth} with no sensitive layer or wide fan-in detected.`
        : "Isolated file with no detected importers, API routes, schemas, or entry-point role."
    );
  }

  return { riskLevel: level, riskReasons: reasons };
}

function classifyFileCategory(input: {
  filePath: string;
  isDirect: boolean;
  isTest: boolean;
  isConfig: boolean;
  isManifest: boolean;
  isDoc: boolean;
  isSchema: boolean;
}): ImpactCategory {
  if (input.isTest) return "test";
  if (input.isSchema) return input.isDirect ? "direct" : "indirect";
  if (input.isManifest) return "dependency";
  if (input.isConfig) return "configuration";
  if (input.isDoc) return "documentation";
  return input.isDirect ? "direct" : "indirect";
}

function detectRequestAmbiguity(input: {
  request: RequestUnderstandingSummary;
  directMatches: number;
  totalFilesIndexed: number;
  hasIntelligence: boolean;
  matchedLayers: ArchitectureLayerId[];
}): RequestAmbiguityInfo {
  const reasons: string[] = [];
  const clarifyingQuestions: string[] = [];

  if (input.request.extractedTerms.length === 0 && input.request.mentionedPaths.length === 0 && input.request.mentionedRoutes.length === 0) {
    reasons.push("The request does not contain specific technical terms, file paths, or routes.");
    clarifyingQuestions.push("Which specific file, route, component, or feature should be modified?");
  } else if (input.request.extractedTerms.length <= 1 && input.request.mentionedPaths.length === 0 && input.request.mentionedRoutes.length === 0) {
    reasons.push("The request is very broad and names only a single general term.");
    clarifyingQuestions.push("What exact behavior or contract change do you expect?");
  }

  if (input.hasIntelligence && input.totalFilesIndexed > 0 && input.directMatches === 0) {
    reasons.push("No files, symbols, or API routes matched the request directly in the current scan.");
    clarifyingQuestions.push("Can you name the target file path, endpoint, or exported symbol?");
  }

  if (
    input.directMatches >= 8 &&
    input.request.mentionedPaths.length === 0 &&
    input.request.mentionedRoutes.length === 0 &&
    input.matchedLayers.length >= 4
  ) {
    reasons.push("The request matches many files across multiple unrelated architecture layers.");
    clarifyingQuestions.push("Should this change be scoped to a specific layer or endpoint first?");
  }

  if (input.request.actionType === "unknown") {
    reasons.push("The intended action (add, modify, remove, refactor, secure) is unclear.");
    clarifyingQuestions.push("Are you adding new behavior, modifying existing behavior, or removing code?");
  }

  return {
    isAmbiguous: reasons.length > 0,
    reasons,
    clarifyingQuestions: Array.from(new Set(clarifyingQuestions)),
  };
}

/**
 * Stage 10.1 Project-Wide Change Understanding Engine.
 * Strictly read-only: analyzes existing ProjectIntelligence snapshot,
 * relationship graph, AST symbols, routes, tests, configs, and freshness.
 * Never modifies files, executes commands, or alters database state.
 */
export function analyzeProjectWideChange(
  input: ChangeUnderstandingInput
): ProjectWideImpactAnalysis {
  const limits: ChangeAnalysisLimits = {
    ...DEFAULT_CHANGE_ANALYSIS_LIMITS,
    ...(input.limits ?? {}),
  };

  const analysisId = `impact_${crypto.randomUUID().slice(0, 12)}`;
  const generatedAt = new Date().toISOString();
  const requestSummary = understandRequest(input.request);
  const freshness = classifyScanFreshness({
    intelligence: input.intelligence,
    recentFileOperations: input.recentFileOperations ?? [],
  });

  const baseScanStatus: ScanStatus =
    input.scanStatus ?? (input.intelligence ? (input.intelligence.completeness === "partial" ? "partial" : "completed") : "not_scanned");

  // Missing scan state — honest, non-fabricated response
  if (!input.intelligence) {
    const ambiguity = detectRequestAmbiguity({
      request: requestSummary,
      directMatches: 0,
      totalFilesIndexed: 0,
      hasIntelligence: false,
      matchedLayers: [],
    });

    return {
      analysisId,
      projectId: input.projectId,
      projectSource: input.projectSource,
      generatedAt,
      readOnly: true,
      requestSummary,
      scanStatus: baseScanStatus,
      scanTimestamp: null,
      freshness,
      completeness: "missing",
      directlyAffectedFiles: [],
      indirectlyAffectedFiles: [],
      relatedTests: [],
      relatedConfigurationFiles: [],
      relatedDependencyFiles: [],
      relatedDocumentationFiles: [],
      relatedRoutes: [],
      relatedSymbols: [],
      relatedDependencies: [],
      relatedEnvVariables: [],
      entryPoints: [],
      databaseSchemas: [],
      impactGraph: {
        nodes: [],
        edges: [],
        traversalDepth: limits.maxDepth,
        maxNodes: limits.maxNodes,
        maxEdges: limits.maxEdges,
        truncated: false,
        truncationReason: null,
        cycleCount: 0,
      },
      riskSummary: {
        overallRisk: "low",
        counts: { low: 0, medium: 0, high: 0, critical: 0 },
        factors: ["No codebase scan is available to assess blast radius."],
        explanation: "Cannot compute evidence-based risk without a completed project scan.",
      },
      unresolvedRelationships: [
        {
          kind: "incomplete-scan",
          sourceFile: null,
          target: input.projectId,
          explanation: "Project has not been scanned yet. Run a scan before relying on impact analysis.",
          confidence: "confirmed",
        },
      ],
      ambiguity,
      assumptions: ["Analysis could not inspect project files because no scan snapshot exists."],
      limitations: [
        "No scan snapshot available; run Codebase Intelligence scan to index files, imports, symbols, and routes.",
      ],
      evidence: [],
      recommendedNextSteps: [
        "Run a codebase scan to generate project intelligence.",
        ...(ambiguity.clarifyingQuestions.length > 0
          ? ["Clarify the request scope before planning modifications."]
          : []),
      ],
    };
  }

  const intel = input.intelligence;
  const graph = createRelationshipGraph(intel);
  const evidenceBag: SourceEvidence[] = [];
  const unresolvedItems: UnresolvedRelationshipItem[] = [];
  const assumptions: string[] = [];
  const limitations: string[] = [...intel.limitations];

  const pushEvidence = (item: SourceEvidence) => {
    if (evidenceBag.length < limits.maxEvidenceItems) {
      evidenceBag.push(item);
    }
  };

  // Weighted seed scoring for direct matches (not naive filename search!)
  const seedScores = new Map<string, { score: number; reasons: string[] }>();
  const addSeedScore = (filePath: string, weight: number, reason: string) => {
    const existing = seedScores.get(filePath);
    if (existing) {
      existing.score += weight;
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
    } else {
      seedScores.set(filePath, { score: weight, reasons: [reason] });
    }
  };

  const nonExcludedFiles = intel.files.filter((f) => !f.excluded);
  const filePathSet = new Set(nonExcludedFiles.map((f) => f.path));

  // 1. Explicit targetFiles from caller
  for (const rawTarget of input.targetFiles ?? []) {
    const clean = rawTarget.trim().replace(/^\/+/, "");
    if (filePathSet.has(clean)) {
      addSeedScore(clean, 100, "Explicitly specified as a target file.");
    }
  }

  // 2. Explicit file paths mentioned in natural-language request
  for (const mentioned of requestSummary.mentionedPaths) {
    if (filePathSet.has(mentioned)) {
      addSeedScore(mentioned, 90, `Explicitly referenced in request ("${mentioned}").`);
    } else {
      const suffixMatch = nonExcludedFiles.find((f) => f.path.endsWith(`/${mentioned}`));
      if (suffixMatch) {
        addSeedScore(
          suffixMatch.path,
          80,
          `Path matches "${mentioned}" mentioned in request.`
        );
      }
    }
  }

  // 3. API routes mentioned in request (e.g. "/api/status", "/api/users")
  const matchedRoutesMap = new Map<string, ApiRouteInfo>();
  const routeKey = (r: ApiRouteInfo) =>
    `${r.path}:${r.line ?? 0}:${r.methods.join(",")}:${r.routePath}`;

  for (const reqRoute of requestSummary.mentionedRoutes) {
    const reqLower = reqRoute.toLowerCase();
    for (const route of intel.apiRoutes) {
      const rLower = route.routePath.toLowerCase();
      if (
        rLower === reqLower ||
        rLower.startsWith(`${reqLower}/`) ||
        reqLower.startsWith(`${rLower}/`) ||
        rLower.includes(reqLower)
      ) {
        addSeedScore(
          route.path,
          75,
          `Defines API route ${route.methods.join(",") || "ALL"} ${route.routePath} matching "${reqRoute}".`
        );
        matchedRoutesMap.set(routeKey(route), route);
        pushEvidence({
          filePath: route.path,
          startLine: route.line ?? null,
          endLine: route.line ?? null,
          lineEvidenceAvailable: typeof route.line === "number",
          symbol: route.handlerName,
          relationship: "route_match",
          explanation: `Route ${route.methods.join(",") || "ALL"} ${route.routePath} matches requested path "${reqRoute}".`,
          confidence: route.confidence === "ast" ? "confirmed" : "heuristic",
        });
      }
    }
  }

  // 4. Match symbols, components/hooks, schemas, env vars, and paths against extracted terms
  for (const term of requestSummary.extractedTerms) {
    if (term.length < 3) continue;

    // Symbols (functions, classes, types, middleware, handlers)
    for (const sym of intel.symbolIndex?.symbols ?? []) {
      const symLower = sym.name.toLowerCase();
      if (symLower === term || symLower.includes(term)) {
        const isExact = symLower === term;
        addSeedScore(
          sym.path,
          isExact ? 45 : 22,
          `Declares ${sym.kind} "${sym.name}" matching request term "${term}".`
        );
        pushEvidence({
          filePath: sym.path,
          startLine: sym.startLine ?? sym.line ?? null,
          endLine: sym.endLine ?? sym.line ?? null,
          lineEvidenceAvailable: Number.isFinite(sym.line),
          symbol: sym.name,
          relationship: "symbol_match",
          explanation: `${sym.kind} "${sym.name}" in ${sym.path} matches "${term}".`,
          confidence: sym.confidence === "ast" ? "confirmed" : "heuristic",
        });
      }
    }

    // API routes matching domain terms
    for (const route of intel.apiRoutes) {
      if (route.routePath.toLowerCase().includes(term)) {
        addSeedScore(
          route.path,
          38,
          `API route "${route.routePath}" matches request term "${term}".`
        );
        matchedRoutesMap.set(routeKey(route), route);
      }
    }

    // Database schema models
    for (const schema of intel.databaseSchemas) {
      if (
        schema.models.some((m) => m.toLowerCase().includes(term)) ||
        schema.path.toLowerCase().includes(term)
      ) {
        addSeedScore(
          schema.path,
          40,
          `Database schema (${schema.kind}) matches request term "${term}".`
        );
      }
    }

    // Env variables
    for (const ev of intel.envVariableNames ?? []) {
      if (ev.name.toLowerCase().includes(term)) {
        for (const f of ev.files) {
          addSeedScore(f, 18, `References env var ${ev.name} matching "${term}".`);
        }
      }
    }

    // File path token matches (lower weight than symbols/routes)
    for (const file of nonExcludedFiles) {
      if (file.isDocumentation) continue;
      if (file.path.toLowerCase().includes(term)) {
        addSeedScore(file.path, 15, `File path contains "${term}".`);
      }
    }
  }

  // 5. Domain-layer affinity (e.g., if user asks to add middleware/auth, check existing middleware/auth/entry layers)
  for (const domain of requestSummary.matchedDomains) {
    const layer = intel.architecture.layers.find((l) => l.id === domain);
    if (!layer) continue;
    for (const filePath of layer.files.slice(0, 6)) {
      addSeedScore(
        filePath,
        domain === "auth" || domain === "middleware" || domain === "database" ? 16 : 8,
        `Belongs to "${layer.label}" architecture layer relevant to this request.`
      );
    }
  }

  // If the request mentions middleware/auth and routes were matched, also surface backend entry points
  if (
    (requestSummary.matchedDomains.includes("auth") ||
      requestSummary.extractedTerms.includes("middleware")) &&
    matchedRoutesMap.size > 0
  ) {
    for (const ep of intel.entryPoints) {
      if (ep.kind === "backend-entry" || ep.kind === "api-route") {
        addSeedScore(
          ep.path,
          25,
          `Application entry point (${ep.kind}) relevant to middleware/route changes.`
        );
      }
    }
  }

  // Select top seed files
  const sortedSeeds = Array.from(seedScores.entries())
    .sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
    .slice(0, limits.maxSeedFiles);
  const directSeedSet = new Set(sortedSeeds.map(([p]) => p));

  // Unresolved & dynamic import tracking (uncertainty handling)
  const unresolvedByFile = new Map<string, number>();
  for (const rel of graph.getUnresolvedRelationships()) {
    unresolvedByFile.set(
      rel.sourceFile,
      (unresolvedByFile.get(rel.sourceFile) ?? 0) + 1
    );
    unresolvedItems.push({
      kind:
        rel.status === "alias-unresolved"
          ? "alias-unresolved"
          : "unresolved-import",
      sourceFile: rel.sourceFile,
      target: rel.importedModule,
      explanation: `${rel.sourceFile} imports "${rel.importedModule}", which could not be resolved (${rel.status}).`,
      confidence: "confirmed",
    });
  }

  for (const dyn of graph.getDynamicImports()) {
    unresolvedItems.push({
      kind: "dynamic-import",
      sourceFile: dyn.sourceFile,
      target: dyn.importedModule,
      explanation: `${dyn.sourceFile} uses dynamic import("${dyn.importedModule}"); runtime execution path may differ from static graph.`,
      confidence: "inferred",
    });
  }

  if (intel.completeness === "partial" || intel.completeness === "metadata-only") {
    unresolvedItems.push({
      kind: "incomplete-scan",
      sourceFile: null,
      target: intel.projectId,
      explanation:
        intel.completeness === "metadata-only"
          ? "Metadata-only scan: import graph, AST symbols, and route handlers were not inspected."
          : "Partial scan: some files exceeded size/budget limits or failed to read.",
      confidence: "confirmed",
    });
  }

  if (intel.symbolIndex && intel.symbolIndex.heuristicParsedFiles > 0) {
    unresolvedItems.push({
      kind: "missing-type-info",
      sourceFile: null,
      target: `${intel.symbolIndex.heuristicParsedFiles} file(s)`,
      explanation: `${intel.symbolIndex.heuristicParsedFiles} file(s) used heuristic parsing instead of full AST parsing; symbol relationships may be incomplete.`,
      confidence: "heuristic",
    });
  }

  if (intel.importGraph.circularDependencies.length > 0) {
    for (const cycle of intel.importGraph.circularDependencies.slice(0, 5)) {
      unresolvedItems.push({
        kind: "ambiguous-relationship",
        sourceFile: cycle[0] ?? null,
        target: cycle.join(" -> "),
        explanation: `Circular dependency detected across ${cycle.length} module(s); traversal terminates safely to prevent infinite loops.`,
        confidence: "confirmed",
      });
    }
  }

  // Build indirect dependents via graph traversal (bounded, cycle-safe)
  const indirectMap = new Map<
    string,
    { depth: number; via: string; relationship: string }
  >();

  for (const [seedPath] of sortedSeeds) {
    // Direct local dependencies of seed files
    for (const dep of graph.getDependenciesOf(seedPath)) {
      if (directSeedSet.has(dep)) continue;
      if (!indirectMap.has(dep)) {
        indirectMap.set(dep, {
          depth: 1,
          via: seedPath,
          relationship: `Imported dependency of ${seedPath}`,
        });
      }
    }

    // Transitive importers/dependents of seed files
    for (const td of graph.getTransitiveDependents(
      seedPath,
      limits.maxDepth,
      limits.maxIndirectFiles
    )) {
      if (directSeedSet.has(td.path)) continue;
      const existing = indirectMap.get(td.path);
      if (!existing || td.depth < existing.depth) {
        indirectMap.set(td.path, {
          depth: td.depth,
          via: td.via,
          relationship:
            td.depth === 1
              ? `Directly imports ${td.via}`
              : `Transitively depends on ${seedPath} via ${td.via} (depth ${td.depth})`,
        });
      }
    }
  }

  // Relevant tests via graph + naming conventions
  const matchedTestPaths = graph.findTestsForFiles(Array.from(directSeedSet));
  for (const tp of matchedTestPaths) {
    if (!directSeedSet.has(tp) && !indirectMap.has(tp)) {
      indirectMap.set(tp, {
        depth: 1,
        via: Array.from(directSeedSet)[0] ?? tp,
        relationship: "Test file associated with affected source files.",
      });
    }
  }

  // Related dependency manifests & config files
  const manifestPaths = new Set(
    intel.dependencies.manifests.map((m) => m.manifestPath)
  );
  if (
    sortedSeeds.length > 0 &&
    (requestSummary.matchedDomains.includes("configuration") ||
      requestSummary.actionType === "add" ||
      requestSummary.actionType === "secure")
  ) {
    for (const mPath of manifestPaths) {
      if (!directSeedSet.has(mPath) && !indirectMap.has(mPath)) {
        indirectMap.set(mPath, {
          depth: 1,
          via: Array.from(directSeedSet)[0] ?? mPath,
          relationship: "Dependency manifest may require review if new packages are introduced.",
        });
      }
    }
  }

  // Potentially affected documentation files
  for (const docPath of graph.getDocumentationFiles().slice(0, 5)) {
    const lower = docPath.toLowerCase();
    const matchesTerm = requestSummary.extractedTerms.some((t) =>
      lower.includes(t)
    );
    if (matchesTerm || lower.endsWith("readme.md")) {
      if (!directSeedSet.has(docPath) && !indirectMap.has(docPath)) {
        indirectMap.set(docPath, {
          depth: 1,
          via: Array.from(directSeedSet)[0] ?? docPath,
          relationship: matchesTerm
            ? "Documentation path matches request terms."
            : "Project README may need updates after significant changes.",
        });
      }
    }
  }

  // Helper to construct AffectedFileAssessment
  const allAffectedSymbols = new Map<string, CodeSymbolInfo>();
  const allEntryPoints = new Map<string, EntryPoint>();
  const allSchemas = new Map<string, DatabaseSchemaInfo>();
  const allEnvVars = new Map<string, EnvVariableReference>();
  const externalPkgUsers = new Map<string, Set<string>>();
  const categoryByFile = new Map<string, ImpactCategory>();
  const riskByFile = new Map<string, ChangeRiskLevel>();

  const buildAssessment = (
    filePath: string,
    impactKind: "direct" | "indirect",
    relationship: string,
    depth: number,
    via: string | null,
    reasons: string[]
  ): AffectedFileAssessment => {
    const entry = graph.getFileEntry(filePath);
    const layers = graph.getLayersForFile(filePath);
    const symbols = graph.getSymbolsInFile(filePath);
    const routes = graph.getRoutesInFile(filePath);
    const eps = graph.getEntryPointsInFile(filePath);
    const schema = graph.getDatabaseSchemaInFile(filePath);
    const deps = graph.getDependenciesOf(filePath);
    const externals = graph.getExternalPackagesOf(filePath);
    const importers = graph.getImportersOf(filePath);
    const transitives = graph.getTransitiveDependents(filePath, 3, 40);
    const relTests = graph.findTestsForFiles([filePath]);
    const envRefs = graph.getEnvRefsInFile(filePath);

    for (const s of symbols) allAffectedSymbols.set(`${s.path}:${s.name}:${s.line}`, s);
    for (const r of routes) matchedRoutesMap.set(routeKey(r), r);
    for (const ep of eps) allEntryPoints.set(`${ep.kind}:${ep.path}`, ep);
    if (schema) allSchemas.set(schema.path, schema);
    for (const ev of envRefs) allEnvVars.set(ev.name, ev);
    for (const pkg of externals) {
      let users = externalPkgUsers.get(pkg);
      if (!users) {
        users = new Set();
        externalPkgUsers.set(pkg, users);
      }
      users.add(filePath);
    }

    const category = classifyFileCategory({
      filePath,
      isDirect: impactKind === "direct",
      isTest: Boolean(entry?.isTest),
      isConfig: Boolean(entry?.isConfig),
      isManifest: manifestPaths.has(filePath),
      isDoc: Boolean(entry?.isDocumentation),
      isSchema: Boolean(schema) || entry?.category === "schema",
    });

    const isEntryPoint = eps.some(
      (e) =>
        e.classification === "application" ||
        e.kind === "backend-entry" ||
        e.kind === "frontend-entry" ||
        e.kind === "api-route" ||
        e.kind === "app-layout" ||
        e.kind === "main-class"
    );
    const hasServerStartup = symbols.some((s) => s.kind === "server-startup");
    const hasExportedTypesWithImporters =
      importers.length > 0 &&
      symbols.some(
        (s) =>
          s.exported &&
          (s.kind === "interface" || s.kind === "type" || s.kind === "class")
      );

    const { riskLevel, riskReasons } = scoreRiskForFile({
      filePath,
      impactKind,
      category,
      depth,
      layers,
      directImporterCount: importers.length,
      transitiveDependentCount: transitives.length,
      routeCount: routes.length,
      isEntryPoint,
      hasServerStartup,
      hasExportedTypesWithImporters,
      hasSchema: Boolean(schema),
      unresolvedCountForFile: unresolvedByFile.get(filePath) ?? 0,
    });

    categoryByFile.set(filePath, category);
    riskByFile.set(filePath, riskLevel);

    const fileEvidence: SourceEvidence[] = [];
    if (routes.length > 0) {
      const r = routes[0];
      fileEvidence.push({
        filePath,
        startLine: r.line ?? null,
        endLine: r.line ?? null,
        lineEvidenceAvailable: typeof r.line === "number",
        symbol: r.handlerName,
        relationship: "route_definition",
        explanation: `Defines ${r.methods.join(",") || "ALL"} ${r.routePath}.`,
        confidence: r.confidence === "ast" ? "confirmed" : "heuristic",
      });
    } else if (symbols.length > 0) {
      const s = symbols.find((sym) => sym.exported) ?? symbols[0];
      fileEvidence.push({
        filePath,
        startLine: s.startLine ?? s.line ?? null,
        endLine: s.endLine ?? s.line ?? null,
        lineEvidenceAvailable: Number.isFinite(s.line),
        symbol: s.name,
        relationship: s.exported ? "exports_symbol" : "declares_symbol",
        explanation: `${s.exported ? "Exports" : "Declares"} ${s.kind} "${s.name}".`,
        confidence: s.confidence === "ast" ? "confirmed" : "heuristic",
      });
    } else {
      fileEvidence.push({
        filePath,
        startLine: null,
        endLine: null,
        lineEvidenceAvailable: false,
        relationship: impactKind === "direct" ? "direct_match" : "graph_traversal",
        explanation: reasons[0] ?? relationship,
        confidence: impactKind === "direct" ? "inferred" : "confirmed",
      });
    }

    return {
      filePath,
      relationship,
      category,
      impactKind,
      depth,
      via,
      riskLevel,
      riskReasons,
      explanation: reasons.join(" ") || relationship,
      symbols: symbols.slice(0, 10).map((s) => s.name),
      routes: routes.map((r) => `${r.methods.join(",") || "ALL"} ${r.routePath}`),
      dependencies: [...deps.slice(0, 10), ...externals.slice(0, 6)],
      relatedTests: relTests,
      layers,
      evidence: fileEvidence,
    };
  };

  const directlyAffectedFiles: AffectedFileAssessment[] = [];
  const indirectlyAffectedFiles: AffectedFileAssessment[] = [];
  const relatedTests: AffectedFileAssessment[] = [];
  const relatedConfigurationFiles: AffectedFileAssessment[] = [];
  const relatedDependencyFiles: AffectedFileAssessment[] = [];
  const relatedDocumentationFiles: AffectedFileAssessment[] = [];

  for (const [filePath, info] of sortedSeeds) {
    const assessment = buildAssessment(
      filePath,
      "direct",
      info.reasons[0] ?? "Matches requested change.",
      0,
      null,
      info.reasons
    );
    if (assessment.category === "test") relatedTests.push(assessment);
    else if (assessment.category === "configuration") relatedConfigurationFiles.push(assessment);
    else if (assessment.category === "dependency") relatedDependencyFiles.push(assessment);
    else if (assessment.category === "documentation") relatedDocumentationFiles.push(assessment);
    else directlyAffectedFiles.push(assessment);
  }

  const boundedIndirect = Array.from(indirectMap.entries())
    .sort((a, b) => a[1].depth - b[1].depth || a[0].localeCompare(b[0]))
    .slice(0, limits.maxIndirectFiles);

  for (const [filePath, info] of boundedIndirect) {
    const assessment = buildAssessment(
      filePath,
      "indirect",
      info.relationship,
      info.depth,
      info.via,
      [info.relationship]
    );
    if (assessment.category === "test") relatedTests.push(assessment);
    else if (assessment.category === "configuration") relatedConfigurationFiles.push(assessment);
    else if (assessment.category === "dependency") relatedDependencyFiles.push(assessment);
    else if (assessment.category === "documentation") relatedDocumentationFiles.push(assessment);
    else indirectlyAffectedFiles.push(assessment);
  }

  // External package details
  const depRecordMap = new Map<
    string,
    { version?: string; scope?: string; manifestPath?: string }
  >();
  for (const manifest of intel.dependencies.manifests) {
    for (const d of manifest.dependencies) {
      depRecordMap.set(d.name, {
        version: d.version,
        scope: d.scope,
        manifestPath: d.manifestPath,
      });
    }
  }

  const relatedDependencies: RelatedDependencyItem[] = Array.from(
    externalPkgUsers.entries()
  )
    .map(([name, users]) => {
      const rec = depRecordMap.get(name);
      return {
        name,
        version: rec?.version,
        scope: rec?.scope,
        manifestPath: rec?.manifestPath,
        usedByFiles: Array.from(users).sort(),
        isExternal: true,
      };
    })
    .sort((a, b) => b.usedByFiles.length - a.usedByFiles.length || a.name.localeCompare(b.name))
    .slice(0, 30);

  if (relatedDependencies.length > 0) {
    unresolvedItems.push({
      kind: "external-service",
      sourceFile: null,
      target: relatedDependencies
        .slice(0, 6)
        .map((d) => d.name)
        .join(", "),
      explanation: `${relatedDependencies.length} external package(s) are referenced; their internal implementations are outside the project scan.`,
      confidence: "confirmed",
    });
  }

  // Build bounded, cycle-safe typed impact graph
  const impactGraph = graph.buildImpactGraph({
    seedFiles: sortedSeeds.map(([p]) => p),
    maxDepth: limits.maxDepth,
    maxNodes: limits.maxNodes,
    maxEdges: limits.maxEdges,
    categoryByFile,
    riskByFile,
  });

  if (impactGraph.truncated && impactGraph.truncationReason) {
    limitations.push(impactGraph.truncationReason);
  }

  // Risk summary aggregation
  const allAssessments = [
    ...directlyAffectedFiles,
    ...indirectlyAffectedFiles,
    ...relatedTests,
    ...relatedConfigurationFiles,
    ...relatedDependencyFiles,
    ...relatedDocumentationFiles,
  ];

  const counts: Record<ChangeRiskLevel, number> = {
    low: 0,
    medium: 0,
    high: 0,
    critical: 0,
  };
  let overallRisk: ChangeRiskLevel = "low";
  const riskFactors = new Set<string>();

  for (const a of allAssessments) {
    counts[a.riskLevel] += 1;
    overallRisk = maxRisk(overallRisk, a.riskLevel);
    if (a.riskLevel === "critical" || a.riskLevel === "high") {
      for (const r of a.riskReasons) riskFactors.add(r);
    }
  }

  if (freshness.status === "stale") {
    riskFactors.add("Scan is stale; recent edits may not be reflected in this analysis.");
  } else if (freshness.status === "incomplete") {
    riskFactors.add("Scan is incomplete; some relationships or symbols may be missing.");
  }

  const matchedLayers = Array.from(
    new Set(allAssessments.flatMap((a) => a.layers))
  );
  const ambiguity = detectRequestAmbiguity({
    request: requestSummary,
    directMatches: sortedSeeds.length,
    totalFilesIndexed: nonExcludedFiles.length,
    hasIntelligence: true,
    matchedLayers,
  });

  if (sortedSeeds.length === 0) {
    assumptions.push(
      "No direct file, symbol, or route match was found; results reflect available scan limitations only."
    );
  } else {
    assumptions.push(
      `Static analysis assumes imports reflect active runtime usage for ${intel.statistics.filesAnalyzedForContent} analyzed file(s).`
    );
  }

  if (input.conversationDecisions && input.conversationDecisions.length > 0) {
    assumptions.push(
      `Incorporated ${input.conversationDecisions.length} prior conversation decision(s) as context.`
    );
  }
  if (input.activeTask) {
    assumptions.push(
      `Active task plan "${input.activeTask.title}" (${input.activeTask.status}) was available as context.`
    );
  }

  const recommendedNextSteps: string[] = [];
  if (freshness.needsRefresh) {
    recommendedNextSteps.push(
      "Refresh the codebase intelligence scan to ensure analysis reflects the latest project state."
    );
  }
  if (ambiguity.isAmbiguous) {
    recommendedNextSteps.push(
      "Clarify the ambiguous request details before creating an implementation plan."
    );
  }
  if (relatedTests.length > 0) {
    recommendedNextSteps.push(
      `Plan to run ${relatedTests.length} related test file(s) after implementation.`
    );
  } else if (intel.testingInfrastructure && intel.testingInfrastructure.testFiles.length === 0) {
    recommendedNextSteps.push(
      "No automated test files were detected; consider adding verification tests alongside the change."
    );
  }
  if (overallRisk === "critical" || overallRisk === "high") {
    recommendedNextSteps.push(
      "Review high/critical risk files and their callers carefully before approving execution."
    );
  }
  if (unresolvedItems.some((u) => u.kind === "unresolved-import" || u.kind === "dynamic-import")) {
    recommendedNextSteps.push(
      "Manually verify dynamic or unresolved imports that static analysis could not trace."
    );
  }
  if (recommendedNextSteps.length === 0) {
    recommendedNextSteps.push("Proceed to review directly affected files and prepare a Stage 10.2 plan.");
  }

  const riskExplanation =
    riskFactors.size > 0
      ? Array.from(riskFactors).slice(0, 4).join(" ")
      : `Overall risk is ${overallRisk} based on ${allAssessments.length} affected file(s) with no sensitive layer or wide blast radius detected.`;

  return {
    analysisId,
    projectId: input.projectId,
    projectSource: input.projectSource,
    generatedAt,
    readOnly: true,
    requestSummary,
    scanStatus: baseScanStatus,
    scanTimestamp: intel.scannedAt,
    freshness,
    completeness: intel.completeness,
    directlyAffectedFiles,
    indirectlyAffectedFiles,
    relatedTests,
    relatedConfigurationFiles,
    relatedDependencyFiles,
    relatedDocumentationFiles,
    relatedRoutes: Array.from(matchedRoutesMap.values()),
    relatedSymbols: Array.from(allAffectedSymbols.values()).slice(0, 60),
    relatedDependencies,
    relatedEnvVariables: Array.from(allEnvVars.values()).slice(0, 30),
    entryPoints: Array.from(allEntryPoints.values()),
    databaseSchemas: Array.from(allSchemas.values()),
    impactGraph,
    riskSummary: {
      overallRisk,
      counts,
      factors: Array.from(riskFactors).slice(0, 10),
      explanation: riskExplanation,
    },
    unresolvedRelationships: unresolvedItems.slice(0, 40),
    ambiguity,
    assumptions,
    limitations: Array.from(new Set(limitations)),
    evidence: evidenceBag,
    recommendedNextSteps,
  };
}
