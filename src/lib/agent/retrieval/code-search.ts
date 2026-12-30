import type {
  ProjectIntelligence,
  FileInventoryEntry,
} from "@/lib/codebase/types";
import type { FileTreeNode } from "@/lib/project-types";
import type { CodeSearchResult } from "@/lib/agent/types";

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "that",
  "this",
  "with",
  "from",
  "how",
  "does",
  "what",
  "where",
  "when",
  "which",
  "who",
  "why",
  "can",
  "could",
  "would",
  "should",
  "into",
  "about",
  "have",
  "has",
  "are",
  "was",
  "were",
  "will",
  "your",
  "our",
  "please",
  "explain",
  "show",
  "find",
  "help",
  "want",
  "need",
  "make",
  "add",
  "change",
  "update",
  "create",
  "fix",
  "project",
  "code",
  "file",
  "files",
  "work",
  "works",
]);

const TOPIC_EXPANSIONS: Array<{ triggers: string[]; terms: string[] }> = [
  {
    triggers: ["auth", "login", "signup", "signin", "session", "oauth", "password", "verify"],
    terms: ["auth", "session", "login", "signup", "oauth", "account", "verify", "middleware", "proxy"],
  },
  {
    triggers: ["db", "database", "prisma", "sql", "schema", "migration", "model", "postgres", "neon"],
    terms: ["prisma", "schema", "database", "db", "migration", "sql", "model", "pool", "query"],
  },
  {
    triggers: ["api", "route", "endpoint", "backend", "server", "handler"],
    terms: ["api", "route", "endpoint", "handler", "server", "controller"],
  },
  {
    triggers: ["dashboard", "workspace", "home", "page", "ui", "frontend"],
    terms: ["dashboard", "workspace", "page", "layout", "shell", "component"],
  },
  {
    triggers: ["test", "tests", "testing", "spec", "jest", "vitest"],
    terms: ["test", "spec", "__tests__", "tests"],
  },
  {
    triggers: ["config", "env", "setting", "settings", "build"],
    terms: ["config", "env", "settings", "next.config", "tsconfig", "package.json"],
  },
  {
    triggers: ["github", "repo", "repository", "git", "branch"],
    terms: ["github", "repo", "branch", "installation", "git"],
  },
  {
    triggers: ["scan", "scanner", "intelligence", "analyze", "graph", "import"],
    terms: ["scan", "scanner", "intelligence", "analyzer", "import", "architecture"],
  },
];

export function extractSearchKeywords(query: string): string[] {
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));

  const expanded = new Set<string>(tokens);
  for (const group of TOPIC_EXPANSIONS) {
    if (tokens.some((t) => group.triggers.includes(t))) {
      for (const term of group.terms) {
        expanded.add(term);
      }
    }
  }
  return Array.from(expanded);
}

export interface SearchProjectCodeInput {
  query: string;
  intelligence: ProjectIntelligence | null;
  fallbackFileTree?: FileTreeNode[];
  maxResults?: number;
  sourceAvailable?: boolean;
  /** Optional explicit file path hints mentioned by the user */
  explicitPaths?: string[];
}

