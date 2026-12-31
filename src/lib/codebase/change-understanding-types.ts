import type { ProjectSource } from "@/lib/projects/types";
import type {
  ApiRouteInfo,
  ArchitectureLayerId,
  CodeSymbolInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  EnvVariableReference,
  ScanCompleteness,
  ScanStatus,
} from "@/lib/codebase/types";

export type ImpactCategory =
  | "direct"
  | "indirect"
  | "test"
  | "configuration"
  | "dependency"
  | "documentation"
  | "unknown";

export type ChangeRiskLevel = "low" | "medium" | "high" | "critical";

export type ScanFreshnessStatus =
  | "current"
  | "stale"
  | "incomplete"
  | "missing";

export type RelationshipConfidence = "confirmed" | "inferred" | "heuristic";

export type ImpactGraphNodeType =
  | "file"
  | "symbol"
  | "route"
  | "middleware"
  | "package"
  | "test"
  | "config"
  | "schema"
  | "env";

export type ImpactGraphEdgeType =
  | "file_imports_file"
  | "file_exports_symbol"
  | "file_declares_symbol"
  | "symbol_consumes_symbol"
  | "route_uses_middleware"
  | "route_calls_service"
  | "component_consumes_api"
  | "test_covers_file"
  | "module_depends_on_package"
  | "file_references_env"
  | "file_defines_schema";

export interface SourceEvidence {
  filePath: string;
  startLine: number | null;
  endLine: number | null;
  lineEvidenceAvailable: boolean;
  symbol?: string;
  relationship?: string;
  explanation: string;
  confidence: RelationshipConfidence;
}

export interface ImpactGraphNode {
  id: string;
  type: ImpactGraphNodeType;
  label: string;
  filePath?: string;
  layer?: ArchitectureLayerId;
  category?: ImpactCategory;
  riskLevel?: ChangeRiskLevel;
  metadata?: Record<string, string | number | boolean>;
}

export interface ImpactGraphEdge {
  id: string;
  source: string;
  target: string;
  type: ImpactGraphEdgeType;
  confidence: RelationshipConfidence;
  evidence?: SourceEvidence;
}

export interface ImpactGraphSnapshot {
  nodes: ImpactGraphNode[];
  edges: ImpactGraphEdge[];
  traversalDepth: number;
  maxNodes: number;
  maxEdges: number;
  truncated: boolean;
  truncationReason: string | null;
  cycleCount: number;
}

export interface AffectedFileAssessment {
  filePath: string;
  relationship: string;
  category: ImpactCategory;
  impactKind: "direct" | "indirect";
  depth: number;
  via: string | null;
  riskLevel: ChangeRiskLevel;
  riskReasons: string[];
  explanation: string;
  symbols: string[];
  routes: string[];
  dependencies: string[];
  relatedTests: string[];
  layers: ArchitectureLayerId[];
  evidence: SourceEvidence[];
}

export interface UnresolvedRelationshipItem {
  kind:
    | "unresolved-import"
    | "alias-unresolved"
    | "dynamic-import"
    | "external-service"
    | "missing-type-info"
    | "incomplete-scan"
    | "ambiguous-relationship";
  sourceFile: string | null;
  target: string;
  explanation: string;
  confidence: RelationshipConfidence;
}

export interface RequestAmbiguityInfo {
  isAmbiguous: boolean;
  reasons: string[];
  clarifyingQuestions: string[];
}

export interface RequestUnderstandingSummary {
  rawRequest: string;
  normalizedIntent: string;
  actionType:
    | "add"
    | "modify"
    | "remove"
    | "refactor"
    | "secure"
    | "fix"
    | "configure"
    | "test"
    | "analyze"
    | "unknown";
  extractedTerms: string[];
  mentionedPaths: string[];
  mentionedRoutes: string[];
  mentionedMethods: string[];
  matchedDomains: string[];
}

export interface ChangeRiskSummary {
  overallRisk: ChangeRiskLevel;
  counts: Record<ChangeRiskLevel, number>;
  factors: string[];
  explanation: string;
}

export interface RelatedDependencyItem {
  name: string;
  version?: string;
  scope?: string;
  usedByFiles: string[];
  manifestPath?: string;
  isExternal: boolean;
}

export interface FreshnessDetails {
  status: ScanFreshnessStatus;
  scanId: string | null;
  scannedAt: string | null;
  staleReason: string | null;
  filesModifiedSinceScan: string[];
  needsRefresh: boolean;
}

export interface ProjectWideImpactAnalysis {
  analysisId: string;
  projectId: string;
  projectSource: ProjectSource;
  generatedAt: string;
  readOnly: true;
  requestSummary: RequestUnderstandingSummary;
  scanStatus: ScanStatus;
  scanTimestamp: string | null;
  freshness: FreshnessDetails;
  completeness: ScanCompleteness | "missing";
  directlyAffectedFiles: AffectedFileAssessment[];
  indirectlyAffectedFiles: AffectedFileAssessment[];
  relatedTests: AffectedFileAssessment[];
  relatedConfigurationFiles: AffectedFileAssessment[];
  relatedDependencyFiles: AffectedFileAssessment[];
  relatedDocumentationFiles: AffectedFileAssessment[];
  relatedRoutes: ApiRouteInfo[];
  relatedSymbols: CodeSymbolInfo[];
  relatedDependencies: RelatedDependencyItem[];
  relatedEnvVariables: EnvVariableReference[];
  entryPoints: EntryPoint[];
  databaseSchemas: DatabaseSchemaInfo[];
  impactGraph: ImpactGraphSnapshot;
  riskSummary: ChangeRiskSummary;
  unresolvedRelationships: UnresolvedRelationshipItem[];
  ambiguity: RequestAmbiguityInfo;
  assumptions: string[];
  limitations: string[];
  evidence: SourceEvidence[];
  recommendedNextSteps: string[];
}

export interface ChangeAnalysisLimits {
  maxDepth: number;
  maxNodes: number;
  maxEdges: number;
  maxSeedFiles: number;
  maxIndirectFiles: number;
  maxEvidenceItems: number;
}

export const DEFAULT_CHANGE_ANALYSIS_LIMITS: ChangeAnalysisLimits = {
  maxDepth: 4,
  maxNodes: 150,
  maxEdges: 300,
  maxSeedFiles: 15,
  maxIndirectFiles: 50,
  maxEvidenceItems: 120,
};
