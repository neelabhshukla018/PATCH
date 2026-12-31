import {
  buildFileInventory,
  collectUnsupportedFileTypes,
} from "@/lib/codebase/file-inventory";
import { analyzeLanguages } from "@/lib/codebase/language-analyzer";
import {
  analyzeDependencies,
  isDependencyManifestPath,
} from "@/lib/codebase/dependency-analyzer";
import { analyzeFrameworksAndTechnologies } from "@/lib/codebase/framework-analyzer";
import { analyzeImports } from "@/lib/codebase/import-analyzer";
import { analyzeEntryPoints } from "@/lib/codebase/entry-point-analyzer";
import { analyzeArchitecture } from "@/lib/codebase/architecture-analyzer";
import {
  analyzeSymbolsAndEnv,
  analyzeTestingInfrastructure,
} from "@/lib/codebase/symbol-analyzer";
import { buildProjectSummary } from "@/lib/codebase/project-summarizer";
import { computeSnapshotHash } from "@/lib/codebase/scanner-cache";
import {
  countLinesSafe,
  isBinaryContent,
  isBinaryExtension,
  isWithinSizeLimit,
} from "@/lib/codebase/scanner-security";
import {
  DEFAULT_SCAN_LIMITS,
  SCANNER_VERSION,
  type CodebaseScanInput,
  type FileInventoryEntry,
  type ProjectIntelligence,
  type ScanCompleteness,
  type ScanLimits,
} from "@/lib/codebase/types";

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Scan cancelled.");
    err.name = "AbortError";
    throw err;
  }
}

function getFileReadPriority(file: FileInventoryEntry): number {
  const lower = file.name.toLowerCase();
  if (lower === "package.json" || lower === "tsconfig.json" || lower === "jsconfig.json") {
    return 0;
  }
  if (isDependencyManifestPath(file.path) || lower === "schema.prisma") {
    return 1;
  }
  if (file.isConfig || file.category === "schema") return 2;
  if (
    /^(src\/)?(app|pages)\//.test(file.path) ||
    /^(src\/)?(index|main|server|app)\.[a-z0-9]+$/i.test(file.path)
  ) {
    return 3;
  }
  if (file.isSource) return 4;
  if (file.isTest) return 5;
  return 6;
}

/**
 * Unified, runtime-agnostic codebase scanner core.
 * Used identically for Local (browser), Created (DB virtual), and GitHub (API)
 * projects. Never modifies files, never executes scripts, never invents data.
 */
