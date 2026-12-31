import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  EXECUTION_STATUS_META,
  PLAN_STATUS_HUMAN_META,
  TASK_STATUS_META,
  VERIFICATION_STATUS_META,
  formatActivityMessage,
  resolveWorkflowEmptyState,
} from "../src/lib/agent/engine/status-presentation.ts";
import { approveAndRunPlan } from "../src/lib/agent/engine/approve-and-run-client.ts";

function mockJsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("Prisma client cache guard includes all Stage 7 and Stage 8 models", () => {
  const prismaSource = fs.readFileSync(
    path.resolve("src/lib/prisma.ts"),
    "utf8"
  );
  for (const delegate of [
    "previewServer",
    "agentExecution",
    "agentExecutionTask",
    "agentToolCall",
    "agentVerification",
    "agentExecutionEvent",
    "agentExecutionApproval",
  ]) {
    assert.ok(
      prismaSource.includes(`"${delegate}" in client`),
      `hasCurrentModels in src/lib/prisma.ts must check "${delegate}"`
    );
  }
});

test("Executions POST route supports autoStartAfterApproval", () => {
  const routeSource = fs.readFileSync(
    path.resolve("src/app/api/projects/[projectId]/agent/executions/route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("autoStartAfterApproval"));
  assert.ok(routeSource.includes("startAgentExecutionLoop"));
});

test("Human-language status mappings cover all internal statuses", () => {
  assert.equal(EXECUTION_STATUS_META.pending.label, "Waiting to start");
  assert.equal(EXECUTION_STATUS_META.planning.label, "Understanding your request");
  assert.equal(
    EXECUTION_STATUS_META.awaiting_approval.label,
    "Waiting for your approval"
  );
  assert.equal(EXECUTION_STATUS_META.approved.label, "Approved");
  assert.equal(EXECUTION_STATUS_META.running.label, "Making changes");
  assert.equal(EXECUTION_STATUS_META.paused.label, "Paused");
  assert.equal(EXECUTION_STATUS_META.recovering.label, "Fixing an issue");
  assert.equal(EXECUTION_STATUS_META.completed.label, "Successfully completed");
  assert.equal(
    EXECUTION_STATUS_META.partially_completed.label,
    "Partially completed"
  );
  assert.equal(EXECUTION_STATUS_META.failed.label, "Something went wrong");
  assert.equal(EXECUTION_STATUS_META.cancelled.label, "Cancelled");

  assert.equal(TASK_STATUS_META.blocked.label, "Waiting for another task");
  assert.equal(TASK_STATUS_META.running.label, "In progress");
  assert.equal(TASK_STATUS_META.completed.label, "Completed");
  assert.equal(TASK_STATUS_META.failed.label, "Failed");

  assert.equal(VERIFICATION_STATUS_META.passed.label, "Passed");
  assert.equal(VERIFICATION_STATUS_META.failed.label, "Failed");
  assert.equal(VERIFICATION_STATUS_META.not_available.label, "Not available");
  assert.equal(VERIFICATION_STATUS_META.skipped.label, "Skipped");

  assert.equal(
    PLAN_STATUS_HUMAN_META.awaiting_review.label,
    "Waiting for your approval"
  );
  assert.equal(PLAN_STATUS_HUMAN_META.approved.label, "Approved");
});

test("Activity messages are derived strictly from real execution events", () => {
  assert.equal(
    formatActivityMessage({
      id: "1",
      executionId: "e1",
      seq: 1,
      type: "tool.started",
      taskId: "t1",
      payload: { toolName: "read_file", affectedFiles: ["src/index.ts"] },
      createdAt: new Date().toISOString(),
    }),
    "Reading src/index.ts"
  );
  assert.equal(
    formatActivityMessage({
      id: "2",
      executionId: "e1",
      seq: 2,
      type: "tool.started",
      taskId: "t1",
      payload: { toolName: "edit_file", affectedFiles: ["src/index.ts"] },
      createdAt: new Date().toISOString(),
    }),
    "Updating src/index.ts"
  );
  assert.equal(
    formatActivityMessage({
      id: "3",
      executionId: "e1",
      seq: 3,
      type: "verification.completed",
      taskId: "t1",
      payload: { status: "passed", command: "npm test" },
      createdAt: new Date().toISOString(),
    }),
    "Verification passed (npm test)"
  );
});

test("Context-aware empty states reflect actual plan and execution state", () => {
  assert.equal(
    resolveWorkflowEmptyState({ plans: [], executions: [] }).kind,
    "no_plan"
  );
  assert.equal(
    resolveWorkflowEmptyState({
      plans: [{ id: "p1", status: "awaiting_review", title: "Health endpoint" }],
      executions: [],
    }).kind,
    "awaiting_approval"
  );
  const ready = resolveWorkflowEmptyState({
    plans: [{ id: "p2", status: "approved", title: "Health endpoint" }],
    executions: [],
  });
  assert.equal(ready.kind, "approved_ready");
  assert.equal(ready.actionLabel, "Start Execution");

  assert.equal(
    resolveWorkflowEmptyState({
      plans: [{ id: "p2", status: "approved" }],
      executions: [{ id: "e1", planId: "p2", status: "running" }],
    }).kind,
    "has_execution"
  );
});

test("approveAndRunPlan approves awaiting_review plan then auto-starts execution", async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(init.body) : null });
    if (url.endsWith("/approve")) {
      return mockJsonResponse({
        plan: { id: "plan-1", status: "approved", version: 3 },
      });
    }
    if (url.endsWith("/agent/executions")) {
      return mockJsonResponse(
        {
          execution: { id: "exec-1", planId: "plan-1", status: "running" },
          started: true,
        },
        201
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await approveAndRunPlan({
    projectId: "proj-1",
    plan: { id: "plan-1", status: "awaiting_review", version: 2 },
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].body, { expectedVersion: 2, confirmApproval: true });
  assert.deepEqual(calls[1].body, {
    planId: "plan-1",
    autoStartAfterApproval: true,
  });
  assert.equal(result.execution.id, "exec-1");
  assert.equal(result.started, true);
});

test("approveAndRunPlan skips approval when plan is already approved", async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    return mockJsonResponse(
      {
        execution: { id: "exec-2", planId: "plan-2", status: "running" },
        started: true,
      },
      201
    );
  };

  const result = await approveAndRunPlan({
    projectId: "proj-1",
    plan: { id: "plan-2", status: "approved", version: 3 },
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].endsWith("/agent/executions"));
});

