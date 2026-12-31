import type { ProjectSource } from "@/lib/projects/types";
import type {
  ChangeRiskLevel,
  ScanFreshnessStatus,
  SourceEvidence,
} from "@/lib/codebase/change-understanding-types";
import type {
  TaskCategory,
  TaskComplexity,
  TaskDependencyGraphResult,
  TaskFileReference,
  TaskPriority,
} from "@/lib/agent/planning/task-types";

export type RequirementCategory =
  | "feature"
  | "bug_fix"
  | "refactor"
  | "security"
  | "performance"
  | "testing"
  | "configuration"
  | "documentation"
  | "infrastructure";

export type EngineeringRiskLevel = ChangeRiskLevel; // "low" | "medium" | "high" | "critical"

export type EngineeringComplexityLevel =
  | "small"
  | "medium"
  | "large"
  | "extra_large";

export interface StructuredRequirement {
  id: string;
  originalIntent: string;
  normalizedDescription: string;
  category: RequirementCategory;
  priority: TaskPriority;
  acceptanceCriteria: string[];
  affectedFiles: string[];
  relatedSymbols: string[];
  relatedRoutes: string[];
  relatedServices: string[];
  dependencies: string[];
  assumptions: string[];
  uncertainties: string[];
  riskLevel: EngineeringRiskLevel;
  sourceEvidence: SourceEvidence[];
}

export interface EngineeringTask {
  taskId: string;
  title: string;
  description: string;
  objective: string;
  taskType: TaskCategory;
  priority: TaskPriority;
  affectedFiles: TaskFileReference[];
  relevantSourceEvidence: SourceEvidence[];
  requiredDependencies: string[];
  expectedOutputs: string[];
  acceptanceCriteria: string[];
  verificationCommands: string[];
  verification: string;
  riskClassification: EngineeringRiskLevel;
  riskReason: string;
  estimatedComplexity: EngineeringComplexityLevel;
  complexity: TaskComplexity;
  requiresApproval: boolean;
  approvalReason: string | null;
  requirementIds: string[];
  blockedByDecisionIds: string[];
  executionOrder: number;
  status: "ready" | "blocked" | "pending";
}

export interface ArchitecturalDecisionAlternative {
  option: string;
  pros: string[];
  cons: string[];
}

export interface ArchitecturalDecisionRecord {
  id: string;
  title: string;
  status: "confirmed" | "proposed";
  decision: string;
  rationale: string;
  alternatives: ArchitecturalDecisionAlternative[];
  affectedFiles: string[];
  alignedWithArchitecture: boolean;
  evidence: string[];
}

export interface EngineeringUserDecisionOption {
  id: string;
  label: string;
  description: string;
  pros: string[];
  cons: string[];
  consequences: string;
  recommended?: boolean;
}

export interface EngineeringUserDecision {
  id: string;
  /** Authoritative database UUID in AgentDecision when persisted. */
  agentDecisionId?: string | null;
  question: string;
  whyItMatters: string;
  essential: boolean;
  /** Maximum 4 options per decision. */
  options: EngineeringUserDecisionOption[];
  recommendedOptionId: string | null;
  affectedRequirementIds: string[];
  affectedTaskIds: string[];
  status: "pending" | "submitted" | "accepted" | "rejected" | "skipped" | "expired";
  selectedOptionId: string | null;
  userResponse?: string | null;
  submittedAt?: string | null;
}

export interface EngineeringImplementationStrategy {
  proposedSequence: string[];
  filesToChange: string[];
  filesToCreate: string[];
  filesToDeleteOrRename: string[];
  requiredDependencies: string[];
  breakingChanges: string[];
  databaseMigrationImplications: string[];
  securityConsiderations: string[];
  testingStrategy: string[];
  rollbackConsiderations: string[];
  knownLimitations: string[];
}

export interface EngineeringRiskSummary {
  overallRisk: EngineeringRiskLevel;
  counts: Record<EngineeringRiskLevel, number>;
  factors: string[];
  explanation: string;
}

export interface EngineeringComplexitySummary {
  overallComplexity: EngineeringComplexityLevel;
  totalTasks: number;
  parallelizableGroupsCount: number;
  criticalPathLength: number;
  estimatedWeight: number;
  explanation: string;
}

export interface EngineeringPlanValidationChecks {
  requirementsHaveTasks: boolean;
  tasksHaveAcceptanceCriteria: boolean;
  tasksHaveVerification: boolean;
  affectedFilesSupported: boolean;
  dependenciesValid: boolean;
  graphAcyclic: boolean;
  noUnexplainedOrphans: boolean;
  noSilentDecisionAssumptions: boolean;
  withinRequestScope: boolean;
}

export interface EngineeringPlanValidationReport {
  valid: boolean;
  status: "valid" | "valid_with_warnings" | "invalid";
  errors: string[];
  warnings: string[];
  checks: EngineeringPlanValidationChecks;
}

export interface EngineeringArchitecturalContext {
  projectSource: ProjectSource;
  framework: string | null;
  primaryLanguage: string | null;
  testingFrameworks: string[];
  testScripts: Record<string, string>;
  layersInvolved: string[];
  entryPoints: string[];
  scanFreshness: ScanFreshnessStatus;
  scanId: string | null;
  scannedAt: string | null;
  completeness: string;
  contextHighlights: string[];
}

export interface ImpactAnalysisReference {
  analysisId: string;
  generatedAt: string;
  overallRisk: EngineeringRiskLevel;
  directFileCount: number;
  indirectFileCount: number;
  relatedTestCount: number;
  relatedRouteCount: number;
  unresolvedRelationshipCount: number;
  freshnessStatus: ScanFreshnessStatus;
  isAmbiguous: boolean;
}

export interface AdvancedEngineeringPlan {
  planId: string;
  projectId: string;
  originalRequest: string;
  normalizedRequest: string;
  title: string;
  objective: string;
  expectedOutcome: string;
  requirements: StructuredRequirement[];
  architecturalContext: EngineeringArchitecturalContext;
  impactAnalysisReference: ImpactAnalysisReference;
  tasks: EngineeringTask[];
  dependencyGraph: TaskDependencyGraphResult;
  executionOrder: string[];
  parallelGroups: string[][];
  criticalPath: string[];
  implementationStrategy: EngineeringImplementationStrategy;
  architecturalDecisions: ArchitecturalDecisionRecord[];
  userDecisions: EngineeringUserDecision[];
  riskSummary: EngineeringRiskSummary;
  complexitySummary: EngineeringComplexitySummary;
  verificationStrategy: string[];
  rollbackStrategy: string[];
  unresolvedQuestions: string[];
  assumptions: string[];
  limitations: string[];
  validationStatus: "valid" | "valid_with_warnings" | "invalid";
  validation: EngineeringPlanValidationReport;
  readOnlyNotice: string;
  createdAt: string;
}

export const STAGE10_2_READ_ONLY_NOTICE =
  "Stage 10.2 planning only — no project source files were modified, no commands were executed, no packages were installed, and no migrations were applied.";
