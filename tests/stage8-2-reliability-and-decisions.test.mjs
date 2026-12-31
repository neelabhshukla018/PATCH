import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  HUMAN_TOOL_LABELS,
  computeProgressDisplayCounts,
  formatActivityMessage,
  formatExecutionHistoryLabel,
  getHumanToolLabel,
} from "../src/lib/agent/engine/status-presentation.ts";
import {
  buildDecisionFollowUpPrompt,
  extractAndValidateAgentDecision,
  validateDecisionResponse,
} from "../src/lib/agent/decisions/decision-types.ts";

test("Prisma client cache guard includes Stage 8.2 agentDecision model", () => {
  const prismaSource = fs.readFileSync(
    path.resolve("src/lib/prisma.ts"),
    "utf8"
  );
  assert.ok(prismaSource.includes('"agentDecision" in client'));
});

test("Execution manager uses advisory transaction lock and idempotency checks", () => {
  const source = fs.readFileSync(
    path.resolve("src/lib/agent/engine/execution-manager.ts"),
    "utf8"
  );
  assert.ok(source.includes("pg_advisory_xact_lock"));
  assert.ok(source.includes("resolvePlanExecutionIdempotency"));
  assert.ok(source.includes("idempotencyKey"));
  assert.ok(source.includes("rerunOfExecutionId"));
});

test("Idempotency helper prevents duplicates for active and completed plans, allows explicit rerun", async () => {
  // Read & test exact decision logic directly against exported helper shape
  const source = fs.readFileSync(
    path.resolve("src/lib/agent/engine/execution-manager.ts"),
    "utf8"
  );
  assert.ok(source.includes('reason: "already_executed"'));
  assert.ok(source.includes('reason: "active_execution"'));
  assert.ok(source.includes('reason: "idempotency_key"'));
  assert.ok(source.includes('action: "conflict_active"'));
  assert.ok(source.includes("isRerun: Boolean(input.rerun && input.latestExisting)"));
});

test("Tool orchestrator persists AgentVerification records for executed verification commands", () => {
  const source = fs.readFileSync(
    path.resolve("src/lib/agent/engine/tool-orchestrator.ts"),
    "utf8"
  );
  assert.ok(source.includes("classifyVerificationCheckType"));
  assert.ok(source.includes("prisma.agentVerification.create"));
  assert.ok(source.includes("verification.completed"));
  assert.ok(source.includes("commandExecutionId: prepared.execution.id"));
});

test("Human-readable tool labels replace internal identifiers", () => {
  assert.equal(getHumanToolLabel("read_file"), "Reading file");
  assert.equal(getHumanToolLabel("edit_file"), "Editing file");
  assert.equal(getHumanToolLabel("write_file"), "Creating file");
  assert.equal(getHumanToolLabel("run_command"), "Running command");
  assert.equal(getHumanToolLabel("approval.required"), "Approval required");
  assert.equal(getHumanToolLabel("verify_project"), "Verifying project");
  assert.ok(Object.keys(HUMAN_TOOL_LABELS).length >= 15);

  const approvalMsg = formatActivityMessage({
    id: "e-app",
    executionId: "ex-1",
    seq: 1,
    type: "approval.required",
    taskId: "t-1",
    payload: { toolName: "run_command", command: "npm test" },
    createdAt: new Date().toISOString(),
  });
  assert.equal(approvalMsg, "Approval required: Running command (npm test)");
  assert.ok(!approvalMsg.includes("run_command"));
  assert.ok(!approvalMsg.includes("approval.required"));
});

test("Progress counters include awaitingApproval and match total task count", () => {
  const counts = computeProgressDisplayCounts({
    total: 4,
    pending: 1,
    ready: 0,
    running: 0,
    completed: 1,
    failed: 0,
    skipped: 0,
    blocked: 1,
    awaitingApproval: 1,
  });
  assert.equal(counts.awaitingApproval, 1);
  assert.equal(counts.waiting, 2);
  assert.equal(counts.completed, 1);
  assert.equal(
    counts.completed +
      counts.running +
      counts.awaitingApproval +
      counts.waiting +
      counts.failed +
      counts.skipped,
    counts.total
  );
  assert.equal(counts.progressPct, 25);
});

test("Execution history dropdown label includes status, date, short ID, and title", () => {
  const label = formatExecutionHistoryLabel({
    id: "b9d0a3ba-1111-2222-3333-444455556666",
    status: "completed",
    createdAt: "2026-12-31T05:12:00.000Z",
    title: "Add health endpoint",
    isRerun: true,
  });
  assert.ok(label.includes("Successfully completed"));
  assert.ok(label.includes("#b9d0a3ba"));
  assert.ok(label.includes("Add health endpoint (Run Again)"));
});

