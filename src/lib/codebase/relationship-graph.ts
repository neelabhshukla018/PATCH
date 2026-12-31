import type {
  ApiRouteInfo,
  ArchitectureLayerId,
  CodeSymbolInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  ImpactAnalysisReport,
  ProjectIntelligence,
} from "@/lib/codebase/types";

export interface TransitiveDependent {
  path: string;
  depth: number;
  via: string;
}

export interface GraphNeighborhood {
  filePath: string;
  importers: string[];
  dependencies: string[];
  externalPackages: string[];
  transitiveDependents: TransitiveDependent[];
  symbols: CodeSymbolInfo[];
  relatedTests: string[];
}

export class ProjectRelationshipGraph {
  private readonly intelligence: ProjectIntelligence;
  private readonly importersByFile = new Map<string, Set<string>>();
  private readonly depsByFile = new Map<string, Set<string>>();
  private readonly externalsByFile = new Map<string, Set<string>>();
  private readonly symbolsByFile = new Map<string, CodeSymbolInfo[]>();
  private readonly fileToLayers = new Map<string, ArchitectureLayerId[]>();
  private readonly apiRoutesByFile = new Map<string, ApiRouteInfo[]>();
  private readonly entryPointsByFile = new Map<string, EntryPoint[]>();
  private readonly dbSchemaByFile = new Map<string, DatabaseSchemaInfo>();
  private readonly testFiles: string[];

  constructor(intelligence: ProjectIntelligence) {
    this.intelligence = intelligence;
    this.testFiles = intelligence.files
      .filter((f) => !f.excluded && f.isTest)
      .map((f) => f.path);

    for (const rel of intelligence.relationships) {
      if (rel.status === "resolved-local" && rel.resolvedTarget) {
        let deps = this.depsByFile.get(rel.sourceFile);
        if (!deps) {
          deps = new Set();
          this.depsByFile.set(rel.sourceFile, deps);
        }
        deps.add(rel.resolvedTarget);

        let importers = this.importersByFile.get(rel.resolvedTarget);
        if (!importers) {
          importers = new Set();
          this.importersByFile.set(rel.resolvedTarget, importers);
        }
        importers.add(rel.sourceFile);
      } else if (rel.status === "external-package") {
        let ext = this.externalsByFile.get(rel.sourceFile);
        if (!ext) {
          ext = new Set();
          this.externalsByFile.set(rel.sourceFile, ext);
        }
        ext.add(rel.importedModule);
      }
    }

    for (const sym of intelligence.symbolIndex?.symbols ?? []) {
      let arr = this.symbolsByFile.get(sym.path);
      if (!arr) {
        arr = [];
        this.symbolsByFile.set(sym.path, arr);
      }
      arr.push(sym);
    }

    for (const layer of intelligence.architecture.layers) {
      for (const filePath of layer.files) {
        let arr = this.fileToLayers.get(filePath);
        if (!arr) {
          arr = [];
          this.fileToLayers.set(filePath, arr);
        }
        arr.push(layer.id);
      }
    }

    for (const route of intelligence.apiRoutes) {
      let arr = this.apiRoutesByFile.get(route.path);
      if (!arr) {
        arr = [];
        this.apiRoutesByFile.set(route.path, arr);
      }
      arr.push(route);
    }
    for (const entry of intelligence.entryPoints) {
      let arr = this.entryPointsByFile.get(entry.path);
      if (!arr) {
        arr = [];
        this.entryPointsByFile.set(entry.path, arr);
      }
      arr.push(entry);
    }
    for (const schema of intelligence.databaseSchemas) {
      this.dbSchemaByFile.set(schema.path, schema);
    }
  }

  getImportersOf(filePath: string): string[] {
    return Array.from(this.importersByFile.get(filePath) ?? []).sort();
  }

  getDependenciesOf(filePath: string): string[] {
    return Array.from(this.depsByFile.get(filePath) ?? []).sort();
  }

  getExternalPackagesOf(filePath: string): string[] {
    return Array.from(this.externalsByFile.get(filePath) ?? []).sort();
  }

  getSymbolsInFile(filePath: string): CodeSymbolInfo[] {
    return this.symbolsByFile.get(filePath) ?? [];
  }

