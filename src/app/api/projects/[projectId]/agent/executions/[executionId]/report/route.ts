import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOwnedAgentExecution } from "@/lib/agent/engine/execution-manager";
import {
  handleEngineRouteError,
  requireAuthorizedEngineRequest,
} from "@/lib/agent/engine/route-helpers";
import { getLatestProjectIntelligence } from "@/lib/codebase/scan-service";
import { buildStage9DevelopmentReport } from "@/lib/agent/intelligence/final-report";
import { buildRecoveryBrief } from "@/lib/agent/intelligence/execution-checkpoints";
import { buildChangeAwareTestPlan } from "@/lib/agent/intelligence/change-aware-verifier";

interface RouteContext {
  params: Promise<{ projectId: string; executionId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAuthorizedEngineRequest(context);
  if (!auth.ok) return auth.response;

  try {
    const execution = await getOwnedAgentExecution(
      auth.userId,
      auth.projectId,
      auth.executionId!
    );

    const [latestScan, fileOps] = await Promise.all([
      getLatestProjectIntelligence(auth.userId, auth.projectId),
      prisma.fileOperationRecord.findMany({
        where: {
          userId: auth.userId,
          projectId: auth.projectId,
          ...(execution.planId ? { planId: execution.planId } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          operation: true,
          status: true,
          path: true,
          canRollback: true,
          summary: true,
          createdAt: true,
        },
      }),
    ]);

    const filesCreated = Array.from(
      new Set(
        fileOps
          .filter((op) => op.operation === "CREATE_FILE" && op.status === "APPLIED")
          .map((op) => op.path)
      )
    ).sort();
    const filesModified = Array.from(
      new Set(
        fileOps
          .filter((op) => op.operation === "EDIT_FILE" && op.status === "APPLIED")
          .map((op) => op.path)
      )
    ).sort();
    const filesDeleted = Array.from(
      new Set(
        fileOps
          .filter((op) => op.operation === "DELETE_FILE" && op.status === "APPLIED")
          .map((op) => op.path)
      )
    ).sort();

    const remainingIssues = execution.tasks
      .filter((t) => t.status === "failed" || t.status === "blocked")
      .map((t) => `${t.taskKey} (${t.status}): ${t.errorMessage ?? "Did not complete."}`);

    const report = buildStage9DevelopmentReport({
      request: execution.request,
      executionStatus: execution.status,
      tasks: execution.tasks,
      filesCreated,
      filesModified,
      filesDeleted,
      verifications: execution.verifications.map((v) => ({
        status: v.status,
        command: v.command,
      })),
      remainingIssues,
    });

    const rollbackAvailable = fileOps.some((op) => op.canRollback);
    const recoveryBrief = buildRecoveryBrief(execution, { rollbackAvailable });
    const changedFiles = Array.from(
      new Set([...filesCreated, ...filesModified, ...filesDeleted])
    );
    const testPlan = buildChangeAwareTestPlan({
      intelligence: latestScan?.intelligence ?? null,
      changedFiles,
    });

    return NextResponse.json({
      report,
      recoveryBrief,
      testPlan,
      rollbackAvailable,
      fileOperations: fileOps.slice(0, 50),
    });
  } catch (error) {
    return handleEngineRouteError("report", error);
  }
}
