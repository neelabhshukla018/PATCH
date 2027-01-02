import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function listRouteFiles(dirRel) {
  const fullDir = path.join(ROOT, dirRel);
  const results = [];
  if (!fs.existsSync(fullDir)) return results;
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const childRel = path.join(dirRel, entry.name);
    if (entry.isDirectory()) {
      results.push(...listRouteFiles(childRel));
    } else if (entry.name === "route.ts") {
      results.push(childRel);
    }
  }
  return results;
}

test("Category C — API security: every project, GitHub, and onboarding route enforces authentication", () => {
  const routes = [
    ...listRouteFiles("src/app/api/projects"),
    ...listRouteFiles("src/app/api/github"),
    ...listRouteFiles("src/app/api/onboarding"),
  ];
  assert.ok(routes.length >= 90, `Expected >= 90 routes, found ${routes.length}`);

  const authPattern =
    /getServerSession|requireAuthorized|requireOwned|resolveAuthorized|requireProject|requireSession|requireAuth/;
  const unprotected = [];
  for (const route of routes) {
    const src = readRepoFile(route);
    if (!authPattern.test(src)) {
      unprotected.push(route);
    }
  }
  assert.deepEqual(
    unprotected,
    [],
    `Found routes missing explicit authentication guard: ${unprotected.join(", ")}`
  );
});

test("Category E — SSE reliability: execution events route subscribes before DB replay and deduplicates by seq", () => {
  const src = readRepoFile(
    "src/app/api/projects/[projectId]/agent/executions/[executionId]/events/route.ts"
  );
  const subIdx = src.indexOf("subscribeExecutionEvents(");
  const replayIdx = src.indexOf("listExecutionEventsAfter(");
  assert.ok(subIdx !== -1, "Missing subscribeExecutionEvents call");
  assert.ok(replayIdx !== -1, "Missing listExecutionEventsAfter call");
  assert.ok(
    subIdx < replayIdx,
    "subscribeExecutionEvents must register before listExecutionEventsAfter to avoid dropping live events during replay"
  );
  assert.ok(
    src.includes("seenSeqs.has(payload.seq)"),
    "Must deduplicate events by sequence number"
  );
  assert.ok(
    src.includes("buffered.sort((a, b) => a.seq - b.seq)"),
    "Buffered live events during replay must be flushed in sequence order"
  );
});

test("Category E — SSE reliability: verification panel uses primitive deps to prevent reconnect churn", () => {
  const src = readRepoFile("src/components/workspace/verification-panel.tsx");
  assert.ok(
    src.includes("[activeRunId, activeRunStatus, projectId, loadDetail, loadRuns]"),
    "Verification SSE effect should depend on primitive activeRunId/activeRunStatus rather than the whole detail object"
  );
  assert.ok(
    !src.includes("planApproved"),
    "Verification panel must not send client-side planApproved flags"
  );
});

test("Category B — Adapter boundaries: GITHUB read-only, LOCAL browser-only, CREATED virtual storage", () => {
  const ghAdapter = readRepoFile(
    "src/lib/agent/tools/adapters/github-file-operations.ts"
  );
  assert.ok(ghAdapter.includes("createFiles: false"), "GitHub must forbid createFiles");
  assert.ok(ghAdapter.includes("editFiles: false"), "GitHub must forbid editFiles");
  assert.ok(ghAdapter.includes("deleteFiles: false"), "GitHub must forbid deleteFiles");
  assert.ok(ghAdapter.includes("renameFiles: false"), "GitHub must forbid renameFiles");
  assert.ok(
    ghAdapter.includes("rollbackSupported: false"),
    "GitHub must forbid rollbackSupported"
  );
  assert.ok(
    ghAdapter.includes("WRITE_NOT_SUPPORTED"),
    "GitHub adapter must explicitly reject writes with WRITE_NOT_SUPPORTED"
  );

  const localAdapter = readRepoFile(
    "src/lib/projects/adapters/local-project.adapter.ts"
  );
  assert.ok(
    localAdapter.includes("LOCAL_REFRESH_BROWSER_ONLY"),
    "Local server adapter must reject server-side refresh honestly"
  );
  assert.ok(
    localAdapter.includes("createEmptyCapabilities()"),
    "Local server capabilities must remain empty (browser-handle only)"
  );

  const createdAdapter = readRepoFile(
    "src/lib/projects/adapters/created-project.adapter.ts"
  );
  assert.ok(
    createdAdapter.includes('environment: "database-virtual"'),
    "Created adapter must identify database-virtual environment"
  );
});

