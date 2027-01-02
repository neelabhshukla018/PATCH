import {
  classifyOperationRisk,
  classifyPlanRisk,
  requiredApprovalForRisk,
} from "@/lib/agent/recovery/recovery-lifecycle";
import {
  createRecoveryConflict,
  detectRecoveryItemConflicts,
  resolveRecoveryOrder,
} from "@/lib/agent/recovery/recovery-conflicts";
import type {
  ProjectSourceMode,
  RecoveryConflictDTO,
  RecoveryExpectedVerificationDTO,
  RecoveryItemPlanInput,
  RecoveryLiveFileState,
  RecoveryOperationType,
  RecoveryPlanDTO,
  RecoveryReason,
  RecoveryRiskLevel,
  RecoveryStepDTO,
  RecoveryTargetType,
} from "@/lib/agent/recovery/recovery-types";

export interface PlannedRecoveryItemResult {
  itemKey: string;
  sourceItemId: string | null;
  fileOperationId: string | null;
  operation: RecoveryOperationType;
  path: string;
  newPath: string | null;
  recoveryOrder: number;
  dependsOn: string[];
  originalExists: boolean;
  originalFingerprint: string | null;
  expectedCurrentFp: string | null;
  currentFingerprint: string | null;
  expectedRestoreFp: string | null;
  snapshotAvailable: boolean;
  snapshotTruncated: boolean;
  snapshotContent: string | null;
  riskLevel: RecoveryRiskLevel;
  conflicts: RecoveryConflictDTO[];
  initialStatus: "planned" | "conflict";
}

function describeRecoveryAction(
  op: RecoveryOperationType,
  path: string,
  newPath: string | null
): string {
  switch (op) {
    case "create":
      return `Remove newly created file "${path}" (only if fingerprint matches post-change state).`;
    case "update":
      return `Restore pre-change snapshot of "${path}" (only if current content matches expected post-change state).`;
    case "delete":
      return `Restore deleted file "${path}" from pre-change snapshot (only if path is still absent).`;
    case "rename":
      return `Move "${newPath ?? path}" back to "${path}" (only if both paths are safe and unmodified).`;
    case "create_directory":
      return `Remove created directory "${path}" (only if empty).`;
    case "rename_directory":
      return `Rename directory "${newPath ?? path}" back to "${path}" (only if destination exists and original path is free).`;
  }
}

