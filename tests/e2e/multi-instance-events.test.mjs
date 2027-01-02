import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

test("execution SSE route implements multi-instance DB replay cursor with deduplication", () => {
  const src = read(
    "src/app/api/projects/[projectId]/agent/executions/[executionId]/events/route.ts"
  );

  // Subscribe before DB replay (race fix preserved)
  const subIdx = src.indexOf("subscribeExecutionEvents(");
  const replayIdx = src.indexOf("listExecutionEventsAfter(");
  assert.ok(subIdx > 0 && replayIdx > subIdx, "must subscribe before replay query");

  // Multi-instance DB polling cursor
  assert.match(src, /highestSeq/, "must track monotonic highestSeq cursor");
  assert.match(src, /timers\.poll\s*=\s*setInterval/, "must run DB poll cursor for cross-instance events");
  assert.match(src, /if \(closed \|\| polling\) return/, "must guard against overlapping DB polls");
  assert.match(src, /seenSeqs\.has\(payload\.seq\)/, "must deduplicate events by seq");
  assert.match(src, /X-Accel-Buffering": "no"/, "must disable proxy buffering for SSE");
  assert.match(src, /cleanup\(\)/, "must clean up timers and listeners on abort/close");
});

test("verification SSE route implements multi-instance DB polling fallback with deduplication", () => {
  const src = read(
    "src/app/api/projects/[projectId]/verification/[runId]/events/route.ts"
  );

  assert.match(src, /seenKeys\.has\(dedupeKey\)/, "must deduplicate verification events");
  assert.match(src, /emitFromRunSnapshot/, "must synthesize ordered events from persisted DB state");
  assert.match(src, /timers\.poll\s*=\s*setInterval/, "must poll DB for cross-instance verification updates");
  assert.match(src, /if \(closed \|\| polling\) return/, "must guard against overlapping DB polls");
  assert.match(src, /X-Accel-Buffering": "no"/, "must disable proxy buffering for SSE");
  assert.match(src, /cleanup\(\)/, "must clean up timers and listeners on abort/close");
});

test("health endpoint exposes liveness and DB-backed readiness without leaking secrets", () => {
  const src = read("src/app/api/health/route.ts");

  assert.match(src, /probe === "live"/, "must support fast liveness probe");
  assert.match(src, /SELECT 1/, "readiness probe must verify DB connectivity");
  assert.match(src, /status: ready \? 200 : 503/, "must return 503 when DB is unavailable");
  assert.match(src, /Cache-Control": "no-store"/, "must disable caching on health responses");
  assert.doesNotMatch(src, /DATABASE_URL|BETTER_AUTH_SECRET|API_KEY/, "must never expose secrets or env names");
});

test("simulated two-instance execution event stream delivers, replays, and deduplicates", () => {
  // Shared persistent event log (simulating Postgres AgentExecutionEvent)
  const dbEvents = [];
  let dbSeq = 0;

  // Instance 2 writes events to DB (no shared in-memory bus with Instance 1)
  function instance2Emit(type, payload = {}) {
    dbSeq += 1;
    const evt = { seq: dbSeq, type, payload };
    dbEvents.push(evt);
    return evt;
  }

  // Instance 1 subscriber with exact same cursor + seenSeqs algorithm as events/route.ts
  function createInstance1Client(afterSeq = 0) {
    let highestSeq = afterSeq;
    const seenSeqs = new Set();
    const received = [];

    function deliver(evt) {
      if (seenSeqs.has(evt.seq)) return false;
      seenSeqs.add(evt.seq);
      if (evt.seq > highestSeq) highestSeq = evt.seq;
      received.push(evt);
      return true;
    }

    function pollFromDb() {
      const batch = dbEvents
        .filter((e) => e.seq > highestSeq)
        .sort((a, b) => a.seq - b.seq);
      for (const evt of batch) deliver(evt);
    }

    return {
      received,
      deliver,
      pollFromDb,
      getLastSeq: () => highestSeq,
    };
  }

  // Client A connects to Instance 1 before execution starts
  const clientA = createInstance1Client(0);
  instance2Emit("execution.started", { step: 1 });
  instance2Emit("task.started", { taskKey: "t1" });
  clientA.pollFromDb();

  assert.equal(clientA.received.length, 2);
  assert.deepEqual(
    clientA.received.map((e) => e.seq),
    [1, 2]
  );

  // Simulate duplicate / out-of-order delivery attempt
  assert.equal(clientA.deliver({ seq: 2, type: "task.started", payload: {} }), false);
  assert.equal(clientA.received.length, 2);

  // Client A disconnects while Instance 2 emits additional events (restart/disconnect scenario)
  const lastSeen = clientA.getLastSeq();
  instance2Emit("task.completed", { taskKey: "t1" });
  instance2Emit("execution.completed", { status: "completed" });

  // Client A reconnects with Last-Event-ID / afterSeq
  const reconnectedA = createInstance1Client(lastSeen);
  reconnectedA.pollFromDb();

  assert.deepEqual(
    reconnectedA.received.map((e) => e.seq),
    [3, 4]
  );
  assert.deepEqual(
    reconnectedA.received.map((e) => e.type),
    ["task.completed", "execution.completed"]
  );
});

test("simulated two-instance verification snapshot polling delivers ordered unique transitions", () => {
  const seenKeys = new Set();
  const emitted = [];

  function emit(event, dedupeKey, payload) {
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    emitted.push({ event, dedupeKey, payload });
  }

  function processSnapshot(run) {
    const terminal = ["passed", "failed", "cancelled"].includes(run.status);
    if (!terminal) {
      emit("run.updated", `run.status:${run.status}`, { status: run.status });
    }
    for (const check of run.checks) {
      if (["running", "passed", "failed"].includes(check.status)) {
        emit("check.started", `check.started:${check.checkKey}`, { checkKey: check.checkKey });
      }
      if (["passed", "failed"].includes(check.status)) {
        emit(
          "check.completed",
          `check.completed:${check.checkKey}:${check.status}`,
          { checkKey: check.checkKey, status: check.status }
        );
      }
    }
    if (terminal) {
      emit("run.updated", `run.status:${run.status}`, { status: run.status });
      emit(
        run.status === "cancelled" ? "run.cancelled" : "run.completed",
        `run.terminal:${run.status}`,
        { status: run.status }
      );
    }
  }

  // Instance 2 persists progressive states into DB
  processSnapshot({ status: "running", checks: [{ checkKey: "tsc", status: "running" }] });
  // Duplicate poll tick produces zero duplicate events
  processSnapshot({ status: "running", checks: [{ checkKey: "tsc", status: "running" }] });
  processSnapshot({
    status: "running",
    checks: [
      { checkKey: "tsc", status: "passed" },
      { checkKey: "test", status: "running" },
    ],
  });
  processSnapshot({
    status: "passed",
    checks: [
      { checkKey: "tsc", status: "passed" },
      { checkKey: "test", status: "passed" },
    ],
  });

  assert.deepEqual(
    emitted.map((e) => e.dedupeKey),
    [
      "run.status:running",
      "check.started:tsc",
      "check.completed:tsc:passed",
      "check.started:test",
      "check.completed:test:passed",
      "run.status:passed",
      "run.terminal:passed",
    ]
  );
});
