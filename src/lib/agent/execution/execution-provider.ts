import "server-only";
import type { ProjectSource } from "@/lib/projects/types";
import type {
  ExecutionCapabilities,
  ExecutionEnvironmentInfo,
  ExecutionProviderId,
  PreparedWorkspace,
} from "@/lib/agent/execution/execution-types";

export interface ExecutionProjectContext {
  id: string;
  userId: string;
  source: ProjectSource;
  name: string;
  packageManager: string | null;
  framework: string | null;
  primaryLanguage: string | null;
  selectedBranch: string | null;
  defaultBranch: string | null;
  treeFileCount?: number;
  loadMaterializableFiles?: () => Promise<Array<{ path: string; content: string; size?: number }>>;
}

/**
 * Common provider contract for command execution across project sources.
 * Each provider must honestly report whether execution is supported and why.
 */
export interface ExecutionProvider {
  readonly id: ExecutionProviderId;
  readonly source: ProjectSource;
  getCapabilities(project: ExecutionProjectContext): Promise<ExecutionCapabilities>;
  detectEnvironment(project: ExecutionProjectContext): Promise<ExecutionEnvironmentInfo>;
  prepareWorkspace(
    project: ExecutionProjectContext,
    options?: { pythonVersion?: string | null; linkCachedDependencies?: boolean }
  ): Promise<PreparedWorkspace>;
}