export function extractExplicitPathHints(query: string): string[] {
  const matches = query.match(
    /(?:^|\s|["'`(])([a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+(?:\.[a-zA-Z0-9]+)?)/g
  );
  if (!matches) return [];
  const results = new Set<string>();
  for (const raw of matches) {
    const cleaned = raw.trim().replace(/^["'`(]+|["'`.,:;)]+$/g, "");
    if (cleaned.includes("/") && !cleaned.startsWith("http")) {
      results.add(cleaned);
    }
  }
  return Array.from(results);
}

function buildRelationMaps(intelligence: ProjectIntelligence | null): {
  importersByPath: Map<string, string[]>;
  depsByPath: Map<string, string[]>;
} {
  const importersByPath = new Map<string, string[]>();
  const depsByPath = new Map<string, string[]>();

  if (!intelligence) {
    return { importersByPath, depsByPath };
  }

  for (const rel of intelligence.relationships) {
    if (!rel.resolvedTarget) continue;
    const deps = depsByPath.get(rel.sourceFile) ?? [];
    if (!deps.includes(rel.resolvedTarget)) {
      deps.push(rel.resolvedTarget);
      depsByPath.set(rel.sourceFile, deps);
    }
    const importers = importersByPath.get(rel.resolvedTarget) ?? [];
    if (!importers.includes(rel.sourceFile)) {
      importers.push(rel.sourceFile);
      importersByPath.set(rel.resolvedTarget, importers);
    }
  }

  return { importersByPath, depsByPath };
}

/**
 * Intelligent, evidence-based project file search built on Stage 2
 * ProjectIntelligence. Never fabricates paths.
 */
export function searchProjectFiles(
  input: SearchProjectCodeInput
): CodeSearchResult[] {
  const maxResults = input.maxResults ?? 15;
  const sourceAvailable = input.sourceAvailable ?? true;
  const keywords = extractSearchKeywords(input.query);
  const explicitPaths =
    input.explicitPaths ?? extractExplicitPathHints(input.query);
  const queryLower = input.query.toLowerCase();

  const { importersByPath, depsByPath } = buildRelationMaps(
    input.intelligence
  );

  // Build candidate list from Stage 2 inventory, or fallback tree if never scanned
  const candidates: Array<{
    path: string;
    name: string;
    category: string;
    language: string | null;
    isTest: boolean;
    isConfig: boolean;
    contentAvailable: boolean;
  }> = [];

  if (input.intelligence) {
    for (const file of input.intelligence.files as FileInventoryEntry[]) {
      if (file.excluded || file.isAsset) continue;
      candidates.push({
        path: file.path,
        name: file.name,
        category: file.category,
        language: file.language,
        isTest: file.isTest,
        isConfig: file.isConfig,
        contentAvailable: file.contentAvailable,
      });
    }
  } else if (input.fallbackFileTree) {
    for (const node of input.fallbackFileTree) {
      if (node.type !== "file") continue;
      candidates.push({
        path: node.path,
        name: node.name,
        category: "other",
        language: null,
        isTest: /\.(test|spec)\./i.test(node.name),
        isConfig: /config|package\.json|tsconfig|prisma/i.test(node.path),
        contentAvailable: false,
      });
    }
  }

  const entryPointSet = new Set(
    (input.intelligence?.entryPoints ?? []).map((e) => e.path)
  );
  const apiRouteMap = new Map(
    (input.intelligence?.apiRoutes ?? []).map((r) => [r.path, r])
  );
  const dbSchemaMap = new Map(
    (input.intelligence?.databaseSchemas ?? []).map((s) => [s.path, s])
  );
  const symbolByPath = new Map<string, string[]>();
  for (const item of input.intelligence?.componentsAndHooks ?? []) {
    const list = symbolByPath.get(item.path) ?? [];
    list.push(item.name);
    symbolByPath.set(item.path, list);
  }

  const scored = new Map<string, CodeSearchResult>();

  for (const file of candidates) {
    const pathLower = file.path.toLowerCase();
    const nameLower = file.name.toLowerCase();
    let score = 0;
    const reasons: string[] = [];

    // 1. Explicit path mention in user prompt
    for (const hint of explicitPaths) {
      const h = hint.toLowerCase();
      if (pathLower === h || pathLower.endsWith(h)) {
        score += 120;
        reasons.push("explicitly mentioned in request");
      } else if (pathLower.includes(h)) {
        score += 70;
        reasons.push("matches path hint");
      }
    }

    // 2. Keyword matching on path / filename
    for (const kw of keywords) {
      if (nameLower.includes(kw)) {
        score += 22;
        if (reasons.length < 3) reasons.push(`filename matches "${kw}"`);
      } else if (pathLower.includes(kw)) {
        score += 12;
        if (reasons.length < 3) reasons.push(`path matches "${kw}"`);
      }
    }

    // 3. Symbol (component/hook) name match
    const symbols = symbolByPath.get(file.path);
    if (symbols) {
      for (const sym of symbols) {
        const symLower = sym.toLowerCase();
        if (keywords.some((kw) => symLower.includes(kw))) {
          score += 28;
          if (reasons.length < 3) reasons.push(`exports symbol "${sym}"`);
        }
      }
    }

    // 4. Database schema model match
    const dbSchema = dbSchemaMap.get(file.path);
    if (dbSchema) {
      if (
        keywords.some((kw) =>
          ["db", "database", "prisma", "schema", "model", "migration", "sql"].includes(kw)
        )
      ) {
        score += 35;
        reasons.push(`database schema (${dbSchema.kind})`);
      }
      for (const model of dbSchema.models) {
        if (keywords.some((kw) => model.toLowerCase().includes(kw))) {
          score += 20;
          if (reasons.length < 3) reasons.push(`defines model "${model}"`);
        }
      }
    }

    // 5. API route match
    const apiRoute = apiRouteMap.get(file.path);
    if (apiRoute) {
      if (
        keywords.some((kw) =>
          ["api", "route", "endpoint", "backend", "server"].includes(kw)
        )
      ) {
        score += 20;
        reasons.push(`API route ${apiRoute.routePath}`);
      }
      if (
        keywords.some((kw) => apiRoute.routePath.toLowerCase().includes(kw))
      ) {
        score += 30;
        reasons.push(`route matches "${apiRoute.routePath}"`);
      }
    }

    // 6. Entry point boost
    if (entryPointSet.has(file.path)) {
      if (
        queryLower.includes("work") ||
        queryLower.includes("overview") ||
        queryLower.includes("architecture") ||
        queryLower.includes("entry") ||
        score > 0
      ) {
        score += 12;
        if (reasons.length < 3) reasons.push("entry point");
      }
    }

    // 7. Test file boost when asking about tests
    if (
      file.isTest &&
      (queryLower.includes("test") || queryLower.includes("spec"))
    ) {
      score += 30;
      reasons.push("test file");
    }

    // 8. Core manifest / config boost for general architecture questions
    if (
      (file.path === "package.json" ||
        file.path === "README.md" ||
        file.path === "prisma/schema.prisma") &&
      (score > 0 ||
        queryLower.includes("how does") ||
        queryLower.includes("overview") ||
        queryLower.includes("architecture"))
    ) {
      score += 18;
      if (reasons.length < 3) reasons.push("key project manifest");
    }

    // 9. Slight boost for well-connected files
    const importerCount = (importersByPath.get(file.path) ?? []).length;
    if (score > 0 && importerCount > 0) {
      score += Math.min(importerCount * 2, 10);
    }

    if (score > 0) {
      scored.set(file.path, {
        path: file.path,
        relevanceScore: score,
        reason: reasons.slice(0, 3).join("; ") || "relevant file",
        category: file.category,
        language: file.language,
        sourceAvailable: sourceAvailable || file.contentAvailable,
        retrievalStatus: sourceAvailable
          ? "retrieved"
          : "unavailable_needs_reconnect",
        importers: importersByPath.get(file.path)?.slice(0, 6),
        dependencies: depsByPath.get(file.path)?.slice(0, 6),
      });
    }
  }

  // Pull in 1-hop related files (importers / dependencies) of top matches
  const initialTop = Array.from(scored.values())
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, 5);

  for (const top of initialTop) {
    for (const relPath of [...(top.importers ?? []), ...(top.dependencies ?? [])]) {
      if (scored.has(relPath)) continue;
      scored.set(relPath, {
        path: relPath,
        relevanceScore: Math.max(8, Math.floor(top.relevanceScore * 0.35)),
        reason: `related to ${top.path}`,
        category: "source",
        language: null,
        sourceAvailable,
        retrievalStatus: sourceAvailable
          ? "retrieved"
          : "unavailable_needs_reconnect",
        importers: importersByPath.get(relPath)?.slice(0, 6),
        dependencies: depsByPath.get(relPath)?.slice(0, 6),
      });
    }
  }

  return Array.from(scored.values())
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, maxResults);
}
