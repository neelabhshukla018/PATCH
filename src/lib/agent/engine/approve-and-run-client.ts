import type { AgentExecutionDetailDTO } from "@/lib/agent/engine/execution-types";
import type { AgentTaskPlanDetailDTO } from "@/lib/agent/planning/task-types";

export interface ApproveAndRunParams {
  projectId: string;
  plan: Pick<AgentTaskPlanDetailDTO, "id" | "status" | "version">;
  rerun?: boolean;
  rerunOfExecutionId?: string;
  fetchImpl?: typeof fetch;
}

export type ApproveAndRunResult =
  | {
      ok: true;
      plan: AgentTaskPlanDetailDTO | null;
      execution: AgentExecutionDetailDTO;
      reusedExisting: boolean;
      started: boolean;
      startError?: string | null;
    }
  | {
      ok: false;
      phase: "approval" | "execution";
      approvedPlan: AgentTaskPlanDetailDTO | null;
      error: string;
      code?: string;
      details?: string;
      execution?: AgentExecutionDetailDTO | null;
    };

const inflightByPlan = new Map<string, Promise<ApproveAndRunResult>>();

async function executeApproveAndRun(
  params: ApproveAndRunParams
): Promise<ApproveAndRunResult> {
  const f = params.fetchImpl ?? fetch;
  let approvedPlan: AgentTaskPlanDetailDTO | null = null;

  // Step 1: Explicitly approve the plan revision if it is still awaiting review
  if (params.plan.status === "awaiting_review") {
    let approveRes: Response;
    try {
      approveRes = await f(
        `/api/projects/${params.projectId}/agent/plans/${params.plan.id}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedVersion: params.plan.version,
            confirmApproval: true,
          }),
        }
      );
    } catch (err) {
      return {
        ok: false,
        phase: "approval",
        approvedPlan: null,
        error: "Unable to reach PATCH to approve the plan.",
        details: err instanceof Error ? err.message : undefined,
      };
    }

    const approveData = (await approveRes.json().catch(() => null)) as {
      plan?: AgentTaskPlanDetailDTO;
      error?: string;
      code?: string;
    } | null;

    if (!approveRes.ok || !approveData?.plan) {
      return {
        ok: false,
        phase: "approval",
        approvedPlan: null,
        error: approveData?.error || "Unable to approve this plan revision.",
        code: approveData?.code,
        details: `HTTP ${approveRes.status}${approveData?.code ? ` (${approveData.code})` : ""}`,
      };
    }
    approvedPlan = approveData.plan;
  }

  // Step 2: Create and auto-start the execution using the existing Stage 8 engine
  let createRes: Response;
  try {
    createRes = await f(`/api/projects/${params.projectId}/agent/executions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: params.plan.id,
        autoStartAfterApproval: true,
        ...(params.rerun ? { rerun: true } : {}),
        ...(params.rerunOfExecutionId
          ? { rerunOfExecutionId: params.rerunOfExecutionId }
          : {}),
      }),
    });
  } catch (err) {
    return {
      ok: false,
      phase: "execution",
      approvedPlan,
      error: "Plan approved, but execution could not start.",
      details: err instanceof Error ? err.message : undefined,
    };
  }

  const createData = (await createRes.json().catch(() => null)) as {
    execution?: AgentExecutionDetailDTO;
    started?: boolean;
    deduplicated?: boolean;
    startError?: string;
    error?: string;
    code?: string;
    details?: { existingExecutionId?: string };
  } | null;

  // Duplicate execution safeguard: load and reuse the existing active execution
  if (
    createRes.status === 409 &&
    createData?.code === "DUPLICATE_EXECUTION" &&
    createData.details?.existingExecutionId
  ) {
    const existingId = createData.details.existingExecutionId;
    try {
      const existingRes = await f(
        `/api/projects/${params.projectId}/agent/executions/${existingId}`,
        { cache: "no-store" }
      );
      const existingData = (await existingRes.json().catch(() => null)) as {
        execution?: AgentExecutionDetailDTO;
      } | null;
      if (existingRes.ok && existingData?.execution) {
        return {
          ok: true,
          plan: approvedPlan,
          execution: existingData.execution,
          reusedExisting: true,
          started:
            existingData.execution.status === "running" ||
            existingData.execution.status === "recovering",
        };
      }
    } catch {
      // fall through to retryable error below
    }
  }

  if (!createRes.ok || !createData?.execution) {
    return {
      ok: false,
      phase: "execution",
      approvedPlan,
      error: "Plan approved, but execution could not start.",
      code: createData?.code,
      details: [
        `HTTP ${createRes.status}`,
        createData?.code,
        createData?.error,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }

  return {
    ok: true,
    plan: approvedPlan,
    execution: createData.execution,
    reusedExisting: Boolean(createData.deduplicated),
    started: Boolean(createData.started),
    startError: createData.startError ?? null,
  };
}

/**
 * Single-flight orchestrator for approving a plan and starting its execution.
 * Prevents duplicate API calls from rapid clicks on the same plan.
 */
export function approveAndRunPlan(
  params: ApproveAndRunParams
): Promise<ApproveAndRunResult> {
  const key = `${params.projectId}:${params.plan.id}`;
  const existing = inflightByPlan.get(key);
  if (existing) return existing;

  const promise = executeApproveAndRun(params).finally(() => {
    inflightByPlan.delete(key);
  });
  inflightByPlan.set(key, promise);
  return promise;
}