  getTransitiveDependents(
    filePath: string,
    maxDepth = 4,
    maxResults = 60
  ): TransitiveDependent[] {
    const visited = new Set<string>([filePath]);
    const queue: Array<{ path: string; depth: number }> = [
      { path: filePath, depth: 0 },
    ];
    const results: TransitiveDependent[] = [];

    while (queue.length > 0 && results.length < maxResults) {
      const current = queue.shift()!;
      if (current.depth >= maxDepth) continue;

      for (const importer of this.getImportersOf(current.path)) {
        if (visited.has(importer)) continue;
        visited.add(importer);
        const depth = current.depth + 1;
        results.push({ path: importer, depth, via: current.path });
        if (results.length >= maxResults) break;
        queue.push({ path: importer, depth });
      }
    }

    return results;
  }

  searchSymbols(query: string, limit = 30): CodeSymbolInfo[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const symbols = this.intelligence.symbolIndex?.symbols ?? [];
    const matches: CodeSymbolInfo[] = [];
    for (const sym of symbols) {
      if (
        sym.name.toLowerCase().includes(q) ||
        sym.path.toLowerCase().includes(q)
      ) {
        matches.push(sym);
        if (matches.length >= limit) break;
      }
    }
    return matches;
  }

  findRelatedFilesByTopic(topic: string, limit = 40): string[] {
    const t = topic.trim().toLowerCase();
    if (!t) return [];
    const directMatches = new Set<string>();

    for (const file of this.intelligence.files) {
      if (file.excluded) continue;
      if (file.path.toLowerCase().includes(t)) {
        directMatches.add(file.path);
      }
    }

    for (const sym of this.intelligence.symbolIndex?.symbols ?? []) {
      if (sym.name.toLowerCase().includes(t)) {
        directMatches.add(sym.path);
      }
    }

    // Include 1-hop neighbors of direct matches up to limit
    const result = new Set<string>(directMatches);
    for (const path of directMatches) {
      if (result.size >= limit) break;
      for (const imp of this.getImportersOf(path)) {
        result.add(imp);
        if (result.size >= limit) break;
      }
      for (const dep of this.getDependenciesOf(path)) {
        result.add(dep);
        if (result.size >= limit) break;
      }
    }

    return Array.from(result).slice(0, limit);
  }

  /**
   * Finds relevant test files for a set of changed/target files using
   * both direct import relationships and naming conventions.
   */
  findTestsForFiles(targetFiles: string[]): string[] {
    const matched = new Set<string>();
    const targetSet = new Set(targetFiles);
    const affectedWithDependents = new Set<string>(targetFiles);

    for (const f of targetFiles) {
      if (this.testFiles.includes(f)) matched.add(f);
      for (const dep of this.getTransitiveDependents(f, 3, 40)) {
        affectedWithDependents.add(dep.path);
        if (this.testFiles.includes(dep.path)) {
          matched.add(dep.path);
        }
      }
    }

    const baseNames = targetFiles.map((p) => {
      const name = p.split("/").pop() ?? p;
      return name.replace(/\.[a-z0-9]+$/i, "").toLowerCase();
    });

    for (const testPath of this.testFiles) {
      if (matched.has(testPath)) continue;
      const deps = this.getDependenciesOf(testPath);
      if (deps.some((d) => targetSet.has(d) || affectedWithDependents.has(d))) {
        matched.add(testPath);
        continue;
      }
      const lower = testPath.toLowerCase();
      if (baseNames.some((b) => b.length >= 4 && lower.includes(b))) {
        matched.add(testPath);
      }
    }

    return Array.from(matched).sort();
  }

  getNeighborhood(filePath: string): GraphNeighborhood {
    return {
      filePath,
      importers: this.getImportersOf(filePath),
      dependencies: this.getDependenciesOf(filePath),
      externalPackages: this.getExternalPackagesOf(filePath),
      transitiveDependents: this.getTransitiveDependents(filePath, 3, 40),
      symbols: this.getSymbolsInFile(filePath),
      relatedTests: this.findTestsForFiles([filePath]),
    };
  }

