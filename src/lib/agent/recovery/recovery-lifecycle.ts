import {
  RecoveryError,
  type RecoveryApprovalLevel,
  type RecoveryCountsDTO,
  type RecoveryItemStatus,
  type RecoveryOperationType,
  type RecoveryRiskLevel,
  type RecoveryRunStatus,
} from "@/lib/agent/recovery/recovery-types";

export const ALLOWED_RECOVERY_TRANSITIONS: Record<
  RecoveryRunStatus,
  ReadonlySet<RecoveryRunStatus>
> = {
  pending: new Set(["planning", "awaiting_approval", "conflict", "failed", "cancelled"]),
  planning: new Set(["awaiting_approval", "conflict", "failed", "cancelled"]),
  awaiting_approval: new Set(["approved", "conflict", "cancelled"]),
  approved: new Set(["running", "conflict", "cancelled"]),
  running: new Set([
    "recovered",
    "partially_recovered",
    "conflict",
    "failed",
    "cancelled",
  ]),
  partially_recovered: new Set([
    "approved",
    "running",
    "recovered",
    "conflict",
    "failed",
    "cancelled",
  ]),
  conflict: new Set(["awaiting_approval", "approved", "running", "cancelled"]),
  failed: new Set(["awaiting_approval", "approved", "running", "cancelled"]),
  recovered: new Set([]),
  cancelled: new Set([]),
};

export const ACTIVE_RECOVERY_STATUSES: ReadonlySet<RecoveryRunStatus> = new Set([
  "pending",
  "planning",
  "awaiting_approval",
  "approved",
  "running",
]);

export const TERMINAL_RECOVERY_STATUSES: ReadonlySet<RecoveryRunStatus> = new Set([
  "recovered",
  "cancelled",
]);

export function isValidRecoveryTransition(
  from: RecoveryRunStatus,
  to: RecoveryRunStatus
): boolean {
  if (from === to) return true;
  return ALLOWED_RECOVERY_TRANSITIONS[from]?.has(to) ?? false;
}

export function assertValidRecoveryTransition(
  from: RecoveryRunStatus,
  to: RecoveryRunStatus,
  reason?: string
): void {
  if (!isValidRecoveryTransition(from, to)) {
    throw new RecoveryError(
      "INVALID_RECOVERY_TRANSITION",
      reason ?? `Cannot transition recovery from "${from}" to "${to}".`,
      409,
      { from, to }
    );
  }
}

export function isActiveRecoveryStatus(status: RecoveryRunStatus): boolean {
  return ACTIVE_RECOVERY_STATUSES.has(status);
}

export function isTerminalRecoveryStatus(status: RecoveryRunStatus): boolean {
  return TERMINAL_RECOVERY_STATUSES.has(status);
}

export function canApproveRecovery(status: RecoveryRunStatus): boolean {
  return status === "awaiting_approval" || status === "conflict";
}

export function canExecuteRecovery(status: RecoveryRunStatus): boolean {
  return (
    status === "approved" ||
    status === "partially_recovered" ||
    status === "failed"
  );
}

export function canCancelRecovery(status: RecoveryRunStatus): boolean {
  return (
    status === "pending" ||
    status === "planning" ||
    status === "awaiting_approval" ||
    status === "approved" ||
    status === "running" ||
    status === "conflict"
  );
}

export function canRetryRecovery(status: RecoveryRunStatus): boolean {
  return (
    status === "partially_recovered" ||
    status === "failed" ||
    status === "conflict"
  );
}

const RISK_RANK: Record<RecoveryRiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
  blocked: 4,
};

export function maxRiskLevel(
  a: RecoveryRiskLevel,
  b: RecoveryRiskLevel
): RecoveryRiskLevel {
  return RISK_RANK[a] >= RISK_RANK[b] ? a : b;
}

/**
 * Classifies per-operation recovery risk based on operation type, snapshot health,
 * and blocking conflict presence.
 */
