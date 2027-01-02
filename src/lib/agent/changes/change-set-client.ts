"use client";

import { LocalFileOperationAdapter } from "@/lib/agent/tools/adapters/local-file-operations";
import type { ChangeSetDetailDTO } from "@/lib/agent/changes/change-set-types";

export interface LocalApplyItemOutcome {
  itemKey: string;
  status: "applied" | "skipped" | "conflict" | "failed";
  appliedHash?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

/**
 * Applies an APPROVED Change Set to a LOCAL project directly in the browser
 * via the existing LocalFileOperationAdapter (FileSystemDirectoryHandle).
 * Never silently overwrites concurrent modifications and reports metadata-only
 * outcomes back to the server.
 */
export async function applyLocalChangeSetInBrowser(input: {
  projectId: string;
  changeSet: ChangeSetDetailDTO;
  proposedContentByItemKey?: Record<string, string>;
  stopOnError?: boolean;
}): Promise<LocalApplyItemOutcome[]> {
  if (input.changeSet.status !== "approved" && input.changeSet.status !== "partially_applied") {
    throw new Error("Only approved Change Sets can be applied to a local workspace.");
  }

  const adapter = new LocalFileOperationAdapter(input.projectId);
  const stopOnError = input.stopOnError !== false;
  const outcomes: LocalApplyItemOutcome[] = [];
  const statusMap = new Map<string, LocalApplyItemOutcome["status"]>();

  const ordered = input.changeSet.items
    .slice()
    .sort((a, b) => a.executionOrder - b.executionOrder);

  let halted = false;

  for (const item of ordered) {
    if (item.status === "applied") {
      statusMap.set(item.itemKey, "applied");
      continue;
    }

    const failedDep = item.dependsOn.find((d) => {
      const s = statusMap.get(d);
      return s === "failed" || s === "conflict" || s === "skipped";
    });

    if (halted || failedDep) {
      const out: LocalApplyItemOutcome = {
        itemKey: item.itemKey,
        status: "skipped",
        errorCode: failedDep ? "DEPENDENCY_BLOCKED" : "HALTED_ON_ERROR",
        errorMessage: failedDep
          ? `Skipped because dependency "${failedDep}" did not apply cleanly.`
          : "Skipped after previous error.",
      };
      outcomes.push(out);
      statusMap.set(item.itemKey, "skipped");
      continue;
    }

    // Live hash check before modifying/deleting/renaming
    if (item.operation === "modify" || item.operation === "delete" || item.operation === "rename") {
      const current = await adapter.readFile(item.path);
      if (!current.success || !current.data) {
        const out: LocalApplyItemOutcome = {
          itemKey: item.itemKey,
          status: "conflict",
          errorCode: current.error?.code ?? "FILE_NOT_FOUND",
          errorMessage: current.error?.message ?? `File "${item.path}" not found.`,
        };
        outcomes.push(out);
        statusMap.set(item.itemKey, "conflict");
        if (stopOnError) halted = true;
        continue;
      }
      if (item.originalHash && current.data.fingerprint !== item.originalHash) {
        const out: LocalApplyItemOutcome = {
          itemKey: item.itemKey,
          status: "conflict",
          errorCode: "VERSION_CONFLICT",
          errorMessage: `File "${item.path}" changed on disk since snapshot capture.`,
        };
        outcomes.push(out);
        statusMap.set(item.itemKey, "conflict");
        if (stopOnError) halted = true;
        continue;
      }
    }

    const content =
      input.proposedContentByItemKey?.[item.itemKey] ?? item.proposedContent ?? "";

    let res;
    if (item.operation === "create") {
      res = await adapter.createFile(item.path, content, { expectedAbsent: true });
    } else if (item.operation === "modify") {
      res = await adapter.editFile(item.path, content, {
        expectedFingerprint: item.originalHash,
      });
    } else if (item.operation === "delete") {
      res = await adapter.deleteFile(item.path, {
        type: "file",
        expectedFingerprint: item.originalHash,
      });
    } else {
      res = await adapter.renameFile(item.path, item.newPath ?? item.path, {
        type: "file",
        expectedFingerprint: item.originalHash,
      });
    }

    if (res.success) {
      const out: LocalApplyItemOutcome = {
        itemKey: item.itemKey,
        status: "applied",
        appliedHash: res.currentVersion ?? null,
      };
      outcomes.push(out);
      statusMap.set(item.itemKey, "applied");
    } else {
      const isConflict =
        res.error?.code === "VERSION_CONFLICT" ||
        res.error?.code === "FILE_ALREADY_EXISTS";
      const out: LocalApplyItemOutcome = {
        itemKey: item.itemKey,
        status: isConflict ? "conflict" : "failed",
        errorCode: res.error?.code ?? "INTERNAL_ERROR",
        errorMessage: res.error?.message ?? "Local operation failed.",
      };
      outcomes.push(out);
      statusMap.set(item.itemKey, out.status);
      if (stopOnError) halted = true;
    }
  }

  return outcomes;
}