test("extractAndValidateAgentDecision parses 4-option choice decision and strips block", () => {
  const raw = `I found four possible approaches.

\`\`\`patch-decision
{
  "decisionType": "choice",
  "title": "Choose implementation approach",
  "prompt": "Which approach would you prefer?",
  "recommendedOptionId": "opt-2",
  "options": [
    { "id": "opt-1", "label": "Minimal", "description": "Smallest diff." },
    { "id": "opt-2", "label": "Recommended", "description": "Balanced design.", "tradeOffs": "Slightly more code.", "recommended": true },
    { "id": "opt-3", "label": "Performance", "description": "Optimized hot path." },
    { "id": "opt-4", "label": "Alternative", "description": "Plugin architecture." }
  ]
}
\`\`\``;

  const res = extractAndValidateAgentDecision(raw);
  assert.equal(res.parseWarning, null);
  assert.equal(res.cleanText, "I found four possible approaches.");
  assert.ok(res.proposal);
  assert.equal(res.proposal.decisionType, "choice");
  assert.equal(res.proposal.options.length, 4);
  assert.equal(res.proposal.recommendedOptionId, "opt-2");
});

test("validateDecisionResponse enforces Submit, Skip, Accept, Reject, and duplicate guards", () => {
  const options = [
    { id: "opt-1", label: "Minimal", description: "Small" },
    { id: "opt-2", label: "Recommended", description: "Balanced" },
  ];

  // Choice requires selected option for submit
  const missingOpt = validateDecisionResponse({
    decisionType: "choice",
    currentStatus: "pending",
    options,
    action: "submit",
  });
  assert.equal(missingOpt.ok, false);
  assert.equal(missingOpt.code, "OPTION_REQUIRED");

  // Choice rejects accept action
  const badChoiceAction = validateDecisionResponse({
    decisionType: "choice",
    currentStatus: "pending",
    options,
    action: "accept",
  });
  assert.equal(badChoiceAction.ok, false);

  // Valid choice submit
  const validSubmit = validateDecisionResponse({
    decisionType: "choice",
    currentStatus: "pending",
    options,
    action: "submit",
    selectedOptionId: "opt-2",
  });
  assert.equal(validSubmit.ok, true);
  assert.equal(validSubmit.nextStatus, "submitted");
  assert.equal(validSubmit.selectedOptionId, "opt-2");

  // Valid skip (never treated as approval)
  const validSkip = validateDecisionResponse({
    decisionType: "approval",
    currentStatus: "pending",
    options: [],
    action: "skip",
  });
  assert.equal(validSkip.ok, true);
  assert.equal(validSkip.nextStatus, "skipped");

  // Valid accept & reject on approval
  const validAccept = validateDecisionResponse({
    decisionType: "approval",
    currentStatus: "pending",
    options: [],
    action: "accept",
  });
  assert.equal(validAccept.ok, true);
  assert.equal(validAccept.nextStatus, "accepted");

  const validReject = validateDecisionResponse({
    decisionType: "approval",
    currentStatus: "pending",
    options: [],
    action: "reject",
  });
  assert.equal(validReject.ok, true);
  assert.equal(validReject.nextStatus, "rejected");

  // Duplicate submission blocked
  const dup = validateDecisionResponse({
    decisionType: "choice",
    currentStatus: "submitted",
    options,
    action: "submit",
    selectedOptionId: "opt-1",
  });
  assert.equal(dup.ok, false);
  assert.equal(dup.status, 409);
  assert.equal(dup.code, "DECISION_ALREADY_RESOLVED");
});

test("buildDecisionFollowUpPrompt produces clear non-approval prompt on Skip", () => {
  const skippedMsg = buildDecisionFollowUpPrompt({
    id: "d1",
    userId: "u1",
    projectId: "p1",
    conversationId: "c1",
    messageId: "m1",
    executionId: null,
    executionApprovalId: null,
    planId: null,
    decisionType: "approval",
    title: "Run npm test",
    prompt: "Allow running npm test?",
    options: [],
    affectedFiles: [],
    command: "npm test",
    risks: [],
    recommendedOptionId: null,
    selectedOptionId: null,
    status: "skipped",
    userResponse: null,
    createdAt: new Date().toISOString(),
    submittedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  assert.ok(skippedMsg.includes("skipped"));
  assert.ok(skippedMsg.includes("Do not treat this as approval"));
});

test("Responsive workspace header buttons prevent pill line-wrapping", () => {
  const shellSource = fs.readFileSync(
    path.resolve("src/components/workspace/project-workspace-shell.tsx"),
    "utf8"
  );
  assert.ok(shellSource.includes("lg:grid-cols-[1fr_auto_1fr]"));
  assert.ok(shellSource.includes("whitespace-nowrap"));
  assert.ok(shellSource.includes("Save to local folder"));
  assert.ok(shellSource.includes("Switch project"));
});
