import type { ProjectSource } from "@/lib/projects/types";

export const SCANNER_VERSION = "3.0.0";

export type ScanStatus =
  | "not_scanned"
  | "queued"
  | "scanning"
  | "completed"
  | "partial"
  | "failed"
  | "cancelled";

export type ScanCompleteness = "complete" | "partial" | "metadata-only";

export type FileCategory =
  | "source"
  | "config"
  | "test"
  | "documentation"
  | "asset"
  | "schema"
  | "manifest"
  | "other";

export type ImportType =
  | "es-named"
  | "es-default"
  | "es-namespace"
  | "es-side-effect"
  | "es-dynamic"
  | "re-export"
  | "commonjs-require"
  | "python-import"
  | "python-from"
  | "python-relative"
  | "go-import"
  | "rust-use"
  | "java-import"
  | "unknown";

export type ImportResolutionStatus =
  | "resolved-local"
  | "external-package"
  | "unresolved-local"
  | "alias-unresolved"
  | "unsupported";

export type EntryPointKind =
  | "frontend-entry"
  | "backend-entry"
  | "app-layout"
  | "page-route"
  | "api-route"
  | "route-definition"
  | "database-schema"
  | "database-migration"
  | "config-entry"
  | "build-entry"
  | "test-entry"
  | "cli-entry"
  | "main-class";

export type EntryPointClassification =
  | "application"
  | "configuration"
  | "test"
  | "build"
  | "schema";

export type PackageManagerConfidence = "high" | "medium" | "low" | "none";

export type PackageManagerSource =
  | "lockfile"
  | "manifest-field"
  | "manifest-inferred"
  | "none";

export type TechnologyCategory =
  | "framework"
  | "library"
  | "runtime"
  | "database"
  | "orm"
  | "auth"
  | "styling"
  | "testing"
  | "build-tool"
  | "meta-framework";

export type TechnologyEvidenceKind =
  | "manifest-dependency"
  | "config-file"
  | "source-indicator";

export type ArchitectureLayerId =
  | "frontend"
  | "backend"
  | "api"
  | "database"
  | "auth"
  | "shared"
  | "components"
  | "hooks"
  | "services"
  | "middleware"
  | "config"
  | "tests"
  | "documentation";

export interface ScanLimits {
  maxFiles: number;
  maxFileSizeBytes: number;
  maxContentFiles: number;
  maxTotalContentBytes: number;
  batchSize: number;
}

export const DEFAULT_SCAN_LIMITS: ScanLimits = {
  maxFiles: 1500,
  maxFileSizeBytes: 256 * 1024, // 256 KB per file for static analysis
  maxContentFiles: 250,
  maxTotalContentBytes: 5 * 1024 * 1024, // 5 MB total text read budget
  batchSize: 20,
};

export interface ScannableFileEntry {
  path: string;
  size?: number;
  type: "file" | "dir";
  sha?: string;
}

export interface FileReadOutcome {
  path: string;
  content?: string;
  size?: number;
  isBinary?: boolean;
  truncated?: boolean;
  error?: string;
  sha?: string;
}

export interface FileInventoryEntry {
  path: string;
  name: string;
  extension: string | null;
  category: FileCategory;
  size: number | null;
  language: string | null;
  isConfig: boolean;
  isSource: boolean;
  isTest: boolean;
  isDocumentation: boolean;
  isAsset: boolean;
  excluded: boolean;
  exclusionReason?: string;
  contentAvailable: boolean;
  contentAnalyzed: boolean;
  lineCount: number | null;
  sha?: string;
}

export interface DirectoryTreeNode {
  name: string;
  path: string;
  type: "dir" | "file";
  category?: FileCategory;
  language?: string | null;
  children?: DirectoryTreeNode[];
}

export interface LanguageSummary {
  language: string;
  fileCount: number;
  lineCount: number | null;
  percentageByFiles: number;
  isPrimary: boolean;
  isSecondary: boolean;
  extensions: string[];
}

export interface TechnologySummary {
  name: string;
  category: TechnologyCategory;
  ecosystem: string;
  evidenceKind: TechnologyEvidenceKind[];
  evidence: string[];
  configured: boolean;
  installedOnly: boolean;
  version?: string;
}