export async function runCodebaseScan(
  input: CodebaseScanInput
): Promise<ProjectIntelligence> {
  const startTime = Date.now();
  const limits: ScanLimits = {
    ...DEFAULT_SCAN_LIMITS,
    ...(input.limits ?? {}),
  };
  const warnings: string[] = [...(input.initialWarnings ?? [])];
  const limitations: string[] = [...(input.initialLimitations ?? [])];

  throwIfAborted(input.signal);
  await input.onStage?.("Building file inventory");

  const inventory = buildFileInventory(input.entries, {
    maxFiles: limits.maxFiles,
  });
  warnings.push(...inventory.warnings);

  const files = inventory.files;
  const contentHash = computeSnapshotHash(files, input.sourceRevision);

  // Batch-read contents when a content reader is provided
  const contents = new Map<string, string>();
  let binaryFilesSkipped = 0;
  let oversizedFilesSkipped = 0;
  let totalBytesRead = 0;
  let readFailures = 0;
  let contentBudgetReached = false;

  if (input.readFileContent) {
    await input.onStage?.("Reading accessible source and manifest files");

    const candidates = files
      .filter((file) => {
        if (file.excluded) return false;
        if (file.isAsset || isBinaryExtension(file.path)) {
          binaryFilesSkipped += 1;
          return false;
        }
        if (!isWithinSizeLimit(file.size ?? undefined, limits.maxFileSizeBytes)) {
          oversizedFilesSkipped += 1;
          return false;
        }
        return (
          file.isSource ||
          file.isConfig ||
          file.category === "manifest" ||
          file.category === "schema" ||
          file.isTest
        );
      })
      .sort((a, b) => {
        const prioDiff = getFileReadPriority(a) - getFileReadPriority(b);
        if (prioDiff !== 0) return prioDiff;
        return a.path.localeCompare(b.path);
      });

    const selected = candidates.slice(0, limits.maxContentFiles);
    if (candidates.length > limits.maxContentFiles) {
      contentBudgetReached = true;
      limitations.push(
        `Analyzed content of up to ${limits.maxContentFiles} prioritized file(s) out of ${candidates.length} eligible text files.`
      );
    }

    for (let i = 0; i < selected.length; i += limits.batchSize) {
      throwIfAborted(input.signal);
      if (totalBytesRead >= limits.maxTotalContentBytes) {
        contentBudgetReached = true;
        limitations.push(
          `Reached total content read budget (${Math.round(limits.maxTotalContentBytes / (1024 * 1024))} MB); remaining files indexed by metadata only.`
        );
        break;
      }

      const batch = selected.slice(i, i + limits.batchSize);
      const results = await Promise.all(
        batch.map(async (file) => {
          try {
            const outcome = await input.readFileContent!(file.path);
            return { file, outcome };
          } catch (err) {
            return {
              file,
              outcome: {
                path: file.path,
                error:
                  err instanceof Error ? err.message : "Failed to read file.",
              },
            };
          }
        })
      );

      for (const { file, outcome } of results) {
        if (outcome.error) {
          readFailures += 1;
          continue;
        }
        if (outcome.isBinary) {
          binaryFilesSkipped += 1;
          continue;
        }
        if (outcome.truncated) {
          oversizedFilesSkipped += 1;
          continue;
        }
        if (typeof outcome.content !== "string") continue;

        const byteLen =
          outcome.size !== undefined ? outcome.size : outcome.content.length;
        if (byteLen > limits.maxFileSizeBytes) {
          oversizedFilesSkipped += 1;
          continue;
        }
        if (isBinaryContent(outcome.content)) {
          binaryFilesSkipped += 1;
          continue;
        }
        if (totalBytesRead + byteLen > limits.maxTotalContentBytes) {
          contentBudgetReached = true;
          continue;
        }

        totalBytesRead += byteLen;
        contents.set(file.path, outcome.content);
        file.contentAvailable = true;
        file.contentAnalyzed = true;
        file.lineCount = countLinesSafe(outcome.content);
        if (file.size === null) file.size = byteLen;
        if (outcome.sha) file.sha = outcome.sha;
      }
    }

    if (readFailures > 0) {
      warnings.push(
        `Could not read content for ${readFailures} file(s); they remain indexed by metadata.`
      );
    }
    if (oversizedFilesSkipped > 0) {
      warnings.push(
        `Skipped content analysis for ${oversizedFilesSkipped} oversized file(s) (> ${Math.round(limits.maxFileSizeBytes / 1024)} KB).`
      );
    }
  } else {
    limitations.push(
      "File content reader was not available for this scan; results are based on file metadata and directory structure only."
    );
  }

  throwIfAborted(input.signal);
  await input.onStage?.("Analyzing languages and dependencies");

  const languageAnalysis = analyzeLanguages(files);
  const dependencies = analyzeDependencies(files, contents);
  const technologies = analyzeFrameworksAndTechnologies(
    files,
    dependencies,
    contents
  );

  throwIfAborted(input.signal);
  await input.onStage?.("Mapping imports and relationships");

  const importAnalysis = analyzeImports(files, contents);

  throwIfAborted(input.signal);
  await input.onStage?.("Detecting entry points and architecture");

  const entryPointAnalysis = analyzeEntryPoints(
    files,
    contents,
    importAnalysis.relationships
  );
  const { symbolIndex, envVariableNames } = analyzeSymbolsAndEnv(
    files,
    contents
  );
  const testingInfrastructure = analyzeTestingInfrastructure(
    files,
    dependencies
  );
  const architecture = analyzeArchitecture({
    files,
    technologies,
    relationships: importAnalysis.relationships,
    apiRoutes: entryPointAnalysis.apiRoutes,
    databaseSchemas: entryPointAnalysis.databaseSchemas,
    contentAnalyzedCount: contents.size,
    source: input.source,
  });

  const unsupportedFileTypes = collectUnsupportedFileTypes(files);
  const durationMs = Math.max(0, Date.now() - startTime);

  const hasContentReader = Boolean(input.readFileContent);
  let completeness: ScanCompleteness = "complete";
  if (!hasContentReader || (files.length > 0 && contents.size === 0)) {
    completeness = "metadata-only";
  } else if (
    inventory.truncated ||
    contentBudgetReached ||
    readFailures > 0 ||
    oversizedFilesSkipped > 0
  ) {
    completeness = "partial";
  }

  const statistics = {
    totalEntriesSeen: inventory.totalEntriesSeen,
    totalFilesIndexed: files.length,
    totalDirsIndexed: inventory.directoryPaths.length,
    excludedFilesCount: inventory.excludedFilesCount,
    excludedDirsCount: inventory.excludedDirsCount,
    binaryFilesSkipped,
    oversizedFilesSkipped,
    filesWithContentAvailable: contents.size,
    filesAnalyzedForContent: contents.size,
    totalLinesAnalyzed: languageAnalysis.totalLinesAnalyzed,
    languagesDetectedCount: languageAnalysis.languages.length,
    technologiesDetectedCount: technologies.length,
    dependenciesCount:
      dependencies.totalProduction + dependencies.totalDevelopment,
    importsCount: importAnalysis.relationships.length,
    entryPointsCount: entryPointAnalysis.entryPoints.length,
    apiRoutesCount: entryPointAnalysis.apiRoutes.length,
    durationMs,
    truncated: inventory.truncated,
  };

  const summary = buildProjectSummary({
    metadata: input.metadata,
    primaryLanguage: languageAnalysis.primaryLanguage,
    secondaryLanguages: languageAnalysis.secondaryLanguages,
    languages: languageAnalysis.languages,
    technologies,
    dependencies,
    entryPoints: entryPointAnalysis.entryPoints,
    apiRoutes: entryPointAnalysis.apiRoutes,
    databaseSchemas: entryPointAnalysis.databaseSchemas,
    importGraph: importAnalysis.importGraph,
    architecture,
    statistics,
    completeness,
  });

  return {
    projectId: input.projectId,
    scanId: input.scanId,
    scannerVersion: SCANNER_VERSION,
    scannedAt: new Date().toISOString(),
    source: input.source,
    metadata: input.metadata,
    languages: languageAnalysis.languages,
    primaryLanguage: languageAnalysis.primaryLanguage,
    secondaryLanguages: languageAnalysis.secondaryLanguages,
    technologies,
    packageManager: dependencies.packageManager,
    packageManagerConfidence: dependencies.packageManagerConfidence,
    packageManagerSource: dependencies.packageManagerSource,
    dependencies,
    availableScripts: dependencies.availableScripts,
    files,
    directoryTree: inventory.directoryTree,
    entryPoints: entryPointAnalysis.entryPoints,
    apiRoutes: entryPointAnalysis.apiRoutes,
    databaseSchemas: entryPointAnalysis.databaseSchemas,
    componentsAndHooks: entryPointAnalysis.componentsAndHooks,
    relationships: importAnalysis.relationships,
    importGraph: importAnalysis.importGraph,
    architecture,
    summary,
    statistics,
    warnings,
    unsupportedFileTypes,
    limitations,
    completeness,
    contentHash,
    symbolIndex,
    envVariableNames,
    testingInfrastructure,
  };
}
