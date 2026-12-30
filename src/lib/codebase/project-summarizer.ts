import type {
  ApiRouteInfo,
  ArchitectureLayerId,
  ArchitectureOverview,
  DatabaseSchemaInfo,
  DependencyInfo,
  EntryPoint,
  EntryPointKind,
  FileRelationship,
  ImportGraphSummary,
  LanguageSummary,
  ProjectIntelligence,
  ScanCompleteness,
  ScanStatistics,
  ScannerProjectMetadata,
  TechnologySummary,
} from "@/lib/codebase/types";

/**
 * Deterministic, evidence-based summary generator.
 * Never claims understanding of business logic or uninspected files.
 */
export function buildProjectSummary(params: {
  metadata: ScannerProjectMetadata;
  primaryLanguage: string | null;
  secondaryLanguages: string[];
  languages: LanguageSummary[];
  technologies: TechnologySummary[];
  dependencies: DependencyInfo;
  entryPoints: EntryPoint[];
  apiRoutes: ApiRouteInfo[];
  databaseSchemas: DatabaseSchemaInfo[];
  importGraph: ImportGraphSummary;
  architecture: ArchitectureOverview;
  statistics: ScanStatistics;
  completeness: ScanCompleteness;
}): string {
  const {
    metadata,
    primaryLanguage,
    secondaryLanguages,
    technologies,
    dependencies,
    entryPoints,
    apiRoutes,
    databaseSchemas,
    importGraph,
    architecture,
    statistics,
    completeness,
  } = params;

  const parts: string[] = [];

  const completenessLabel =
    completeness === "complete"
      ? "Complete static scan"
      : completeness === "partial"
        ? "Partial static scan"
        : "Metadata-only scan";

  parts.push(
    `${completenessLabel} of "${metadata.name}" (${metadata.storageEnvironment}): indexed ${statistics.totalFilesIndexed} file(s) across ${statistics.totalDirsIndexed} director${statistics.totalDirsIndexed === 1 ? "y" : "ies"}.`
  );

  if (primaryLanguage) {
    const secondaryText =
      secondaryLanguages.length > 0
        ? ` (secondary: ${secondaryLanguages.slice(0, 3).join(", ")})`
        : "";
    parts.push(`Primary language: ${primaryLanguage}${secondaryText}.`);
  }

  const frameworks = technologies
    .filter(
      (t) =>
        t.category === "framework" ||
        t.category === "meta-framework" ||
        t.category === "orm"
    )
    .map((t) => t.name);
  if (frameworks.length > 0) {
    parts.push(`Detected stack: ${frameworks.slice(0, 6).join(", ")}.`);
  }

  if (dependencies.packageManager) {
    parts.push(`Package manager: ${dependencies.packageManager}.`);
  }

  if (dependencies.manifests.length > 0) {
    parts.push(
      `Dependencies parsed from ${dependencies.manifests.length} manifest(s): ${dependencies.totalProduction} production, ${dependencies.totalDevelopment} dev.`
    );
  }

  if (entryPoints.length > 0 || apiRoutes.length > 0 || databaseSchemas.length > 0) {
    parts.push(
      `Found ${entryPoints.length} entry point(s), ${apiRoutes.length} API route(s), and ${databaseSchemas.length} schema/migration file(s).`
    );
  }

  if (importGraph.totalRelationships > 0) {
    parts.push(
      `Mapped ${importGraph.totalRelationships} import statement(s) (${importGraph.resolvedLocalCount} resolved local, ${importGraph.externalPackageCount} external${importGraph.circularDependencies.length > 0 ? `, ${importGraph.circularDependencies.length} circular cycle(s)` : ""}).`
    );
  }

  if (architecture.layers.length > 0) {
    parts.push(architecture.summary);
  }

  return parts.join(" ");
}

/* -------------------------------------------------------------------------- */
/* Stage 3 Query Helpers (clean, deterministic helpers over ProjectIntelligence) */
/* -------------------------------------------------------------------------- */

export function findFilesByLayer(
  intelligence: ProjectIntelligence,
  layerId: ArchitectureLayerId
): string[] {
  return (
    intelligence.architecture.layers.find((layer) => layer.id === layerId)
      ?.files ?? []
  );
}

export function findImportersOf(
  intelligence: ProjectIntelligence,
  targetPath: string
): FileRelationship[] {
  return intelligence.relationships.filter(
    (rel) => rel.resolvedTarget === targetPath
  );
}

export function findDependenciesOf(
  intelligence: ProjectIntelligence,
  sourcePath: string
): FileRelationship[] {
  return intelligence.relationships.filter(
    (rel) => rel.sourceFile === sourcePath
  );
}

export function findEntryPointsByKind(
  intelligence: ProjectIntelligence,
  kind: EntryPointKind
): EntryPoint[] {
  return intelligence.entryPoints.filter((entry) => entry.kind === kind);
}

export function findApiRoutes(
  intelligence: ProjectIntelligence
): ApiRouteInfo[] {
  return intelligence.apiRoutes;
}

export function findDatabaseSchemas(
  intelligence: ProjectIntelligence
): DatabaseSchemaInfo[] {
  return intelligence.databaseSchemas;
}

export function findTestScripts(
  intelligence: ProjectIntelligence
): { name: string; command: string; manifestPath: string }[] {
  return Object.entries(intelligence.availableScripts)
    .filter(([name]) => /test|spec|check|lint/i.test(name))
    .map(([name, info]) => ({
      name,
      command: info.command,
      manifestPath: info.manifestPath,
    }));
}

/**
 * Returns files transitively importing `targetPath` (up to `maxDepth`)
 * to estimate files likely affected by a change.
 */
export function getAffectedFiles(
  intelligence: ProjectIntelligence,
  targetPath: string,
  maxDepth = 3
): string[] {
  const reverseGraph = new Map<string, string[]>();
  for (const rel of intelligence.relationships) {
    if (rel.status !== "resolved-local" || !rel.resolvedTarget) continue;
    let list = reverseGraph.get(rel.resolvedTarget);
    if (!list) {
      list = [];
      reverseGraph.set(rel.resolvedTarget, list);
    }
    if (!list.includes(rel.sourceFile)) list.push(rel.sourceFile);
  }

  const visited = new Set<string>([targetPath]);
  const affected: string[] = [];
  let frontier: string[] = [targetPath];

  for (let depth = 0; depth < maxDepth && frontier.length > 0; depth++) {
    const nextFrontier: string[] = [];
    for (const current of frontier) {
      const importers = reverseGraph.get(current) ?? [];
      for (const importer of importers) {
        if (!visited.has(importer)) {
          visited.add(importer);
          affected.push(importer);
          nextFrontier.push(importer);
        }
      }
    }
    frontier = nextFrontier;
  }

  return affected.sort();
}