export interface DependencyRecord {
  name: string;
  version: string;
  scope: "production" | "development" | "peer" | "optional";
  ecosystem: string;
  manifestPath: string;
}

export interface DependencyManifestInfo {
  manifestPath: string;
  ecosystem: string;
  packageManager: string | null;
  packageManagerConfidence?: PackageManagerConfidence;
  packageManagerSource?: PackageManagerSource;
  dependencies: DependencyRecord[];
  scripts: Record<string, string>;
  parseWarnings: string[];
}

export interface DependencyInfo {
  packageManager: string | null;
  packageManagerConfidence?: PackageManagerConfidence;
  packageManagerSource?: PackageManagerSource;
  manifests: DependencyManifestInfo[];
  totalProduction: number;
  totalDevelopment: number;
  availableScripts: Record<string, { command: string; manifestPath: string }>;
}

export interface FileRelationship {
  sourceFile: string;
  importedModule: string;
  resolvedTarget: string | null;
  importType: ImportType;
  status: ImportResolutionStatus;
  specifiers?: string[];
  isTypeOnly?: boolean;
}

export interface ImportGraphSummary {
  totalRelationships: number;
  resolvedLocalCount: number;
  externalPackageCount: number;
  unresolvedLocalCount: number;
  aliasUnresolvedCount: number;
  resolutionComplete: boolean;
  highlyImportedFiles: { path: string; importedByCount: number }[];
  highDependencyFiles: { path: string; dependencyCount: number }[];
  unresolvedLocalImports: {
    sourceFile: string;
    importedModule: string;
    status: ImportResolutionStatus;
  }[];
  circularDependencies: string[][];
}

export interface EntryPoint {
  path: string;
  kind: EntryPointKind;
  classification?: EntryPointClassification;
  framework: string | null;
  description: string;
  routePath?: string;
  httpMethods?: string[];
  line?: number;
}

export interface ApiRouteInfo {
  path: string;
  routePath: string;
  framework: string;
  methods: string[];
  line?: number;
  handlerName?: string;
  handlerType?: "inline" | "named" | "router";
  middleware?: string[];
  confidence?: "ast" | "heuristic";
  mountPath?: string;
  note?: string;
}

export interface DatabaseSchemaInfo {
  path: string;
  kind: "prisma" | "sql" | "migration" | "orm-model" | "drizzle" | "sequelize";
  models: string[];
}

export interface ComponentOrHookInfo {
  name: string;
  path: string;
  kind: "component" | "hook";
  exported: boolean;
}

export type CodeSymbolKind =
  | "function"
  | "class"
  | "interface"
  | "type"
  | "enum"
  | "component"
  | "hook"
  | "constant"
  | "variable"
  | "import"
  | "export"
  | "middleware"
  | "api-handler"
  | "express-app"
  | "express-router"
  | "server-startup"
  | "db-operation";

export interface CodeSymbolInfo {
  name: string;
  path: string;
  line: number;
  startLine?: number;
  endLine?: number;
  sourceLocation?: {
    file: string;
    startLine: number;
    endLine: number;
  };
  kind: CodeSymbolKind;
  exported: boolean;
  confidence: "ast" | "heuristic";
  signature?: string;
}

export interface EnvVariableReference {
  name: string;
  files: string[];
  count: number;
}

export interface TestingInfrastructureInfo {
  frameworks: string[];
  testFiles: string[];
  testScripts: Record<string, string>;
  configFiles: string[];
  hasUnitTests: boolean;
  hasIntegrationTests: boolean;
  hasE2ETests: boolean;
}

export interface SymbolIndexSummary {
  totalSymbols: number;
  astParsedFiles: number;
  heuristicParsedFiles: number;
  byKind: Partial<Record<CodeSymbolKind, number>>;
  symbols: CodeSymbolInfo[];
}

export interface ImpactAnalysisReport {
  targetFiles: string[];
  directImporters: string[];
  transitiveDependents: Array<{ path: string; depth: number; via: string }>;
  directDependencies: string[];
  affectedApiRoutes: ApiRouteInfo[];
  affectedDatabaseSchemas: DatabaseSchemaInfo[];
  affectedTests: string[];
  affectedLayers: ArchitectureLayerId[];
  affectedSymbols?: CodeSymbolInfo[];
  entryPoints?: EntryPoint[];
  isEntryPoint?: boolean;
  apiHandlerRelationships?: Array<{
    routePath: string;
    methods: string[];
    filePath: string;
    line?: number;
    handlerName?: string;
    handlerType?: "inline" | "named" | "router";
  }>;
  riskReasons?: string[];
  riskExplanation?: string;
  potentialBreakingChanges: string[];
  riskLevel: "low" | "medium" | "high";
  verificationStrategy: string[];
}

