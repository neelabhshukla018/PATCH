"use client";

import { readLocalProjectFile } from "@/lib/local-file-store";
import { runCodebaseScan } from "@/lib/codebase/scanner";
import type {
  FileReadOutcome,
  ProjectIntelligence,
  ScannableFileEntry,
} from "@/lib/codebase/types";
import type { FileTreeNode } from "@/lib/project-types";

/**
 * Scans a browser-selected local folder using the unified codebase scanner core.
 * Respects browser permissions, handles permission revocation, skips sensitive
 * files, and never uploads raw project source files automatically.
 */
export async function scanLocalProjectInBrowser(params: {
  projectId: string;
  projectName: string;
  description: string | null;
  localFolderName: string | null;
  entries: FileTreeNode[];
  onStage?: (stage: string) => void;
  signal?: AbortSignal;
}): Promise<ProjectIntelligence> {
  const scanEntries: ScannableFileEntry[] = params.entries.map((node) => ({
    path: node.path,
    type: node.type,
    ...(node.size !== undefined ? { size: node.size } : {}),
  }));

  let permissionRevoked = false;

  const readFileContent = async (filePath: string): Promise<FileReadOutcome> => {
    if (permissionRevoked) {
      return { path: filePath, error: "Local folder permission revoked." };
    }
    const result = await readLocalProjectFile(params.projectId, filePath);
    if (result.status === "ok") {
      return {
        path: result.file.path,
        content: result.file.content,
        size: result.file.size,
        isBinary: result.file.isBinary,
        truncated: result.file.truncated,
      };
    }
    if (result.status === "needs_reconnect") {
      permissionRevoked = true;
      return {
        path: filePath,
        error: "Permission to read the local folder was revoked or expired.",
      };
    }
    return { path: filePath, error: result.error };
  };

  const scanId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `local-${Date.now()}`;

  const intelligence = await runCodebaseScan({
    projectId: params.projectId,
    scanId,
    source: "local",
    metadata: {
      projectId: params.projectId,
      name: params.projectName,
      description: params.description,
      source: "local",
      storageEnvironment: "browser-only",
      localFolderName: params.localFolderName,
    },
    entries: scanEntries,
    readFileContent,
    initialLimitations: [
      "Local project files are scanned strictly inside your browser; raw source files are not uploaded to the PATCH server.",
      "Only structured intelligence metadata is persisted when saved to your workspace.",
    ],
    signal: params.signal,
    onStage: params.onStage,
  });

  if (permissionRevoked) {
    intelligence.warnings.push(
      "Browser folder permission was revoked or expired during scanning. Reconnect the folder to complete analysis."
    );
    intelligence.completeness =
      intelligence.statistics.filesAnalyzedForContent > 0
        ? "partial"
        : "metadata-only";
  }

  return intelligence;
}
