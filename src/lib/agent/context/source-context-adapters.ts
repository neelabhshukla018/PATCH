import "server-only";
import { prisma } from "@/lib/prisma";
import {
  GitHubApiError,
  getGitHubFileContent,
} from "@/lib/github-app";
import { getTemplateFileContent } from "@/lib/project-templates";
import { scannerFileCache } from "@/lib/codebase/scanner-cache";
import {
  checkScanPathSafety,
  countLinesSafe,
  isBinaryContent,
  isBinaryExtension,
} from "@/lib/codebase/scanner-security";
import type { ProjectWithInstallation } from "@/lib/projects/adapters/adapter-helpers";
import { fromDbProjectSource } from "@/lib/projects/types";
import type {
  AgentProjectFileReader,
  ClientLocalFileContext,
  FileRetrievalStatus,
  RetrievedFileSnippet,
} from "@/lib/agent/types";

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

function truncateContent(
  content: string,
  maxBytes: number
): { content: string; truncated: boolean } {
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes <= maxBytes) {
    return { content, truncated: false };
  }
  const buf = Buffer.from(content, "utf8");
  const sliced = buf.subarray(0, maxBytes).toString("utf8");
  return {
    content: `${sliced}\n\n[...truncated by PATCH context budget: ${bytes} bytes total, showing first ${maxBytes} bytes...]`,
    truncated: true,
  };
}

function buildErrorSnippet(
  path: string,
  source: RetrievedFileSnippet["source"],
  status: FileRetrievalStatus,
  error: string
): RetrievedFileSnippet {
  return {
    path,
    reason: "",
    content: "",
    size: 0,
    lineCount: 0,
    truncated: false,
    retrievalStatus: status,
    source,
    estimatedTokens: 0,
    error,
  };
}

function buildOkSnippet(
  path: string,
  source: RetrievedFileSnippet["source"],
  rawContent: string,
  maxBytes: number,
  alreadyTruncated = false,
  originalSize?: number
): RetrievedFileSnippet {
  if (isBinaryContent(rawContent)) {
    return buildErrorSnippet(
      path,
      source,
      "binary_skipped",
      "Binary file content skipped."
    );
  }
  const { content, truncated: didTruncate } = truncateContent(
    rawContent,
    maxBytes
  );
  const truncated = alreadyTruncated || didTruncate;
  const size = originalSize ?? Buffer.byteLength(rawContent, "utf8");
  return {
    path,
    reason: "",
    content,
    size,
    lineCount: countLinesSafe(rawContent),
    truncated,
    retrievalStatus: truncated ? "truncated" : "retrieved",
    source,
    estimatedTokens: estimateTokens(content),
  };
}

export interface CreateAgentFileReaderOptions {
  maxFileContentBytes: number;
  /**
   * For LOCAL projects only: optional sanitized file contents read by the user's
   * active browser directory handle for this request. Never persisted to Neon.
   */
  localFiles?: ClientLocalFileContext[];
  /**
   * Optional flag indicating the client browser reported a live local handle
   * (true) vs expired/missing handle (false).
   */
  localHandleActive?: boolean;
}

