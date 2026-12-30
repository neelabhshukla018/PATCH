import {
  FileOperationError,
  type FileOperationCapabilities,
  type FileOperationName,
} from "@/lib/agent/tools/types/file-operation-types";

export const MUTATION_OPERATIONS = new Set<FileOperationName>([
  "create_file",
  "edit_file",
  "delete_file",
  "rename_file",
  "create_directory",
  "rename_directory",
  "apply_change",
  "revert_change",
]);

export const DESTRUCTIVE_OPERATIONS = new Set<FileOperationName>([
  "delete_file",
  "revert_change",
]);

export function assertMutationApproval(input: {
  operation: FileOperationName;
  confirmMutation?: boolean;
  confirmDestructive?: boolean;
}): void {
  if (!MUTATION_OPERATIONS.has(input.operation)) return;

  if (!input.confirmMutation) {
    throw new FileOperationError(
      "APPROVAL_REQUIRED",
      `Explicit user approval is required before performing "${input.operation}".`,
      403
    );
  }

  if (DESTRUCTIVE_OPERATIONS.has(input.operation) && !input.confirmDestructive) {
    throw new FileOperationError(
      "APPROVAL_REQUIRED",
      `Destructive operation "${input.operation}" requires explicit destructive confirmation.`,
      403
    );
  }
}

export function assertSourceSupportsOperation(
  capabilities: FileOperationCapabilities,
  operation: FileOperationName
): void {
  const supported = (() => {
    switch (operation) {
      case "read_file":
      case "get_file_metadata":
      case "generate_diff":
        return capabilities.readFiles;
      case "search_files":
        return capabilities.searchFiles;
      case "read_directory":
        return capabilities.readDirectory;
      case "create_file":
        return capabilities.createFiles;
      case "edit_file":
      case "apply_change":
        return capabilities.editFiles || capabilities.createFiles;
      case "delete_file":
        return capabilities.deleteFiles;
      case "rename_file":
        return capabilities.renameFiles;
      case "create_directory":
        return capabilities.createDirectory;
      case "rename_directory":
        return capabilities.renameDirectory;
      case "revert_change":
        return capabilities.rollbackSupported;
    }
  })();

  if (!supported) {
    const reason =
      capabilities.source === "github"
        ? "GitHub write access is not configured. The connected GitHub App installation is read-only."
        : capabilities.source === "local"
          ? "Local project access is managed by your browser directory handle. Perform this operation in the browser workspace."
          : `Operation "${operation}" is not supported by the "${capabilities.source}" source.`;

    throw new FileOperationError(
      MUTATION_OPERATIONS.has(operation)
        ? "WRITE_NOT_SUPPORTED"
        : "SOURCE_DISCONNECTED",
      reason,
      403,
      { source: capabilities.source, operation }
    );
  }
}

/**
 * Verifies the actual file version fingerprint matches what the caller reviewed.
 * Rejects stale modifications with VERSION_CONFLICT.
 */
export function assertExpectedFingerprint(input: {
  path: string;
  actualFingerprint: string | null;
  expectedFingerprint?: string | null;
}): void {
  if (!input.expectedFingerprint) return;
  if (input.actualFingerprint !== input.expectedFingerprint) {
    throw new FileOperationError(
      "VERSION_CONFLICT",
      `File "${input.path}" has changed since it was last read. Refresh the file and review the latest diff before applying.`,
      409,
      {
        path: input.path,
        expectedFingerprint: input.expectedFingerprint,
        actualFingerprint: input.actualFingerprint,
      }
    );
  }
}