test("approveAndRunPlan reuses existing execution on 409 DUPLICATE_EXECUTION", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/agent/executions")) {
      return mockJsonResponse(
        {
          error: "An active execution already exists for this plan (running).",
          code: "DUPLICATE_EXECUTION",
          details: { existingExecutionId: "exec-existing" },
        },
        409
      );
    }
    if (url.endsWith("/agent/executions/exec-existing")) {
      return mockJsonResponse({
        execution: {
          id: "exec-existing",
          planId: "plan-3",
          status: "running",
        },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await approveAndRunPlan({
    projectId: "proj-1",
    plan: { id: "plan-3", status: "approved", version: 3 },
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, true);
  assert.equal(result.reusedExisting, true);
  assert.equal(result.execution.id, "exec-existing");
});

test("approveAndRunPlan preserves approved plan when execution startup fails", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/approve")) {
      return mockJsonResponse({
        plan: { id: "plan-4", status: "approved", version: 3 },
      });
    }
    if (url.endsWith("/agent/executions")) {
      return mockJsonResponse(
        { error: "Temporary failure", code: "INTERNAL_ERROR" },
        500
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const result = await approveAndRunPlan({
    projectId: "proj-1",
    plan: { id: "plan-4", status: "awaiting_review", version: 2 },
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, false);
  assert.equal(result.phase, "execution");
  assert.equal(result.error, "Plan approved, but execution could not start.");
  assert.equal(result.approvedPlan?.status, "approved");
});

test("approveAndRunPlan blocks execution when approval fails (stale revision)", async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(url);
    return mockJsonResponse(
      { error: "Plan version conflict.", code: "VERSION_CONFLICT" },
      409
    );
  };

  const result = await approveAndRunPlan({
    projectId: "proj-1",
    plan: { id: "plan-5", status: "awaiting_review", version: 1 },
    fetchImpl: mockFetch,
  });

  assert.equal(result.ok, false);
  assert.equal(result.phase, "approval");
  assert.equal(calls.length, 1);
});

test("approveAndRunPlan deduplicates rapid concurrent clicks", async () => {
  let execCalls = 0;
  const mockFetch = async () => {
    execCalls += 1;
    await new Promise((r) => setTimeout(r, 25));
    return mockJsonResponse(
      {
        execution: { id: "exec-single", planId: "plan-6", status: "running" },
        started: true,
      },
      201
    );
  };

  const [r1, r2, r3] = await Promise.all([
    approveAndRunPlan({
      projectId: "proj-1",
      plan: { id: "plan-6", status: "approved", version: 1 },
      fetchImpl: mockFetch,
    }),
    approveAndRunPlan({
      projectId: "proj-1",
      plan: { id: "plan-6", status: "approved", version: 1 },
      fetchImpl: mockFetch,
    }),
    approveAndRunPlan({
      projectId: "proj-1",
      plan: { id: "plan-6", status: "approved", version: 1 },
      fetchImpl: mockFetch,
    }),
  ]);

  assert.equal(execCalls, 1);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, true);
});
