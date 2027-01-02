import {
  ChangeSetError,
  type ChangeSetItemCounts,
  type ChangeSetItemStatus,
  type ChangeSetOperation,
  type ChangeSetStatus,
} from "@/lib/agent/changes/change-set-types";

/**
 * Valid Change Set lifecycle transitions.
 * Enforces that no unapproved Change Set can ever move directly to `applying` or `applied`.
 */
export const ALLOWED_TRANSITIONS: Record<ChangeSetStatus, ReadonlySet<ChangeSetStatus>> = {
  draft: new Set(["ready", "conflict", "awaiting_approval", "cancelled"]),
  ready: new Set(["draft", "conflict", "awaiting_approval", "rejected", "cancelled"]),
  awaiting_approval: new Set(["approved", "rejected", "conflict", "ready", "cancelled"]),
  approved: new Set(["applying", "conflict", "ready", "rejected", "cancelled"]),
  applying: new Set(["applied", "partially_applied", "conflict", "failed"]),
  applied: new Set(["rolled_back", "partially_applied"]),
  partially_applied: new Set(["applying", "applied", "rolled_back", "conflict", "failed", "cancelled"]),
  conflict: new Set(["draft", "ready", "cancelled"]),
  failed: new Set(["draft", "ready", "applying", "cancelled"]),
  rejected: new Set(["draft", "cancelled"]),
  cancelled: new Set([]),
  rolled_back: new Set([]),
};

export const EDITABLE_STATUSES: ReadonlySet<ChangeSetStatus> = new Set([
  "draft",
  "ready",
  "conflict",
  "failed",
  "rejected",
]);

export const TERMINAL_STATUSES: ReadonlySet<ChangeSetStatus> = new Set([
  "cancelled",
  "rolled_back",
]);

export function isValidTransition(
  from: ChangeSetStatus,
  to: ChangeSetStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function assertValidTransition(
  from: ChangeSetStatus,
  to: ChangeSetStatus,
  reason?: string
): void {
  if (!isValidTransition(from, to)) {
    throw new ChangeSetError(
      "INVALID_TRANSITION",
      reason ??
        `Cannot transition Change Set from "${from}" to "${to}".`,
      409,
      { from, to }
    );
  }
}

export function canEditChangeSet(status: ChangeSetStatus): boolean {
  return EDITABLE_STATUSES.has(status);
}

export function canSubmitForApproval(status: ChangeSetStatus): boolean {
  return status === "draft" || status === "ready";
}

export function canApproveChangeSet(status: ChangeSetStatus): boolean {
  return status === "awaiting_approval";
}

export function canApplyChangeSet(status: ChangeSetStatus): boolean {
  return status === "approved";
}

export function canRollbackChangeSet(status: ChangeSetStatus): boolean {
  return status === "applied" || status === "partially_applied";
}

export function isTerminalStatus(status: ChangeSetStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function summarizeItemCounts(
  items: Array<{ operation: ChangeSetOperation; status: ChangeSetItemStatus }>
): ChangeSetItemCounts {
  const counts: ChangeSetItemCounts = {
    total: items.length,
    create: 0,
    modify: 0,
    delete: 0,
    rename: 0,
    pending: 0,
    ready: 0,
    applied: 0,
    skipped: 0,
    conflict: 0,
    failed: 0,
    rolledBack: 0,
  };

  for (const item of items) {
    counts[item.operation] += 1;
    switch (item.status) {
      case "pending":
      case "validated":
        counts.pending += 1;
        break;
      case "ready":
        counts.ready += 1;
        break;
      case "applied":
        counts.applied += 1;
        break;
      case "skipped":
        counts.skipped += 1;
        break;
      case "conflict":
        counts.conflict += 1;
        break;
      case "failed":
        counts.failed += 1;
        break;
      case "rolled_back":
        counts.rolledBack += 1;
        break;
    }
  }

  return counts;
}

/**
 * Computes the aggregate Change Set status after applying items, honestly
 * reporting partial application, conflicts, or failures.
 */
export function computeAggregateStatusAfterApply(
  items: Array<{ status: ChangeSetItemStatus }>
): ChangeSetStatus {
  if (items.length === 0) return "failed";

  let applied = 0;
  let skipped = 0;
  let conflict = 0;
  let failed = 0;
  let remaining = 0;

  for (const item of items) {
    if (item.status === "applied") applied += 1;
    else if (item.status === "skipped") skipped += 1;
    else if (item.status === "conflict") conflict += 1;
    else if (item.status === "failed") failed += 1;
    else remaining += 1;
  }

  if (applied + skipped === items.length) return "applied";
  if (applied > 0 && (conflict > 0 || failed > 0 || remaining > 0)) {
    return "partially_applied";
  }
  if (conflict > 0) return "conflict";
  if (failed > 0) return "failed";
  return "partially_applied";
}