export function createAgentFileReader(
  project: ProjectWithInstallation,
  options: CreateAgentFileReaderOptions
): AgentProjectFileReader {
  const source = fromDbProjectSource(project.source);
  const maxBytes = options.maxFileContentBytes;

  if (source === "created") {
    return {
      source: "created",
      available: true,
      async readFile(rawPath: string): Promise<RetrievedFileSnippet> {
        const safety = checkScanPathSafety(rawPath, "file");
        if (!safety.normalizedPath || safety.excluded) {
          return buildErrorSnippet(
            rawPath,
            "created",
            "blocked_sensitive",
            safety.reason ?? "Path blocked for security."
          );
        }
        const filePath = safety.normalizedPath;
        if (isBinaryExtension(filePath)) {
          return buildErrorSnippet(
            filePath,
            "created",
            "binary_skipped",
            "Binary file extension skipped."
          );
        }

        const stored = await prisma.projectFile.findUnique({
          where: {
            projectId_path: {
              projectId: project.id,
              path: filePath,
            },
          },
          select: { content: true, size: true },
        });

        if (stored) {
          return buildOkSnippet(
            filePath,
            "created",
            stored.content,
            maxBytes,
            false,
            stored.size
          );
        }

        const fallback = getTemplateFileContent(
          project.template,
          filePath,
          project.name
        );
        if (fallback !== null) {
          return buildOkSnippet(filePath, "created", fallback, maxBytes);
        }

        return buildErrorSnippet(
          filePath,
          "created",
          "not_found",
          "File not found in database-backed project storage."
        );
      },
    };
  }

  if (source === "github") {
    const connected = Boolean(
      project.githubInstallation &&
        project.githubInstallation.userId === project.userId &&
        project.repoOwner &&
        project.repoName &&
        project.selectedBranch
    );

    if (!connected || !project.githubInstallation) {
      return {
        source: "github",
        available: false,
        unavailabilityStatus: "disconnected",
        unavailabilityReason:
          "GitHub App installation is disconnected or missing repository metadata. Reconnect the GitHub repository to read live file content.",
        async readFile(rawPath: string): Promise<RetrievedFileSnippet> {
          return buildErrorSnippet(
            rawPath,
            "github",
            "unavailable_disconnected",
            "GitHub repository is disconnected."
          );
        },
      };
    }

    const installationId = project.githubInstallation.installationId;
    const owner = project.repoOwner!;
    const repo = project.repoName!;
    const branch = project.selectedBranch!;

    return {
      source: "github",
      available: true,
      async readFile(rawPath: string): Promise<RetrievedFileSnippet> {
        const safety = checkScanPathSafety(rawPath, "file");
        if (!safety.normalizedPath || safety.excluded) {
          return buildErrorSnippet(
            rawPath,
            "github",
            "blocked_sensitive",
            safety.reason ?? "Path blocked for security."
          );
        }
        const filePath = safety.normalizedPath;
        if (isBinaryExtension(filePath)) {
          return buildErrorSnippet(
            filePath,
            "github",
            "binary_skipped",
            "Binary file extension skipped."
          );
        }

        const cached = scannerFileCache.get(project.id, filePath, {
          revision: branch,
        });
        if (cached) {
          return buildOkSnippet(
            filePath,
            "github",
            cached.content,
            maxBytes,
            false,
            cached.size
          );
        }

        try {
          const result = await getGitHubFileContent({
            installationId,
            owner,
            repo,
            branch,
            path: filePath,
          });
          if (result.isBinary) {
            return buildErrorSnippet(
              filePath,
              "github",
              "binary_skipped",
              "GitHub returned binary content."
            );
          }
          if (!result.truncated) {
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
          return buildOkSnippet(
            filePath,
            "github",
            result.content,
            maxBytes,
            result.truncated,
            result.size
          );
        } catch (error) {
          if (error instanceof GitHubApiError) {
            if (error.status === 429) {
              return buildErrorSnippet(
                filePath,
                "github",
                "unavailable_rate_limited",
                "GitHub API rate limit reached."
              );
            }
            if (error.status === 404) {
              return buildErrorSnippet(
                filePath,
                "github",
                "not_found",
                "File not found on selected GitHub branch."
              );
            }
            return buildErrorSnippet(
              filePath,
              "github",
              "error",
              error.message
            );
          }
          return buildErrorSnippet(
            filePath,
            "github",
            "error",
            "Unable to fetch file from GitHub."
          );
        }
      },
    };
  }

  // LOCAL project: browser-owned directory handle.
  // The server NEVER pretends it has OS filesystem access.
  const localMap = new Map<string, ClientLocalFileContext>();
  for (const item of options.localFiles ?? []) {
    const safety = checkScanPathSafety(item.path, "file");
    if (!safety.normalizedPath || safety.excluded) continue;
    localMap.set(safety.normalizedPath, {
      ...item,
      path: safety.normalizedPath,
    });
  }

  const hasAnyLocalContext =
    localMap.size > 0 || options.localHandleActive === true;

  return {
    source: "local",
    available: hasAnyLocalContext,
    ...(hasAnyLocalContext
      ? {}
      : {
          unavailabilityStatus: "needs_reconnect" as const,
          unavailabilityReason:
            "Local folder access is managed by your browser. Reconnect the folder to share relevant file contents for this request (files are never uploaded permanently to PATCH).",
        }),
    async readFile(rawPath: string): Promise<RetrievedFileSnippet> {
      const safety = checkScanPathSafety(rawPath, "file");
      if (!safety.normalizedPath || safety.excluded) {
        return buildErrorSnippet(
          rawPath,
          "local",
          "blocked_sensitive",
          safety.reason ?? "Path blocked for security."
        );
      }
      const filePath = safety.normalizedPath;
      if (isBinaryExtension(filePath)) {
        return buildErrorSnippet(
          filePath,
          "local",
          "binary_skipped",
          "Binary file extension skipped."
        );
      }

      const provided = localMap.get(filePath);
      if (!provided) {
        return buildErrorSnippet(
          filePath,
          "local",
          "unavailable_needs_reconnect",
          "File content was not provided from the browser local folder handle. Reconnect the local folder to inspect this file."
        );
      }

      return buildOkSnippet(
        filePath,
        "local",
        provided.content,
        maxBytes,
        Boolean(provided.truncated),
        provided.size
      );
    },
  };
}
