import type {
  ApiRouteInfo,
  ArchitectureLayerId,
  CodeSymbolInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  EnvVariableReference,
  FileInventoryEntry,
  FileRelationship,
  ImpactAnalysisReport,
  ProjectIntelligence,
} from "@/lib/codebase/types";
import type {
  ImpactGraphEdge,
  ImpactGraphEdgeType,
  ImpactGraphNode,
  ImpactGraphNodeType,
  ImpactGraphSnapshot,
  RelationshipConfidence,
  SourceEvidence,
} from "@/lib/codebase/change-understanding-types";

export interface TransitiveDependent {
  path: string;
  depth: number;
  via: string;
}

export interface BuildImpactGraphOptions {
  seedFiles: string[];
  maxDepth?: number;
  maxNodes?: number;
  maxEdges?: number;
  categoryByFile?: Map<string, ImpactGraphNode["category"]>;
  riskByFile?: Map<string, ImpactGraphNode["riskLevel"]>;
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
  private readonly relationshipsBySource = new Map<string, FileRelationship[]>();
  private readonly relationshipsByTarget = new Map<string, FileRelationship[]>();
  private readonly symbolsByFile = new Map<string, CodeSymbolInfo[]>();
  private readonly fileToLayers = new Map<string, ArchitectureLayerId[]>();
  private readonly fileByPath = new Map<string, FileInventoryEntry>();
  private readonly apiRoutesByFile = new Map<string, ApiRouteInfo[]>();
  private readonly entryPointsByFile = new Map<string, EntryPoint[]>();
  private readonly dbSchemaByFile = new Map<string, DatabaseSchemaInfo>();
  private readonly envRefsByFile = new Map<string, EnvVariableReference[]>();
  private readonly testFiles: string[];