export interface ArchitectureLayer {
  id: ArchitectureLayerId;
  label: string;
  files: string[];
  directories: string[];
  fileCount: number;
  description: string;
}

export interface ArchitectureLayerRelationship {
  from: ArchitectureLayerId;
  to: ArchitectureLayerId;
  importCount: number;
}

export interface ArchitectureOverview {
  layers: ArchitectureLayer[];
  layerRelationships: ArchitectureLayerRelationship[];
  detectedFacts: string[];
  inferredPatterns: string[];
  unknowns: string[];
  summary: string;
}

export interface ScannerProjectMetadata {
  projectId: string;
  name: string;
  description: string | null;
  source: ProjectSource;
  storageEnvironment: string;
  branch?: string | null;
  sourceRevision?: string | null;
  localFolderName?: string | null;
  template?: string | null;
}

export interface ScanStatistics {
  totalEntriesSeen: number;
  totalFilesIndexed: number;
  totalDirsIndexed: number;
  excludedFilesCount: number;
  excludedDirsCount: number;
  binaryFilesSkipped: number;
  oversizedFilesSkipped: number;
  filesWithContentAvailable: number;
  filesAnalyzedForContent: number;
  totalLinesAnalyzed: number | null;
  languagesDetectedCount: number;
  technologiesDetectedCount: number;
  dependenciesCount: number;
  importsCount: number;
  entryPointsCount: number;
  apiRoutesCount: number;
  durationMs: number;
  truncated: boolean;
}

export interface ProjectIntelligence {
  projectId: string;
  scanId: string;
  scannerVersion: string;
  scannedAt: string;
  source: ProjectSource;
  metadata: ScannerProjectMetadata;
  languages: LanguageSummary[];
  primaryLanguage: string | null;
  secondaryLanguages: string[];
  technologies: TechnologySummary[];
  packageManager: string | null;
  packageManagerConfidence?: PackageManagerConfidence;
  packageManagerSource?: PackageManagerSource;
  dependencies: DependencyInfo;
  availableScripts: Record<string, { command: string; manifestPath: string }>;
  files: FileInventoryEntry[];
  directoryTree: DirectoryTreeNode[];
  entryPoints: EntryPoint[];
  apiRoutes: ApiRouteInfo[];
  databaseSchemas: DatabaseSchemaInfo[];
  componentsAndHooks: ComponentOrHookInfo[];
  relationships: FileRelationship[];
  importGraph: ImportGraphSummary;
  architecture: ArchitectureOverview;
  summary: string;
  statistics: ScanStatistics;
  warnings: string[];
  unsupportedFileTypes: string[];
  limitations: string[];
  completeness: ScanCompleteness;
  contentHash?: string;
  /** Stage 9.1 enriched intelligence (optional for backward compatibility) */
  symbolIndex?: SymbolIndexSummary;
  envVariableNames?: EnvVariableReference[];
  testingInfrastructure?: TestingInfrastructureInfo;
}

export interface ScanRecordSummary {
  id: string;
  projectId: string;
  status: ScanStatus;
  completeness: ScanCompleteness;
  scannerVersion: string;
  source: ProjectSource;
  stage: string | null;
  sourceRevision: string | null;
  contentHash: string | null;
  fileCount: number;
  analyzedFileCount: number;
  warningCount: number;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ScanRecordDetail extends ScanRecordSummary {
  intelligence: ProjectIntelligence | null;
}

export interface CodebaseScanInput {
  projectId: string;
  scanId: string;
  source: ProjectSource;
  metadata: ScannerProjectMetadata;
  entries: ScannableFileEntry[];
  readFileContent?: (path: string) => Promise<FileReadOutcome>;
  limits?: Partial<ScanLimits>;
  initialWarnings?: string[];
  initialLimitations?: string[];
  sourceRevision?: string | null;
  signal?: AbortSignal;
  onStage?: (stage: string) => void | Promise<void>;
}
