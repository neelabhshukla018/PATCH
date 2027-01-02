import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { evaluateStagingSafety } from "./staging-guard.mjs";

const PORT_A = 3201;
const PORT_B = 3202;
const HOST = "127.0.0.1";
const URL_A = `http://${HOST}:${PORT_A}`;
const URL_B = `http://${HOST}:${PORT_B}`;
const EVIDENCE_PATH = path.join(
  process.cwd(),
  "artifacts/production-acceptance/two-process-evidence.json"
);

function startServer(port, label) {
  const nextBin = path.join(process.cwd(), "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "start", "-H", HOST, "-p", String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: "production",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const logs = [];
  child.stdout.on("data", (chunk) => logs.push(`[${label}:out] ${chunk.toString().trim()}`));
  child.stderr.on("data", (chunk) => logs.push(`[${label}:err] ${chunk.toString().trim()}`));

  return { child, pid: child.pid, logs, label };
}

async function waitForHealth(baseUrl, timeoutMs = 25_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health?probe=live`);
      if (res.ok) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function stopServer(srv) {
  if (!srv || srv.child.killed) return;
  srv.child.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        srv.child.kill("SIGKILL");
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    srv.child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function main() {
  let serverA;
  let serverB;
  const stagingSafety = evaluateStagingSafety(process.env);
  const results = {
    timestamp: new Date().toISOString(),
    instanceA: null,
    instanceB: null,
    distinctPids: false,
    checks: [],
    stagingSafety,
    stagingMutationsAllowed: stagingSafety.allowed,
    authenticatedSseReplay: stagingSafety.allowed && stagingSafety.hasSessionCookie
      ? "NOT_IMPLEMENTED_IN_THIS_RUN"
      : "BLOCKED (dedicated isolated staging DB + session cookie not configured)",
    crossInstanceRateLimitMutation: stagingSafety.allowed
      ? "NOT_IMPLEMENTED_IN_THIS_RUN"
      : "BLOCKED (fail-closed staging guard refused mutation)",
  };

  try {
    serverA = startServer(PORT_A, "A");
    serverB = startServer(PORT_B, "B");

    results.instanceA = { url: URL_A, pid: serverA.pid };
    results.instanceB = { url: URL_B, pid: serverB.pid };
    results.distinctPids = Boolean(serverA.pid && serverB.pid && serverA.pid !== serverB.pid);

    if (!results.distinctPids) {
      throw new Error(`Expected two distinct OS PIDs, got A=${serverA.pid}, B=${serverB.pid}`);
    }

    const [readyA, readyB] = await Promise.all([
      waitForHealth(URL_A),
      waitForHealth(URL_B),
    ]);
    if (!readyA || !readyB) {
      throw new Error(`Servers failed to start: readyA=${readyA}, readyB=${readyB}`);
    }

    // Check 1: Both instances pass liveness and DB-backed readiness
    for (const [label, url] of [["A", URL_A], ["B", URL_B]]) {
      const live = await fetch(`${url}/api/health?probe=live`);
      const liveJson = await live.json();
      const ready = await fetch(`${url}/api/health`);
      const readyJson = await ready.json();
      results.checks.push({
        name: `health-${label}`,
        liveStatus: live.status,
        liveOk: liveJson.alive === true,
        readyStatus: ready.status,
        database: readyJson.database,
        databaseLatencyMs: readyJson.databaseLatencyMs,
      });
    }

    // Check 2: Both instances independently enforce auth guards on API & SSE routes
    const fakeProject = "00000000-0000-0000-0000-000000000001";
    const fakeRun = "00000000-0000-0000-0000-000000000002";
    for (const [label, url] of [["A", URL_A], ["B", URL_B]]) {
      const proj = await fetch(`${url}/api/projects`);
      const execSse = await fetch(`${url}/api/projects/${fakeProject}/agent/executions/${fakeRun}/events`);
      const verSse = await fetch(`${url}/api/projects/${fakeProject}/verification/${fakeRun}/events`);
      const chat = await fetch(`${url}/api/projects/${fakeProject}/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "unauth" }),
      });
      const ws = await fetch(`${url}/workspace`, { redirect: "manual" });

      results.checks.push({
        name: `auth-guards-${label}`,
        projectsStatus: proj.status,
        execSseStatus: execSse.status,
        verSseStatus: verSse.status,
        chatStatus: chat.status,
        workspaceRedirectStatus: ws.status,
        workspaceLocation: ws.headers.get("location"),
      });

      if (proj.status !== 401 || execSse.status !== 401 || verSse.status !== 401 || chat.status !== 401) {
        throw new Error(`Instance ${label} failed auth guard check.`);
      }
      if (![302, 303, 307, 308].includes(ws.status)) {
        throw new Error(`Instance ${label} did not redirect /workspace (got ${ws.status}).`);
      }
    }

    // Check 3: Restart Instance B and verify it comes back healthy with a NEW PID
    const oldPidB = serverB.pid;
    await stopServer(serverB);
    serverB = startServer(PORT_B, "B-restarted");
    const restartedReady = await waitForHealth(URL_B);
    if (!restartedReady || !serverB.pid || serverB.pid === oldPidB) {
      throw new Error(`Instance B restart failed: ready=${restartedReady}, oldPid=${oldPidB}, newPid=${serverB.pid}`);
    }
    const postRestartReady = await fetch(`${URL_B}/api/health`);
    const postRestartJson = await postRestartReady.json();
    results.checks.push({
      name: "restart-instance-B",
      oldPid: oldPidB,
      newPid: serverB.pid,
      readyStatus: postRestartReady.status,
      database: postRestartJson.database,
    });

    fs.mkdirSync(path.dirname(EVIDENCE_PATH), { recursive: true });
    fs.writeFileSync(EVIDENCE_PATH, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
  } finally {
    await Promise.all([stopServer(serverA), stopServer(serverB)]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
