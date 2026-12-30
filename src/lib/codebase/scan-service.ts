import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type {
  ProjectScan,
  ProjectScanCompleteness,
  ProjectScanStatus,
} from "@/generated/prisma/client";
import {
  GitHubApiError,
  getGitHubFileContent,
  getGitHubRepositoryTreeSnapshot,
} from "@/lib/github-app";
import { getTemplateFileContent } from "@/lib/project-templates";
import { getProjectAdapter } from "@/lib/projects/project-registry";
import {
  buildGitHubFileTreeFromSnapshot,
  persistGitHubFileTreeSafely,
} from "@/lib/projects/github-tree-sync";
import {
  toUnifiedProjectSession,
  validateProjectOwnership,
} from "@/lib/projects/project-service";
import {
  ProjectSessionError,
  fromDbProjectSource,
  toDbProjectSource,
} from "@/lib/projects/types";
import { runCodebaseScan } from "@/lib/codebase/scanner";
import { scannerFileCache } from "@/lib/codebase/scanner-cache";
import {
  DEFAULT_SCAN_LIMITS,
  SCANNER_VERSION,
  type FileReadOutcome,
  type ProjectIntelligence,
  type ScanCompleteness,
  type ScanLimits,
  type ScanRecordDetail,
  type ScanRecordSummary,
  type ScanStatus,
  type ScannableFileEntry,
} from "@/lib/codebase/types";

const activeScanControllers = new Map<string, AbortController>();

function mapDbStatusToScanStatus(status: ProjectScanStatus): ScanStatus {
  switch (status) {
    case "QUEUED":
      return "queued";
    case "SCANNING":
      return "scanning";
    case "COMPLETED":
      return "completed";
    case "PARTIAL":
      return "partial";
    case "FAILED":
      return "failed";
    case "CANCELLED":
      return "cancelled";
  }
}

function mapDbCompleteness(
  completeness: ProjectScanCompleteness
): ScanCompleteness {
  switch (completeness) {
    case "COMPLETE":
      return "complete";
    case "PARTIAL":
      return "partial";
    case "METADATA_ONLY":
      return "metadata-only";
  }
}

function toDbCompleteness(
  completeness: ScanCompleteness
): ProjectScanCompleteness {
  switch (completeness) {
    case "complete":
      return "COMPLETE";
    case "partial":
      return "PARTIAL";
    case "metadata-only":
      return "METADATA_ONLY";
  }
}

function toDbStatusFromCompleteness(
  completeness: ScanCompleteness,
  hasWarnings: boolean
): ProjectScanStatus {
  if (completeness === "complete" && !hasWarnings) return "COMPLETED";
  if (completeness === "partial") return "PARTIAL";
  return "COMPLETED";
}