  traceImpact(targetFiles: string[]): ImpactAnalysisReport {
    const directImporters = new Set<string>();
    const directDependencies = new Set<string>();
    const transitiveMap = new Map<string, TransitiveDependent>();
    const affectedLayers = new Set<ArchitectureLayerId>();
    const affectedApiRoutes = new Map<string, ApiRouteInfo>();
    const affectedSchemas = new Map<string, DatabaseSchemaInfo>();
    const affectedSymbols: CodeSymbolInfo[] = [];
    const matchedEntryPoints: EntryPoint[] = [];
    const seenEntryKeys = new Set<string>();
    const potentialBreakingChanges: string[] = [];
    const routeKey = (r: ApiRouteInfo) =>
      `${r.path}:${r.line ?? 0}:${r.methods.join(",")}:${r.routePath}`;

    for (const file of targetFiles) {
      for (const imp of this.getImportersOf(file)) {
        if (!targetFiles.includes(imp)) directImporters.add(imp);
      }
      for (const dep of this.getDependenciesOf(file)) {
        if (!targetFiles.includes(dep)) directDependencies.add(dep);
      }
      for (const td of this.getTransitiveDependents(file, 4, 60)) {
        if (targetFiles.includes(td.path)) continue;
        const existing = transitiveMap.get(td.path);
        if (!existing || td.depth < existing.depth) {
          transitiveMap.set(td.path, td);
        }
      }
      for (const layer of this.fileToLayers.get(file) ?? []) {
        affectedLayers.add(layer);
      }
      for (const route of this.apiRoutesByFile.get(file) ?? []) {
        affectedApiRoutes.set(routeKey(route), route);
      }
      for (const entry of this.entryPointsByFile.get(file) ?? []) {
        const key = `${entry.kind}:${entry.path}`;
        if (!seenEntryKeys.has(key)) {
          seenEntryKeys.add(key);
          matchedEntryPoints.push(entry);
        }
      }
      const schema = this.dbSchemaByFile.get(file);
      if (schema) affectedSchemas.set(schema.path, schema);

      const fileSymbols = this.getSymbolsInFile(file);
      affectedSymbols.push(...fileSymbols);

      const exportedTypes = fileSymbols.filter(
        (s) => s.exported && (s.kind === "interface" || s.kind === "type" || s.kind === "class")
      );
      if (exportedTypes.length > 0 && this.getImportersOf(file).length > 0) {
        potentialBreakingChanges.push(
          `${file} exports ${exportedTypes.length} type/interface/class symbol(s) used by ${this.getImportersOf(file).length} importer(s).`
        );
      }
    }

    for (const td of transitiveMap.values()) {
      for (const route of this.apiRoutesByFile.get(td.path) ?? []) {
        affectedApiRoutes.set(routeKey(route), route);
      }
      const schema = this.dbSchemaByFile.get(td.path);
      if (schema) affectedSchemas.set(schema.path, schema);
      for (const layer of this.fileToLayers.get(td.path) ?? []) {
        affectedLayers.add(layer);
      }
    }

    const isEntryPoint = matchedEntryPoints.some(
      (e) =>
        e.classification === "application" ||
        e.kind === "backend-entry" ||
        e.kind === "frontend-entry" ||
        e.kind === "app-layout" ||
        e.kind === "api-route" ||
        e.kind === "main-class" ||
        e.kind === "cli-entry"
    );
    const hasServerStartup = affectedSymbols.some(
      (s) => s.kind === "server-startup"
    );
    const apiRoutesList = Array.from(affectedApiRoutes.values());
    const apiHandlerRelationships = apiRoutesList.map((r) => ({
      routePath: r.routePath,
      methods: r.methods,
      filePath: r.path,
      ...(r.line !== undefined ? { line: r.line } : {}),
      ...(r.handlerName ? { handlerName: r.handlerName } : {}),
      ...(r.handlerType ? { handlerType: r.handlerType } : {}),
    }));

    const affectedTests = this.findTestsForFiles(targetFiles);
    const touchesSensitiveLayer =
      affectedLayers.has("auth") ||
      affectedLayers.has("database") ||
      affectedLayers.has("middleware");

    if (affectedSchemas.size > 0) {
      potentialBreakingChanges.push(
        "Database schema or migration files are involved; verify backward compatibility."
      );
    }
    if (affectedLayers.has("auth")) {
      potentialBreakingChanges.push(
        "Authentication/authorization layer is affected; verify ownership and session guards."
      );
    }
    if (isEntryPoint && hasServerStartup) {
      potentialBreakingChanges.push(
        "Target includes server startup logic; breaking changes may prevent the application from booting."
      );
    } else if (isEntryPoint && apiRoutesList.length > 0) {
      potentialBreakingChanges.push(
        `Target is an application entry point serving ${apiRoutesList.length} API route(s).`
      );
    }

    const riskReasons: string[] = [];
    if (touchesSensitiveLayer) {
      const sensitive = Array.from(affectedLayers).filter(
        (l) => l === "auth" || l === "database" || l === "middleware"
      );
      riskReasons.push(`Touches sensitive layer(s): ${sensitive.join(", ")}.`);
    }
    if (transitiveMap.size >= 10) {
      riskReasons.push(`High blast radius: ${transitiveMap.size} transitive dependent(s).`);
    } else if (transitiveMap.size >= 3) {
      riskReasons.push(`${transitiveMap.size} transitive dependent(s) rely on target.`);
    }
    if (directImporters.size >= 2) {
      riskReasons.push(`Directly imported by ${directImporters.size} file(s).`);
    }
    if (apiRoutesList.length >= 4) {
      riskReasons.push(`Affects ${apiRoutesList.length} API route(s).`);
    } else if (apiRoutesList.length > 0) {
      riskReasons.push(`Directly or transitively affects ${apiRoutesList.length} API route(s).`);
    }
    if (isEntryPoint) {
      riskReasons.push("Target is an application entry point (zero importers does not imply zero risk).");
    }
    if (hasServerStartup) {
      riskReasons.push("Target contains server startup call(s) (e.g. listen()).");
    }
    if (affectedTests.length > 0) {
      riskReasons.push(`${affectedTests.length} related test file(s) identified.`);
    }

    let riskLevel: "low" | "medium" | "high" = "low";
    if (
      touchesSensitiveLayer ||
      transitiveMap.size >= 10 ||
      apiRoutesList.length >= 4 ||
      (isEntryPoint && (hasServerStartup || apiRoutesList.length >= 2))
    ) {
      riskLevel = "high";
    } else if (
      directImporters.size >= 2 ||
      apiRoutesList.length > 0 ||
      transitiveMap.size >= 3 ||
      isEntryPoint
    ) {
      riskLevel = "medium";
    }

    const riskExplanation =
      riskReasons.length > 0
        ? riskReasons.join(" ")
        : "Low risk: isolated file with no detected importers, API routes, sensitive layers, or application entry-point role.";

    const verificationStrategy: string[] = [];
    const scripts = this.intelligence.availableScripts ?? {};
    if (scripts.typecheck) verificationStrategy.push("Run typecheck (npm run typecheck)");
    if (scripts.lint) verificationStrategy.push("Run linter (npm run lint)");
    if (affectedTests.length > 0) {
      verificationStrategy.push(
        `Run ${affectedTests.length} affected test file(s): ${affectedTests.slice(0, 5).join(", ")}`
      );
    } else if (scripts.test) {
      verificationStrategy.push("Run test suite (npm test)");
    } else {
      verificationStrategy.push("No automated test script detected; verify manually.");
    }
    if (riskLevel === "high" && scripts.build) {
      verificationStrategy.push("Run production build validation (npm run build)");
    }

    return {
      targetFiles,
      directImporters: Array.from(directImporters).sort(),
      transitiveDependents: Array.from(transitiveMap.values()).sort(
        (a, b) => a.depth - b.depth || a.path.localeCompare(b.path)
      ),
      directDependencies: Array.from(directDependencies).sort(),
      affectedApiRoutes: apiRoutesList,
      affectedDatabaseSchemas: Array.from(affectedSchemas.values()),
      affectedTests,
      affectedLayers: Array.from(affectedLayers),
      affectedSymbols: affectedSymbols.slice(0, 120),
      entryPoints: matchedEntryPoints,
      isEntryPoint,
      apiHandlerRelationships,
      riskReasons,
      riskExplanation,
      potentialBreakingChanges,
      riskLevel,
      verificationStrategy,
    };
  }
}

export function createRelationshipGraph(
  intelligence: ProjectIntelligence
): ProjectRelationshipGraph {
  return new ProjectRelationshipGraph(intelligence);
}