export function classifyOperationRisk(input: {
  operation: RecoveryOperationType;
  hasBlockingConflict: boolean;
  snapshotAvailable: boolean;
  snapshotTruncated?: boolean;
  hasUncertainState?: boolean;
  adapterUnsupported?: boolean;
}): RecoveryRiskLevel {
  if (
    input.adapterUnsupported ||
    input.hasUncertainState ||
    input.snapshotTruncated ||
    (input.operation !== "create" &&
      input.operation !== "create_directory" &&
      !input.snapshotAvailable &&
      input.operation !== "rename" &&
      input.operation !== "rename_directory")
  ) {
    return "blocked";
  }

  if (input.hasBlockingConflict) {
    return "blocked";
  }

  switch (input.operation) {
    case "create":
      return "low";
    case "update":
      return "medium";
    case "delete":
      return "medium";
    case "rename":
    case "create_directory":
    case "rename_directory":
      return "high";
  }
}

export function classifyPlanRisk(input: {
  itemRisks: RecoveryRiskLevel[];
  isPartialRecovery: boolean;
  hasBlockingConflicts: boolean;
  adapterUnsupported: boolean;
}): RecoveryRiskLevel {
  if (input.adapterUnsupported) return "blocked";
  if (input.itemRisks.length === 0) return "blocked";

  let overall: RecoveryRiskLevel = "low";
  let allBlocked = true;
  for (const risk of input.itemRisks) {
    if (risk !== "blocked") allBlocked = false;
    overall = maxRiskLevel(overall, risk);
  }

  if (allBlocked) return "blocked";
  if (input.isPartialRecovery && RISK_RANK[overall] < RISK_RANK.high) {
    return "high";
  }
  if (input.hasBlockingConflicts && RISK_RANK[overall] < RISK_RANK.high) {
    return "high";
  }
  return overall;
}

export function requiredApprovalForRisk(
  risk: RecoveryRiskLevel
): RecoveryApprovalLevel {
  switch (risk) {
    case "low":
      return "confirm";
    case "medium":
      return "confirm";
    case "high":
      return "explicit_approval";
    case "blocked":
      return "blocked";
  }
}

export function computeRecoveryCounts(
  items: Array<{ status: RecoveryItemStatus; conflicts?: Array<{ severity: string }> }>
): RecoveryCountsDTO {
  const counts: RecoveryCountsDTO = {
    total: items.length,
    recoverable: 0,
    conflicted: 0,
    recovered: 0,
    skipped: 0,
    failed: 0,
    uncertain: 0,
    pending: 0,
  };

  for (const item of items) {
    const hasBlocking =
      item.conflicts?.some((c) => c.severity === "blocking") ?? false;
    if (!hasBlocking && (item.status === "planned" || item.status === "ready" || item.status === "pending")) {
      counts.recoverable += 1;
    }
    switch (item.status) {
      case "pending":
      case "planned":
      case "ready":
      case "running":
        counts.pending += 1;
        break;
      case "recovered":
        counts.recovered += 1;
        break;
      case "skipped":
        counts.skipped += 1;
        break;
      case "conflict":
        counts.conflicted += 1;
        break;
      case "failed":
        counts.failed += 1;
        break;
      case "uncertain":
        counts.uncertain += 1;
        break;
    }
  }

  return counts;
}

/**
 * Computes aggregate recovery run status honestly.
 * Never reports `recovered` after partial completion, conflicts, failures, or uncertainty.
 */
export function computeAggregateRecoveryStatus(
  items: Array<{ status: RecoveryItemStatus }>,
  wasCancelled = false
): RecoveryRunStatus {
  if (wasCancelled) {
    const anyRecovered = items.some((i) => i.status === "recovered");
    return anyRecovered ? "partially_recovered" : "cancelled";
  }
  if (items.length === 0) return "failed";

  let recovered = 0;
  let skipped = 0;
  let conflict = 0;
  let failed = 0;
  let uncertain = 0;
  let remaining = 0;

  for (const item of items) {
    if (item.status === "recovered") recovered += 1;
    else if (item.status === "skipped") skipped += 1;
    else if (item.status === "conflict") conflict += 1;
    else if (item.status === "failed") failed += 1;
    else if (item.status === "uncertain") uncertain += 1;
    else remaining += 1;
  }

  if (recovered === items.length) return "recovered";
  if (recovered > 0 && recovered + skipped === items.length) {
    return "partially_recovered";
  }
  if (recovered > 0 && (conflict > 0 || failed > 0 || uncertain > 0 || remaining > 0)) {
    return "partially_recovered";
  }
  if (conflict > 0) return "conflict";
  if (failed > 0 || uncertain > 0) return "failed";
  if (skipped === items.length) return "cancelled";
  return "partially_recovered";
}