test("Category B — Security policy: command policy blocks shells, privilege escalation, and network tools; path validator blocks traversal", async () => {
  const cmdPolicy = readRepoFile("src/lib/agent/execution/command-policy.ts");
  for (const blocked of [
    '"sh"',
    '"bash"',
    '"powershell"',
    '"cmd"',
    '"sudo"',
    '"rm"',
    '"curl"',
    '"wget"',
    '"ssh"',
    '"kill"',
  ]) {
    assert.ok(
      cmdPolicy.includes(blocked),
      `command-policy.ts must block executable ${blocked}`
    );
  }

  const pathValidator = readRepoFile("src/lib/agent/tools/security/path-validator.ts");
  assert.ok(
    pathValidator.includes('segment === ".."'),
    "path-validator.ts must reject '..' traversal segments"
  );
  assert.ok(
    pathValidator.includes("[\\x00-\\x1f\\x7f]"),
    "path-validator.ts must reject control characters and null bytes"
  );
});

test("Category B — End-to-end report export route matches authoritative report and disables caching", () => {
  const exportRoute = readRepoFile(
    "src/app/api/projects/[projectId]/engineering-review/[reportId]/export/route.ts"
  );
  assert.ok(
    exportRoute.includes("checkFreshness: true"),
    "Export route must check report freshness before exporting"
  );
  assert.ok(
    exportRoute.includes("exportReportAsMarkdown(report)"),
    "Export route must export Markdown directly from authoritative report"
  );
  assert.ok(
    exportRoute.includes("exportReportAsJSON(report)"),
    "Export route must export JSON directly from authoritative report"
  );
  assert.ok(
    exportRoute.includes('"Cache-Control": "no-store"'),
    "Export route must disable caching"
  );
});

test("Category B — Prisma schema integrity: core workflow models enforce uniqueness and project scoping", () => {
  const schema = readRepoFile("prisma/schema.prisma");
  assert.ok(schema.includes("@@unique([projectId, path])"), "ProjectFile unique per project");
  assert.ok(schema.includes("@@unique([executionId, seq])"), "AgentExecutionEvent seq unique");
  assert.ok(schema.includes("@@unique([recoveryRunId, seq])"), "RecoveryEvent seq unique");
  assert.ok(
    schema.includes("@@unique([projectId, scopeKey, version])"),
    "EngineeringReport versioned uniquely per project and scopeKey"
  );
  assert.ok(
    schema.includes("@@unique([runId, checkKey])"),
    "VerificationCheckResult unique per run"
  );
  assert.ok(
    schema.includes("@@unique([changeSetId, itemKey])"),
    "ChangeSetItem unique per changeSet"
  );
});

test("Category C — Approval integrity: client planApproved boolean is completely absent from verification schemas and routes", () => {
  const files = [
    "src/lib/agent/verification/verification-schema.ts",
    "src/app/api/projects/[projectId]/verification/route.ts",
    "src/app/api/projects/[projectId]/verification/[runId]/start/route.ts",
    "src/components/workspace/verification-panel.tsx",
  ];
  for (const file of files) {
    const src = readRepoFile(file);
    assert.ok(
      !src.includes("planApproved"),
      `${file} must not accept or forward untrusted client planApproved`
    );
  }
});