export async function buildRecoveryPlan(input: {
  recoveryId: string;
  projectId: string;
  source: ProjectSourceMode;
  targetType: RecoveryTargetType;
  targetId: string | null;
  changeSetId?: string | null;
  executionId?: string | null;
  verificationRunId?: string | null;
  reason: RecoveryReason;
  items: RecoveryItemPlanInput[];
  liveStates: Record<string, RecoveryLiveFileState>;
  bridgeAvailable?: boolean;
  isPartialRecovery?: boolean;
  hasBaselineVerification?: boolean;
}): Promise<{
  plan: RecoveryPlanDTO;
  plannedItems: PlannedRecoveryItemResult[];
}> {
  const {
    recoveryId,
    projectId,
    source,
    targetType,
    targetId,
    reason,
    items,
    liveStates,
  } = input;

  const adapterSupported =
    source === "CREATED" ||
    (source === "LOCAL" && input.bridgeAvailable === true);

  const adapterNote =
    source === "CREATED"
      ? "Uses authoritative server-side snapshots and Prisma-backed file operations. Multi-file recovery persists per-item outcomes and is not globally atomic across separate operations."
      : source === "LOCAL"
        ? input.bridgeAvailable
          ? "Local recovery requires live browser filesystem bridge execution and re-checks fingerprints immediately before every mutation."
          : "Local filesystem bridge is unavailable. Server-side recovery cannot modify local files."
        : "GitHub projects are strictly read-only. Remote rollback and commits are not supported.";

  const { orderedItemKeys, cycleKeys, missingDependencies } = resolveRecoveryOrder(
    items.map((i) => ({
      itemKey: i.itemKey,
      dependsOn: i.dependsOn ?? [],
      executionOrder: i.executionOrder ?? 0,
    }))
  );

  const orderedSet = new Set(orderedItemKeys);
  const fullOrder = [
    ...orderedItemKeys,
    ...items.map((i) => i.itemKey).filter((k) => !orderedSet.has(k)),
  ];
  const itemByKey = new Map(items.map((i) => [i.itemKey, i]));

  const allConflicts: RecoveryConflictDTO[] = [];
  const plannedItems: PlannedRecoveryItemResult[] = [];
  const steps: RecoveryStepDTO[] = [];
  const risks: string[] = [];

  for (const miss of missingDependencies) {
    const item = itemByKey.get(miss.itemKey);
    allConflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_DEPENDENCY_BLOCKED",
        severity: "blocking",
        itemKey: miss.itemKey,
        path: item?.path ?? miss.itemKey,
        relatedItemKey: miss.missingDep,
        message:
          miss.missingDep === miss.itemKey
            ? `Recovery item "${miss.itemKey}" cannot depend on itself.`
            : `Recovery item "${miss.itemKey}" references unknown dependency "${miss.missingDep}".`,
        safeNextAction: "Verify dependency metadata before running recovery.",
      })
    );
  }

  for (const cycleKey of cycleKeys) {
    const item = itemByKey.get(cycleKey);
    allConflicts.push(
      createRecoveryConflict({
        code: "RECOVERY_DEPENDENCY_BLOCKED",
        severity: "blocking",
        itemKey: cycleKey,
        path: item?.path ?? cycleKey,
        message: `Circular recovery dependency detected involving "${cycleKey}".`,
        safeNextAction: "Resolve the dependency cycle before attempting recovery.",
      })
    );
  }

  let recoverableFiles = 0;
  let conflictedFiles = 0;
  let blockedFiles = 0;

  for (let idx = 0; idx < fullOrder.length; idx++) {
    const key = fullOrder[idx];
    const item = itemByKey.get(key);
    if (!item) continue;

    const livePrimary: RecoveryLiveFileState = liveStates[item.path] ?? {
      exists: false,
      fingerprint: null,
    };
    const liveSecondary: RecoveryLiveFileState | null = item.newPath
      ? (liveStates[item.newPath] ?? { exists: false, fingerprint: null })
      : null;

    const detected = await detectRecoveryItemConflicts({
      item,
      source,
      livePrimary,
      liveSecondary,
      bridgeAvailable: input.bridgeAvailable,
    });

    const itemDepConflicts = allConflicts.filter((c) => c.itemKey === item.itemKey);
    const itemConflicts = [...detected.conflicts, ...itemDepConflicts];
    allConflicts.push(...detected.conflicts);

    const hasBlocking = itemConflicts.some((c) => c.severity === "blocking");
    const riskLevel = classifyOperationRisk({
      operation: item.operation,
      hasBlockingConflict: hasBlocking,
      snapshotAvailable: item.snapshotAvailable,
      snapshotTruncated: item.snapshotTruncated,
      adapterUnsupported: !adapterSupported,
    });

    if (hasBlocking || riskLevel === "blocked") {
      conflictedFiles += 1;
      blockedFiles += 1;
    } else {
      recoverableFiles += 1;
    }

    const currentFingerprint =
      (item.operation === "rename" || item.operation === "rename_directory") &&
      liveSecondary
        ? liveSecondary.fingerprint
        : livePrimary.fingerprint;

    plannedItems.push({
      itemKey: item.itemKey,
      sourceItemId: item.sourceItemId ?? null,
      fileOperationId: item.fileOperationId ?? null,
      operation: item.operation,
      path: item.path,
      newPath: item.newPath ?? null,
      recoveryOrder: idx,
      dependsOn: item.dependsOn ?? [],
      originalExists: item.originalExists,
      originalFingerprint: item.originalFingerprint,
      expectedCurrentFp: item.expectedCurrentFingerprint,
      currentFingerprint,
      expectedRestoreFp: detected.expectedRestoreFingerprint,
      snapshotAvailable: item.snapshotAvailable,
      snapshotTruncated: Boolean(item.snapshotTruncated),
      snapshotContent:
        source === "CREATED" ? (item.snapshotContent ?? null) : null,
      riskLevel,
      conflicts: itemConflicts,
      initialStatus: hasBlocking ? "conflict" : "planned",
    });

    steps.push({
      order: idx,
      itemKey: item.itemKey,
      operation: item.operation,
      path: item.path,
      newPath: item.newPath ?? null,
      action: describeRecoveryAction(item.operation, item.path, item.newPath ?? null),
      riskLevel,
      dependsOn: item.dependsOn ?? [],
      hasConflict: hasBlocking,
      snapshotAvailable: item.snapshotAvailable,
    });
  }

  const hasBlockingConflicts = allConflicts.some((c) => c.severity === "blocking");
  const isPartialRecovery =
    Boolean(input.isPartialRecovery) ||
    (recoverableFiles > 0 && conflictedFiles > 0);

  const overallRisk = classifyPlanRisk({
    itemRisks: plannedItems.map((i) => i.riskLevel),
    isPartialRecovery,
    hasBlockingConflicts,
    adapterUnsupported: !adapterSupported,
  });

  const approvalLevel = requiredApprovalForRisk(overallRisk);

  if (!adapterSupported) {
    risks.push(adapterNote);
  }
  if (hasBlockingConflicts) {
    risks.push(
      `${conflictedFiles} file(s) have blocking conflicts and will NOT be overwritten automatically.`
    );
  }
  if (isPartialRecovery) {
    risks.push(
      "Only a subset of files can be safely recovered; final status will be partially_recovered unless conflicts are explicitly resolved."
    );
  }
  if (plannedItems.some((i) => i.operation === "rename" || i.operation === "rename_directory")) {
    risks.push("Rename operations require both original and destination paths to remain unchanged until execution.");
  }
  if (plannedItems.some((i) => i.operation === "create_directory")) {
    risks.push("Directory removal only proceeds when the directory is empty.");
  }
  if (plannedItems.length > 1) {
    risks.push("Multi-file recovery executes sequentially in dependency-safe order and is not globally atomic.");
  }

  const expectedVerification: RecoveryExpectedVerificationDTO[] = [
    {
      kind: "rescan_files",
      description: "Re-scan affected files and verify post-recovery fingerprints.",
      required: true,
    },
    {
      kind: "recalculate_impact",
      description: "Recalculate project impact for recovered files where intelligence data exists.",
      required: false,
    },
    {
      kind: "verification_run",
      description: "Run relevant Stage 10.5 project verification checks after recovery.",
      required: true,
    },
  ];

  if (input.hasBaselineVerification) {
    expectedVerification.push({
      kind: "baseline_compare",
      description: "Compare post-recovery verification results against the previous baseline run.",
      required: true,
    });
  }

  const plan: RecoveryPlanDTO = {
    recoveryId,
    projectId,
    source,
    targetType,
    targetId,
    changeSetId: input.changeSetId ?? null,
    executionId: input.executionId ?? null,
    verificationRunId: input.verificationRunId ?? null,
    reason,
    isGlobalAtomic: false,
    adapterSupported,
    adapterNote,
    riskLevel: overallRisk,
    approvalLevel,
    risks,
    conflicts: allConflicts,
    steps,
    expectedVerification,
    dependencyOrder: fullOrder,
    totalFiles: plannedItems.length,
    recoverableFiles,
    conflictedFiles,
    blockedFiles,
    generatedAt: new Date().toISOString(),
  };

  return { plan, plannedItems };
}