function toScanRecordSummary(row: ProjectScan): ScanRecordSummary {
  return {
    id: row.id,
    projectId: row.projectId,
    status: mapDbStatusToScanStatus(row.status),
    completeness: mapDbCompleteness(row.completeness),
    scannerVersion: row.scannerVersion,
    source: fromDbProjectSource(row.source),
    stage: row.stage,
    sourceRevision: row.sourceRevision,
    contentHash: row.contentHash,
    fileCount: row.fileCount,
    analyzedFileCount: row.analyzedFileCount,
    warningCount: row.warningCount,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toScanRecordDetail(row: ProjectScan): ScanRecordDetail {
  return {
    ...toScanRecordSummary(row),
    intelligence:
      row.intelligence && typeof row.intelligence === "object"
        ? (row.intelligence as unknown as ProjectIntelligence)
        : null,
  };
}

export interface StartProjectScanOptions {
  force?: boolean;
  limits?: Partial<ScanLimits>;
  /**
   * Optional pre-computed client-side ProjectIntelligence snapshot for
   * browser-local projects where the server has no filesystem access.
   */
  clientIntelligence?: ProjectIntelligence;
}

export interface StartProjectScanResult {
  scan: ScanRecordDetail;
  reusedActive: boolean;
  reusedCached: boolean;
}

export async function startProjectScan(
  userId: string,
  projectId: string,
  options: StartProjectScanOptions = {}
): Promise<StartProjectScanResult> {
  // 1. Always enforce ownership via Stage 1 project service
  const project = await validateProjectOwnership(userId, projectId);
  const source = fromDbProjectSource(project.source);
  const adapter = getProjectAdapter(source);
  const session = toUnifiedProjectSession(project);

  // 2. Check for an in-flight scan to avoid duplicate concurrent scans
  const existingActive = await prisma.projectScan.findFirst({
    where: {
      projectId: project.id,
      userId,
      status: { in: ["QUEUED", "SCANNING"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existingActive && !options.clientIntelligence) {
    return {
      scan: toScanRecordDetail(existingActive),
      reusedActive: true,
      reusedCached: false,
    };
  }

  // 3. If a browser-local client already ran the unified scanner core locally,
  // validate and persist that intelligence honestly.
  if (source === "local" && options.clientIntelligence) {
    const intel = options.clientIntelligence;
    const now = new Date();
    const record = await prisma.projectScan.create({
      data: {
        projectId: project.id,
        userId,
        status: toDbStatusFromCompleteness(
          intel.completeness,
          intel.warnings.length > 0
        ),
        completeness: toDbCompleteness(intel.completeness),
        scannerVersion: SCANNER_VERSION,
        source: toDbProjectSource(source),
        stage: "Completed",
        sourceRevision: null,
        contentHash: intel.contentHash ?? null,
        fileCount: intel.statistics.totalFilesIndexed,
        analyzedFileCount: intel.statistics.filesAnalyzedForContent,
        warningCount: intel.warnings.length,
        intelligence: intel as unknown as Prisma.InputJsonValue,
        startedAt: now,
        completedAt: now,
      },
    });

    return {
      scan: toScanRecordDetail(record),
      reusedActive: false,
      reusedCached: false,
    };
  }

  // 4. Create the scan record in QUEUED state
  const scanRow = await prisma.projectScan.create({
    data: {
      projectId: project.id,
      userId,
      status: "QUEUED",
      completeness: "METADATA_ONLY",
      scannerVersion: SCANNER_VERSION,
      source: toDbProjectSource(source),
      stage: "Preparing project adapter",
      startedAt: new Date(),
    },
  });

  const controller = new AbortController();
  activeScanControllers.set(scanRow.id, controller);

  const updateStage = async (stage: string) => {
    await prisma.projectScan
      .update({
        where: { id: scanRow.id },
        data: { status: "SCANNING", stage },
      })
      .catch(() => {});
  };

  try {
    await updateStage("Reading project structure via adapter");
    const [metadata, structure] = await Promise.all([
      adapter.getMetadata(project.id, { userId }),
      adapter.getStructure(project.id, { userId }),
    ]);

    let entries: ScannableFileEntry[] = structure.fileTree.map((node) => ({
      path: node.path,
      type: node.type,
      ...(node.size !== undefined ? { size: node.size } : {}),
    }));
    let readFileContent: ((path: string) => Promise<FileReadOutcome>) | undefined;
    let sourceRevision: string | null = null;
    let pendingGitHubTreeSync: {
      branch: string;
      fileTree: ReturnType<typeof buildGitHubFileTreeFromSnapshot>["fileTree"];
    } | null = null;
    const initialWarnings: string[] = [];
    const initialLimitations: string[] = [...metadata.runtime.limitations];

    if (source === "created") {
      // Read actual virtual files from Prisma ProjectFile table
      const storedFiles = await prisma.projectFile.findMany({
        where: { projectId: project.id },
        select: { path: true, content: true, size: true },
      });
      const storedMap = new Map(storedFiles.map((f) => [f.path, f]));

      initialLimitations.push(
        "Starter project uses database-backed virtual storage (ProjectFile), not a local filesystem."
      );

      readFileContent = async (filePath: string): Promise<FileReadOutcome> => {
        const stored = storedMap.get(filePath);
        if (stored) {
          return {
            path: filePath,
            content: stored.content,
            size: stored.size,
          };
        }
        const fallback = getTemplateFileContent(
          project.template,
          filePath,
          project.name
        );
        if (fallback !== null) {
          return {
            path: filePath,
            content: fallback,
            size: Buffer.byteLength(fallback, "utf8"),
          };
        }
        return { path: filePath, error: "Virtual file not found." };
      };
    } else if (source === "github") {
      const ref = session.reference;
      if (
        ref.source !== "github" ||
        !ref.installationConnected ||
        !project.githubInstallation ||
        !ref.owner ||
        !ref.repo ||
        !ref.selectedBranch
      ) {
        throw new ProjectSessionError(
          "GitHub App installation is disconnected or missing repository metadata. Reconnect the repository before scanning.",
          400,
          "GITHUB_DISCONNECTED"
        );
      }

      const installationId = project.githubInstallation.installationId;
      const owner = ref.owner;
      const repo = ref.repo;
      const branch = ref.selectedBranch;

      await updateStage(`Fetching repository tree for branch "${branch}"`);

      let treeSnapshot;
      try {
        treeSnapshot = await getGitHubRepositoryTreeSnapshot({
          installationId,
          owner,
          repo,
          branch,
        });
      } catch (err) {
        if (err instanceof GitHubApiError) {
          throw new ProjectSessionError(
            err.message,
            err.status >= 400 && err.status < 600 ? err.status : 502,
            err.code
          );
        }
        throw err;
      }

      sourceRevision = treeSnapshot.commitSha;
      entries = treeSnapshot.entries;
      const builtGitHubTree = buildGitHubFileTreeFromSnapshot(treeSnapshot);
      pendingGitHubTreeSync = {
        branch,
        fileTree: builtGitHubTree.fileTree,
      };
      if (treeSnapshot.truncated) {
        initialWarnings.push(
          "GitHub returned a truncated recursive tree for this large repository."
        );
      }

      const shaByPath = new Map<string, string>();
      for (const e of treeSnapshot.entries) {
        if (e.sha) shaByPath.set(e.path, e.sha);
      }

      readFileContent = async (filePath: string): Promise<FileReadOutcome> => {
        const expectedSha = shaByPath.get(filePath);
        const cached = scannerFileCache.get(project.id, filePath, {
          revision: branch,
          expectedSha,
        });
        if (cached) {
          return {
            path: filePath,
            content: cached.content,
            size: cached.size,
            sha: cached.sha,
          };
        }

        try {
          const result = await getGitHubFileContent({
            installationId,
            owner,
            repo,
            branch,
            path: filePath,
          });
          if (!result.isBinary && !result.truncated) {
            scannerFileCache.set(
              project.id,
              filePath,
              {
                content: result.content,
                size: result.size,
                sha: result.sha,
              },
              branch
            );
          }
          return {
            path: result.path,
            content: result.content,
            size: result.size,
            isBinary: result.isBinary,
            truncated: result.truncated,
            sha: result.sha,
          };
        } catch (err) {
          if (err instanceof GitHubApiError && err.status === 429) {
            throw err;
          }
          return {
            path: filePath,
            error:
              err instanceof Error ? err.message : "Failed to read GitHub file.",
          };
        }
      };

      // Incremental reuse check when commit SHA matches a completed scan
      if (!options.force && sourceRevision) {
        const latest = await prisma.projectScan.findFirst({
          where: {
            projectId: project.id,
            userId,
            sourceRevision,
            scannerVersion: SCANNER_VERSION,
            status: { in: ["COMPLETED", "PARTIAL"] },
          },
          orderBy: { createdAt: "desc" },
        });
        if (latest) {
          if (pendingGitHubTreeSync) {
            await persistGitHubFileTreeSafely({
              projectId: project.id,
              userId,
              branch: pendingGitHubTreeSync.branch,
              fileTree: pendingGitHubTreeSync.fileTree,
            }).catch(() => {});
          }
          await prisma.projectScan.delete({ where: { id: scanRow.id } }).catch(() => {});
          return {
            scan: toScanRecordDetail(latest),
            reusedActive: false,
            reusedCached: true,
          };
        }
      }
    } else {
      // Local project: server has no direct filesystem access.
      // Produce an honest metadata-only scan from the stored structure snapshot.
      readFileContent = undefined;
      initialLimitations.push(
        "Server-side scan has metadata only because browser-selected local folders are not uploaded to PATCH. Run a local folder scan in the browser for full import and dependency analysis."
      );
    }

    const intelligence = await runCodebaseScan({
      projectId: project.id,
      scanId: scanRow.id,
      source,
      metadata: {
        projectId: project.id,
        name: project.name,
        description: project.description,
        source,
        storageEnvironment: metadata.runtime.environment,
        branch: metadata.selectedBranch,
        sourceRevision,
        localFolderName: project.localFolderName,
        template: project.template,
      },
      entries,
      readFileContent,
      limits: {
        ...DEFAULT_SCAN_LIMITS,
        ...(source === "github" ? { maxContentFiles: 120, batchSize: 10 } : {}),
        ...(options.limits ?? {}),
      },
      initialWarnings,
      initialLimitations,
      sourceRevision,
      signal: controller.signal,
      onStage: updateStage,
    });

    const finalStatus = toDbStatusFromCompleteness(
      intelligence.completeness,
      intelligence.warnings.length > 0
    );

    const updated = await prisma.projectScan.update({
      where: { id: scanRow.id },
      data: {
        status: finalStatus,
        completeness: toDbCompleteness(intelligence.completeness),
        stage: "Completed",
        sourceRevision,
        contentHash: intelligence.contentHash ?? null,
        fileCount: intelligence.statistics.totalFilesIndexed,
        analyzedFileCount: intelligence.statistics.filesAnalyzedForContent,
        warningCount: intelligence.warnings.length,
        intelligence: intelligence as unknown as Prisma.InputJsonValue,
        completedAt: new Date(),
      },
    });

    if (pendingGitHubTreeSync) {
      await persistGitHubFileTreeSafely({
        projectId: project.id,
        userId,
        branch: pendingGitHubTreeSync.branch,
        fileTree: pendingGitHubTreeSync.fileTree,
      }).catch(() => {});
    }

    return {
      scan: toScanRecordDetail(updated),
      reusedActive: false,
      reusedCached: false,
    };
  } catch (error) {
    const isAbort =
      error instanceof Error &&
      (error.name === "AbortError" || controller.signal.aborted);

    const message = isAbort
      ? "Scan was cancelled."
      : error instanceof Error
        ? error.message
        : "Scan failed unexpectedly.";

    await prisma.projectScan
      .update({
        where: { id: scanRow.id },
        data: {
          status: isAbort ? "CANCELLED" : "FAILED",
          stage: isAbort ? "Cancelled" : "Failed",
          errorMessage: message,
          completedAt: new Date(),
        },
      })
      .catch(() => {});

    if (error instanceof ProjectSessionError) throw error;
    if (error instanceof GitHubApiError) {
      throw new ProjectSessionError(
        error.message,
        error.status >= 400 && error.status < 600 ? error.status : 502,
        error.code
      );
    }
    if (isAbort) {
      throw new ProjectSessionError("Scan was cancelled.", 499, "SCAN_CANCELLED");
    }
    throw new ProjectSessionError(message, 500, "SCAN_FAILED");
  } finally {
    activeScanControllers.delete(scanRow.id);
  }
}

export async function cancelProjectScan(
  userId: string,
  projectId: string,
  scanId: string
): Promise<ScanRecordSummary> {
  await validateProjectOwnership(userId, projectId);
  const existing = await prisma.projectScan.findFirst({
    where: { id: scanId, projectId, userId },
  });
  if (!existing) {
    throw new ProjectSessionError("Scan not found.", 404, "SCAN_NOT_FOUND");
  }

  const controller = activeScanControllers.get(scanId);
  if (controller) {
    controller.abort();
  }

  const updated = await prisma.projectScan.update({
    where: { id: existing.id },
    data: {
      status: "CANCELLED",
      stage: "Cancelled",
      completedAt: new Date(),
    },
  });

  return toScanRecordSummary(updated);
}

export async function getLatestProjectIntelligence(
  userId: string,
  projectId: string
): Promise<ScanRecordDetail | null> {
  await validateProjectOwnership(userId, projectId);

  const latest = await prisma.projectScan.findFirst({
    where: {
      projectId,
      userId,
      status: { in: ["COMPLETED", "PARTIAL"] },
    },
    orderBy: { createdAt: "desc" },
  });

  return latest ? toScanRecordDetail(latest) : null;
}

export async function listProjectScans(
  userId: string,
  projectId: string,
  limit = 20
): Promise<ScanRecordSummary[]> {
  await validateProjectOwnership(userId, projectId);

  const rows = await prisma.projectScan.findMany({
    where: { projectId, userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });

  return rows.map(toScanRecordSummary);
}

export async function getProjectScanById(
  userId: string,
  projectId: string,
  scanId: string
): Promise<ScanRecordDetail> {
  await validateProjectOwnership(userId, projectId);

  const row = await prisma.projectScan.findFirst({
    where: { id: scanId, projectId, userId },
  });

  if (!row) {
    throw new ProjectSessionError("Scan not found.", 404, "SCAN_NOT_FOUND");
  }

  return toScanRecordDetail(row);
}