  constructor(intelligence: ProjectIntelligence) {
    this.intelligence = intelligence;
    this.testFiles = intelligence.files
      .filter((f) => !f.excluded && f.isTest)
      .map((f) => f.path);

    for (const file of intelligence.files) {
      if (!file.excluded) {
        this.fileByPath.set(file.path, file);
      }
    }

    for (const rel of intelligence.relationships) {
      let bySource = this.relationshipsBySource.get(rel.sourceFile);
      if (!bySource) {
        bySource = [];
        this.relationshipsBySource.set(rel.sourceFile, bySource);
      }
      bySource.push(rel);

      if (rel.status === "resolved-local" && rel.resolvedTarget) {
        let byTarget = this.relationshipsByTarget.get(rel.resolvedTarget);
        if (!byTarget) {
          byTarget = [];
          this.relationshipsByTarget.set(rel.resolvedTarget, byTarget);
        }
        byTarget.push(rel);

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
    for (const envRef of intelligence.envVariableNames ?? []) {
      for (const f of envRef.files) {
        let arr = this.envRefsByFile.get(f);
        if (!arr) {
          arr = [];
          this.envRefsByFile.set(f, arr);
        }
        arr.push(envRef);
      }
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

  getFileEntry(filePath: string): FileInventoryEntry | undefined {
    return this.fileByPath.get(filePath);
  }

  getLayersForFile(filePath: string): ArchitectureLayerId[] {
    return this.fileToLayers.get(filePath) ?? [];
  }

  getRoutesInFile(filePath: string): ApiRouteInfo[] {
    return this.apiRoutesByFile.get(filePath) ?? [];
  }

  getEntryPointsInFile(filePath: string): EntryPoint[] {
    return this.entryPointsByFile.get(filePath) ?? [];
  }

  getDatabaseSchemaInFile(filePath: string): DatabaseSchemaInfo | undefined {
    return this.dbSchemaByFile.get(filePath);
  }

  getEnvRefsInFile(filePath: string): EnvVariableReference[] {
    return this.envRefsByFile.get(filePath) ?? [];
  }

  getRelationshipsFromFile(filePath: string): FileRelationship[] {
    return this.relationshipsBySource.get(filePath) ?? [];
  }

  getRelationshipsToFile(filePath: string): FileRelationship[] {
    return this.relationshipsByTarget.get(filePath) ?? [];
  }

  getTestFiles(): string[] {
    return [...this.testFiles];
  }

  getConfigFiles(): string[] {
    return this.intelligence.files
      .filter((f) => !f.excluded && f.isConfig)
      .map((f) => f.path);
  }

  getDocumentationFiles(): string[] {
    return this.intelligence.files
      .filter((f) => !f.excluded && f.isDocumentation)
      .map((f) => f.path);
  }

  getDynamicImports(): FileRelationship[] {
    return this.intelligence.relationships.filter(
      (r) => r.importType === "es-dynamic"
    );
  }

  getUnresolvedRelationships(): FileRelationship[] {
    return this.intelligence.relationships.filter(
      (r) =>
        r.status === "unresolved-local" ||
        r.status === "alias-unresolved" ||
        r.status === "unsupported"
    );
  }

  /**
   * Builds a bounded, cycle-safe, deduplicated typed impact graph around a set
   * of seed files for Stage 10.1 change understanding.
   */
  buildImpactGraph(options: BuildImpactGraphOptions): ImpactGraphSnapshot {
    const maxDepth = Math.min(Math.max(options.maxDepth ?? 4, 1), 8);
    const maxNodes = Math.min(Math.max(options.maxNodes ?? 150, 10), 500);
    const maxEdges = Math.min(Math.max(options.maxEdges ?? 300, 10), 1000);

    const nodes = new Map<string, ImpactGraphNode>();
    const edges = new Map<string, ImpactGraphEdge>();
    let truncated = false;
    let truncationReason: string | null = null;
    const cycleCount = this.intelligence.importGraph.circularDependencies.length;

    const addNode = (node: ImpactGraphNode): boolean => {
      if (nodes.has(node.id)) return true;
      if (nodes.size >= maxNodes) {
        truncated = true;
        truncationReason = `Graph reached maximum node limit (${maxNodes}).`;
        return false;
      }
      nodes.set(node.id, node);
      return true;
    };

    const addEdge = (
      source: string,
      target: string,
      type: ImpactGraphEdgeType,
      confidence: RelationshipConfidence,
      evidence?: SourceEvidence
    ): boolean => {
      const id = `${source}--${type}-->${target}`;
      if (edges.has(id)) return true;
      if (edges.size >= maxEdges) {
        truncated = true;
        truncationReason = `Graph reached maximum edge limit (${maxEdges}).`;
        return false;
      }
      edges.set(id, { id, source, target, type, confidence, evidence });
      return true;
    };

    const inferFileNodeType = (filePath: string): ImpactGraphNodeType => {
      const entry = this.fileByPath.get(filePath);
      if (entry?.isTest) return "test";
      if (entry?.isConfig) return "config";
      if (entry?.category === "schema" || this.dbSchemaByFile.has(filePath)) {
        return "schema";
      }
      return "file";
    };

    const ensureFileNode = (filePath: string): string | null => {
      const id = `file:${filePath}`;
      const layers = this.getLayersForFile(filePath);
      const ok = addNode({
        id,
        type: inferFileNodeType(filePath),
        label: filePath.split("/").pop() ?? filePath,
        filePath,
        layer: layers[0],
        category: options.categoryByFile?.get(filePath),
        riskLevel: options.riskByFile?.get(filePath),
      });
      return ok ? id : null;
    };

    const visitedFiles = new Set<string>();
    const queue: Array<{ path: string; depth: number }> = [];

    for (const seed of options.seedFiles) {
      if (visitedFiles.has(seed)) continue;
      if (!ensureFileNode(seed)) break;
      visitedFiles.add(seed);
      queue.push({ path: seed, depth: 0 });
    }

    while (queue.length > 0 && !truncated) {
      const current = queue.shift()!;
      const sourceNodeId = `file:${current.path}`;

      // File -> symbols declared/exported
      const fileSymbols = this.getSymbolsInFile(current.path).slice(0, 6);
      for (const sym of fileSymbols) {
        const symId = `symbol:${current.path}#${sym.name}`;
        if (!addNode({
          id: symId,
          type: sym.kind === "middleware" ? "middleware" : "symbol",
          label: sym.name,
          filePath: current.path,
          metadata: { kind: sym.kind, exported: sym.exported },
        })) {
          break;
        }
        const edgeType: ImpactGraphEdgeType = sym.exported
          ? "file_exports_symbol"
          : "file_declares_symbol";
        addEdge(sourceNodeId, symId, edgeType, sym.confidence === "ast" ? "confirmed" : "heuristic", {
          filePath: current.path,
          startLine: sym.startLine ?? sym.line ?? null,
          endLine: sym.endLine ?? sym.line ?? null,
          lineEvidenceAvailable: Number.isFinite(sym.line),
          symbol: sym.name,
          relationship: edgeType,
          explanation: `${current.path} ${sym.exported ? "exports" : "declares"} ${sym.kind} "${sym.name}".`,
          confidence: sym.confidence === "ast" ? "confirmed" : "heuristic",
        });
      }

      // File -> API routes & middleware
      for (const route of this.getRoutesInFile(current.path).slice(0, 6)) {
        const routeId = `route:${route.methods.join(",") || "ALL"} ${route.routePath}`;
        if (!addNode({
          id: routeId,
          type: "route",
          label: `${route.methods.join(",") || "ALL"} ${route.routePath}`,
          filePath: current.path,
        })) {
          break;
        }
        addEdge(sourceNodeId, routeId, "route_calls_service", route.confidence === "ast" ? "confirmed" : "heuristic", {
          filePath: current.path,
          startLine: route.line ?? null,
          endLine: route.line ?? null,
          lineEvidenceAvailable: typeof route.line === "number",
          symbol: route.handlerName,
          relationship: "route_definition",
          explanation: `Route ${route.methods.join(",") || "ALL"} ${route.routePath} is defined in ${current.path}.`,
          confidence: route.confidence === "ast" ? "confirmed" : "heuristic",
        });

        for (const mw of route.middleware ?? []) {
          const mwId = `middleware:${mw}`;
          if (addNode({ id: mwId, type: "middleware", label: mw })) {
            addEdge(routeId, mwId, "route_uses_middleware", route.confidence === "ast" ? "confirmed" : "inferred", {
              filePath: current.path,
              startLine: route.line ?? null,
              endLine: route.line ?? null,
              lineEvidenceAvailable: typeof route.line === "number",
              symbol: mw,
              relationship: "route_uses_middleware",
              explanation: `Route ${route.routePath} applies middleware "${mw}".`,
              confidence: route.confidence === "ast" ? "confirmed" : "inferred",
            });
          }
        }
      }

      // File -> DB schema
      const schema = this.getDatabaseSchemaInFile(current.path);
      if (schema) {
        const schemaId = `schema:${schema.path}`;
        if (addNode({ id: schemaId, type: "schema", label: `${schema.kind} (${schema.models.length} models)`, filePath: schema.path })) {
          addEdge(sourceNodeId, schemaId, "file_defines_schema", "confirmed");
        }
      }

      // File -> external packages (cap to 4 per file to keep graph readable)
      for (const pkg of this.getExternalPackagesOf(current.path).slice(0, 4)) {
        const pkgId = `package:${pkg}`;
        if (!addNode({ id: pkgId, type: "package", label: pkg })) break;
        addEdge(sourceNodeId, pkgId, "module_depends_on_package", "confirmed", {
          filePath: current.path,
          startLine: null,
          endLine: null,
          lineEvidenceAvailable: false,
          symbol: pkg,
          relationship: "module_depends_on_package",
          explanation: `${current.path} imports external package "${pkg}".`,
          confidence: "confirmed",
        });
      }

      // File -> env vars (cap to 4 per file)
      for (const ev of this.getEnvRefsInFile(current.path).slice(0, 4)) {
        const evId = `env:${ev.name}`;
        if (!addNode({ id: evId, type: "env", label: ev.name })) break;
        addEdge(sourceNodeId, evId, "file_references_env", "confirmed");
      }

      if (current.depth >= maxDepth) continue;

      // Outgoing local imports
      for (const rel of this.getRelationshipsFromFile(current.path)) {
        if (rel.status !== "resolved-local" || !rel.resolvedTarget) continue;
        const targetId = ensureFileNode(rel.resolvedTarget);
        if (!targetId) break;
        const isTestEdge = this.fileByPath.get(current.path)?.isTest;
        addEdge(
          sourceNodeId,
          targetId,
          isTestEdge ? "test_covers_file" : "file_imports_file",
          rel.importType === "es-dynamic" ? "inferred" : "confirmed",
          {
            filePath: current.path,
            startLine: null,
            endLine: null,
            lineEvidenceAvailable: false,
            symbol: rel.specifiers?.join(", "),
            relationship: isTestEdge ? "test_covers_file" : "file_imports_file",
            explanation: `${current.path} imports ${rel.resolvedTarget}${rel.specifiers?.length ? ` (${rel.specifiers.slice(0, 5).join(", ")})` : ""}.`,
            confidence: rel.importType === "es-dynamic" ? "inferred" : "confirmed",
          }
        );

        // Symbol consumption edges when specifiers match exported symbols
        if (rel.specifiers && rel.specifiers.length > 0) {
          const targetSyms = new Set(
            this.getSymbolsInFile(rel.resolvedTarget).map((s) => s.name)
          );
          for (const spec of rel.specifiers.slice(0, 4)) {
            if (targetSyms.has(spec)) {
              const targetSymId = `symbol:${rel.resolvedTarget}#${spec}`;
              if (nodes.has(targetSymId)) {
                addEdge(sourceNodeId, targetSymId, "symbol_consumes_symbol", "confirmed");
              }
            }
          }
        }

        if (!visitedFiles.has(rel.resolvedTarget)) {
          visitedFiles.add(rel.resolvedTarget);
          queue.push({ path: rel.resolvedTarget, depth: current.depth + 1 });
        }
      }

      // Incoming importers (dependents)
      for (const rel of this.getRelationshipsToFile(current.path)) {
        const importerId = ensureFileNode(rel.sourceFile);
        if (!importerId) break;
        const isTestEdge = this.fileByPath.get(rel.sourceFile)?.isTest;
        addEdge(
          importerId,
          sourceNodeId,
          isTestEdge ? "test_covers_file" : "file_imports_file",
          rel.importType === "es-dynamic" ? "inferred" : "confirmed",
          {
            filePath: rel.sourceFile,
            startLine: null,
            endLine: null,
            lineEvidenceAvailable: false,
            symbol: rel.specifiers?.join(", "),
            relationship: isTestEdge ? "test_covers_file" : "file_imports_file",
            explanation: `${rel.sourceFile} imports ${current.path}${rel.specifiers?.length ? ` (${rel.specifiers.slice(0, 5).join(", ")})` : ""}.`,
            confidence: rel.importType === "es-dynamic" ? "inferred" : "confirmed",
          }
        );

        if (!visitedFiles.has(rel.sourceFile)) {
          visitedFiles.add(rel.sourceFile);
          queue.push({ path: rel.sourceFile, depth: current.depth + 1 });
        }
      }
    }

    return {
      nodes: Array.from(nodes.values()),
      edges: Array.from(edges.values()),
      traversalDepth: maxDepth,
      maxNodes,
      maxEdges,
      truncated,
      truncationReason,
      cycleCount,
    };
  }
}

export function createRelationshipGraph(
  intelligence: ProjectIntelligence
): ProjectRelationshipGraph {
  return new ProjectRelationshipGraph(intelligence);
}
