import { spawn as nodeSpawn, type ChildProcess } from "node:child_process";

export interface ProcessNodeInfo {
  pid: number;
  ppid: number;
  name?: string;
}

export interface TaskkillResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  errorCode?: string | null;
}

export type TerminationMethod =
  | "already_exited"
  | "graceful"
  | "forced_tree"
  | "forced_fallback"
  | "unverified";

export interface TerminationResult {
  rootPid: number | null;
  method: TerminationMethod;
  gracefulAttempted: boolean;
  gracefulTimedOut: boolean;
  gracefulUnavailable: boolean;
  forceEscalated: boolean;
  verifiedDead: boolean;
  trackedPids: number[];
  remainingPids: number[];
  durationMs: number;
  reason: string | null;
}

export interface ProcessLifecycleDeps {
  platform?: NodeJS.Platform;
  /** Runs `taskkill` with bounded output capture. */
  runTaskkill?: (args: string[], timeoutMs?: number) => Promise<TaskkillResult>;
  /** Lists descendants of `rootPid` (in breadth-first or arbitrary order). */
  listProcessTree?: (rootPid: number) => Promise<ProcessNodeInfo[]>;
  /** Checks whether an OS PID is currently alive. */
  isPidAlive?: (pid: number) => boolean;
  /** Maximum time to wait for graceful shutdown before forcing termination. */
  gracefulTimeoutMs?: number;
  /** Maximum time to wait for forced termination verification. */
  verifyTimeoutMs?: number;
  /** Poll interval when verifying tracked PIDs have exited. */
  verifyPollIntervalMs?: number;
  /** Structured lifecycle logger callback (must be secret-scrubbed by caller). */
  log?: (message: string) => void;
}

const DEFAULT_TASKKILL_TIMEOUT_MS = 3_000;
const DEFAULT_VERIFY_TIMEOUT_MS = 2_000;
const DEFAULT_VERIFY_POLL_MS = 50;
const MAX_TASKKILL_OUTPUT_BYTES = 2048;

/**
 * Checks whether a numeric OS PID is currently running.
 * Uses signal `0` which performs existence/permission checking without killing.
 */
export function defaultIsPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    // EPERM means the process exists, owned by another user / restricted context.
    return code === "EPERM";
  }
}

/**
 * Checks whether a `taskkill` stderr/stdout message indicates that Windows
 * cannot deliver a soft close (`WM_CLOSE`) to a headless console process tree
 * and requires `/F` for termination.
 */
export function isWindowsForceRequiredMessage(output: string): boolean {
  const lower = output.toLowerCase();
  return (
    lower.includes("only be terminated forcefully") ||
    lower.includes("with /f option") ||
    lower.includes("cannot be terminated") ||
    lower.includes("could not be terminated")
  );
}

/**
 * Checks whether a `taskkill` result indicates the target process already exited.
 */
export function isWindowsProcessNotFoundMessage(output: string): boolean {
  const lower = output.toLowerCase();
  return (
    lower.includes("not found") ||
    lower.includes("no running instance") ||
    lower.includes("there is no running instance")
  );
}

/**
 * Executes Windows `taskkill.exe` with `shell: false`, `windowsHide: true`,
 * bounded output capture, and a hard timeout.
 */
export function defaultRunTaskkill(
  args: string[],
  timeoutMs = DEFAULT_TASKKILL_TIMEOUT_MS
): Promise<TaskkillResult> {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: TaskkillResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let proc: ChildProcess;
    try {
      proc = nodeSpawn("taskkill", args, {
        windowsHide: true,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code ?? null;
      finish({
        exitCode: null,
        stdout: "",
        stderr: err instanceof Error ? err.message : "Failed to spawn taskkill.",
        errorCode: code,
      });
      return;
    }

    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish({
        exitCode: null,
        stdout,
        stderr: stderr || "taskkill timed out.",
        errorCode: "ETIMEDOUT",
      });
    }, timeoutMs);
    timer.unref?.();

    proc.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < MAX_TASKKILL_OUTPUT_BYTES) {
        stdout += chunk.toString("utf8").slice(0, MAX_TASKKILL_OUTPUT_BYTES - stdout.length);
      }
    });
    proc.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < MAX_TASKKILL_OUTPUT_BYTES) {
        stderr += chunk.toString("utf8").slice(0, MAX_TASKKILL_OUTPUT_BYTES - stderr.length);
      }
    });

    proc.on("error", (err) => {
      clearTimeout(timer);
      const code = (err as NodeJS.ErrnoException)?.code ?? null;
      finish({
        exitCode: null,
        stdout,
        stderr: err instanceof Error ? err.message : "taskkill error.",
        errorCode: code,
      });
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      finish({
        exitCode: typeof code === "number" ? code : null,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      });
    });
  });
}

/**
 * Computes all descendant PIDs of `rootPid` from a flat list of OS processes.
 * Returns descendants in BFS order (direct children first, grandchildren next, etc.).
 * Never includes `rootPid` itself or unrelated PIDs.
 */
export function collectDescendants(
  rootPid: number,
  allProcesses: readonly ProcessNodeInfo[]
): ProcessNodeInfo[] {
  const byParent = new Map<number, ProcessNodeInfo[]>();
  for (const proc of allProcesses) {
    if (!Number.isInteger(proc.pid) || proc.pid <= 0) continue;
    if (!Number.isInteger(proc.ppid) || proc.ppid <= 0) continue;
    let list = byParent.get(proc.ppid);
    if (!list) {
      list = [];
      byParent.set(proc.ppid, list);
    }
    list.push(proc);
  }

  const visited = new Set<number>([rootPid]);
  const result: ProcessNodeInfo[] = [];
  const queue: number[] = [rootPid];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = byParent.get(current);
    if (!children) continue;
    for (const child of children) {
      if (visited.has(child.pid)) continue;
      visited.add(child.pid);
      result.push(child);
      queue.push(child.pid);
    }
  }

  return result;
}

/**
 * Queries the Windows process table via PowerShell CIM to discover descendant
 * processes owned by `rootPid`. Returns `[]` cleanly if CIM is unavailable.
 */
export function defaultListWindowsProcessTree(
  rootPid: number,
  timeoutMs = 2_000
): Promise<ProcessNodeInfo[]> {
  if (!Number.isInteger(rootPid) || rootPid <= 0) {
    return Promise.resolve([]);
  }
  return new Promise((resolve) => {
    let stdout = "";
    let settled = false;
    const finish = (nodes: ProcessNodeInfo[]) => {
      if (settled) return;
      settled = true;
      resolve(nodes);
    };

    let proc: ChildProcess;
    try {
      proc = nodeSpawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json -Compress",
        ],
        {
          windowsHide: true,
          shell: false,
          stdio: ["ignore", "pipe", "ignore"],
        }
      );
    } catch {
      finish([]);
      return;
    }

    const timer = setTimeout(() => {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
      finish([]);
    }, timeoutMs);
    timer.unref?.();

    proc.stdout?.on("data", (chunk: Buffer) => {
      if (stdout.length < 512 * 1024) {
        stdout += chunk.toString("utf8");
      }
    });

    proc.on("error", () => {
      clearTimeout(timer);
      finish([]);
    });

    proc.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 || !stdout.trim()) {
        finish([]);
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as unknown;
        const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
        const nodes: ProcessNodeInfo[] = [];
        for (const item of arr) {
          if (!item || typeof item !== "object") continue;
          const rec = item as {
            ProcessId?: unknown;
            ParentProcessId?: unknown;
            Name?: unknown;
          };
          const pid = Number(rec.ProcessId);
          const ppid = Number(rec.ParentProcessId);
          if (Number.isInteger(pid) && pid > 0 && Number.isInteger(ppid) && ppid >= 0) {
            nodes.push({
              pid,
              ppid,
              name: typeof rec.Name === "string" ? rec.Name : undefined,
            });
          }
        }
        finish(collectDescendants(rootPid, nodes));
      } catch {
        finish([]);
      }
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

async function waitForExitOrTimeout(
  exitPromise: Promise<void>,
  timeoutMs: number
): Promise<boolean> {
  if (timeoutMs <= 0) return false;
  return Promise.race([
    exitPromise.then(() => true),
    new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), timeoutMs);
      t.unref?.();
    }),
  ]);
}

function findAlivePids(
  rootPid: number,
  descendantPids: readonly number[],
  isRootExited: () => boolean,
  isPidAlive: (pid: number) => boolean
): number[] {
  const alive: number[] = [];
  if (!isRootExited() && isPidAlive(rootPid)) {
    alive.push(rootPid);
  }
  for (const pid of descendantPids) {
    if (isPidAlive(pid)) {
      alive.push(pid);
    }
  }
  return alive;
}

async function verifyPidsExited(
  rootPid: number,
  descendantPids: readonly number[],
  isRootExited: () => boolean,
  isPidAlive: (pid: number) => boolean,
  timeoutMs: number,
  pollIntervalMs: number
): Promise<number[]> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (true) {
    const remaining = findAlivePids(rootPid, descendantPids, isRootExited, isPidAlive);
    if (remaining.length === 0) return [];
    if (Date.now() >= deadline) return remaining;
    await sleep(Math.min(pollIntervalMs, Math.max(10, deadline - Date.now())));
  }
}

/**
 * Reliably terminates a live preview server process tree spawned by PATCH.
 *
 * Safety invariants:
 * - Only operates on a live in-memory `ChildProcess` handle and its verified descendants.
 * - Never blindly kills an unverified PID from stale database metadata.
 * - On Windows, inspects `taskkill /pid <pid> /T` exit status/stderr immediately so
 *   headless console apps (Node/Vite/Next.js/tsx) don't stall waiting for a GUI `WM_CLOSE`.
 * - Verifies that root and all tracked descendants have exited before reporting `verifiedDead: true`.
 */
export async function terminateProcessTree(
  child: ChildProcess,
  isRootExited: () => boolean,
  exitPromise: Promise<void>,
  deps: ProcessLifecycleDeps = {}
): Promise<TerminationResult> {
  const startedAt = Date.now();
  const platform = deps.platform ?? process.platform;
  const runTaskkill = deps.runTaskkill ?? defaultRunTaskkill;
  const isPidAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const listProcessTree =
    deps.listProcessTree ??
    (platform === "win32" ? defaultListWindowsProcessTree : async () => []);
  const gracefulTimeoutMs = deps.gracefulTimeoutMs ?? 4_000;
  const verifyTimeoutMs = deps.verifyTimeoutMs ?? DEFAULT_VERIFY_TIMEOUT_MS;
  const verifyPollIntervalMs = deps.verifyPollIntervalMs ?? DEFAULT_VERIFY_POLL_MS;
  const log = deps.log ?? (() => {});

  const rootPid = child.pid ?? null;

  if (!rootPid || isRootExited()) {
    return {
      rootPid,
      method: "already_exited",
      gracefulAttempted: false,
      gracefulTimedOut: false,
      gracefulUnavailable: false,
      forceEscalated: false,
      verifiedDead: true,
      trackedPids: rootPid ? [rootPid] : [],
      remainingPids: [],
      durationMs: Date.now() - startedAt,
      reason: null,
    };
  }

  // Snapshot verified descendant PIDs before signalling the root so we can detect
  // and clean up orphaned grandchildren even if the parent exits first.
  const descendants = await listProcessTree(rootPid).catch(() => [] as ProcessNodeInfo[]);
  const descendantPids = descendants.map((d) => d.pid);
  const trackedPids = [rootPid, ...descendantPids];

  let gracefulTimedOut = false;
  let gracefulUnavailable = false;
  let forceEscalated = false;

  log(
    descendantPids.length > 0
      ? `Graceful stop requested (pid=${rootPid}, descendants=${descendantPids.join(",")}).`
      : `Graceful stop requested (pid=${rootPid}).`
  );

  // ---------- Phase 1: Graceful shutdown ----------
  if (platform === "win32") {
    const softResult = await runTaskkill(["/pid", String(rootPid), "/T"]);
    const combined = `${softResult.stdout}\n${softResult.stderr}`.trim();

    if (softResult.exitCode === 0) {
      const exitedGracefully = await waitForExitOrTimeout(exitPromise, gracefulTimeoutMs);
      if (exitedGracefully) {
        const remaining = await verifyPidsExited(
          rootPid,
          descendantPids,
          isRootExited,
          isPidAlive,
          Math.min(500, verifyTimeoutMs),
          verifyPollIntervalMs
        );
        if (remaining.length === 0) {
          log(`Termination verified (pid=${rootPid}, method=graceful, duration=${Date.now() - startedAt}ms).`);
          return {
            rootPid,
            method: "graceful",
            gracefulAttempted: true,
            gracefulTimedOut: false,
            gracefulUnavailable: false,
            forceEscalated: false,
            verifiedDead: true,
            trackedPids,
            remainingPids: [],
            durationMs: Date.now() - startedAt,
            reason: null,
          };
        }
      } else {
        gracefulTimedOut = true;
        log(`Graceful shutdown timed out after ${gracefulTimeoutMs}ms (pid=${rootPid}).`);
      }
    } else if (isWindowsProcessNotFoundMessage(combined)) {
      const remaining = await verifyPidsExited(
        rootPid,
        descendantPids,
        isRootExited,
        isPidAlive,
        Math.min(500, verifyTimeoutMs),
        verifyPollIntervalMs
      );
      if (remaining.length === 0) {
        log(`Termination verified (pid=${rootPid}, method=already_exited, duration=${Date.now() - startedAt}ms).`);
        return {
          rootPid,
          method: "graceful",
          gracefulAttempted: true,
          gracefulTimedOut: false,
          gracefulUnavailable: false,
          forceEscalated: false,
          verifiedDead: true,
          trackedPids,
          remainingPids: [],
          durationMs: Date.now() - startedAt,
          reason: null,
        };
      }
    } else if (isWindowsForceRequiredMessage(combined)) {
      // Headless Windows console processes (node, vite, next, tsx) do not handle
      // taskkill WM_CLOSE without /F. Escalate immediately instead of hanging 4s.
      gracefulUnavailable = true;
      log(
        `Graceful close unavailable for headless console process tree (pid=${rootPid}); escalating to controlled tree termination.`
      );
    } else {
      // Other taskkill failure (e.g. restricted sandbox token) — brief wait in case child exited
      const exited = await waitForExitOrTimeout(
        exitPromise,
        Math.min(150, gracefulTimeoutMs)
      );
      if (exited && findAlivePids(rootPid, descendantPids, isRootExited, isPidAlive).length === 0) {
        log(`Termination verified (pid=${rootPid}, method=graceful, duration=${Date.now() - startedAt}ms).`);
        return {
          rootPid,
          method: "graceful",
          gracefulAttempted: true,
          gracefulTimedOut: false,
          gracefulUnavailable: false,
          forceEscalated: false,
          verifiedDead: true,
          trackedPids,
          remainingPids: [],
          durationMs: Date.now() - startedAt,
          reason: null,
        };
      }
      gracefulUnavailable = true;
      log(
        `Graceful stop failed (pid=${rootPid}${combined ? `: ${combined}` : ""}); escalating to forced tree termination.`
      );
    }
  } else {
    // POSIX: send SIGTERM first and wait bounded graceful timeout
    try {
      child.kill("SIGTERM");
    } catch {
      // ignore if already gone
    }
    const exitedGracefully = await waitForExitOrTimeout(exitPromise, gracefulTimeoutMs);
    if (exitedGracefully) {
      const remaining = await verifyPidsExited(
        rootPid,
        descendantPids,
        isRootExited,
        isPidAlive,
        Math.min(500, verifyTimeoutMs),
        verifyPollIntervalMs
      );
      if (remaining.length === 0) {
        log(`Termination verified (pid=${rootPid}, method=graceful, duration=${Date.now() - startedAt}ms).`);
        return {
          rootPid,
          method: "graceful",
          gracefulAttempted: true,
          gracefulTimedOut: false,
          gracefulUnavailable: false,
          forceEscalated: false,
          verifiedDead: true,
          trackedPids,
          remainingPids: [],
          durationMs: Date.now() - startedAt,
          reason: null,
        };
      }
    } else {
      gracefulTimedOut = true;
      log(`Graceful shutdown timed out after ${gracefulTimeoutMs}ms (pid=${rootPid}).`);
    }
  }

  // ---------- Phase 2: Forced process-tree termination ----------
  forceEscalated = true;
  let usedFallback = false;

  log(
    descendantPids.length > 0
      ? `Forced process-tree termination initiated (pid=${rootPid}, descendants=${descendantPids.join(",")}).`
      : `Forced process-tree termination initiated (pid=${rootPid}).`
  );

  if (platform === "win32") {
    const forceResult = await runTaskkill(["/pid", String(rootPid), "/T", "/F"]);
    const forceCombined = `${forceResult.stdout}\n${forceResult.stderr}`.trim();

    if (forceResult.exitCode !== 0 && !isWindowsProcessNotFoundMessage(forceCombined)) {
      usedFallback = true;
      // Attempt leaf-first termination for verified descendants captured in snapshot
      for (let i = descendantPids.length - 1; i >= 0; i--) {
        const dPid = descendantPids[i];
        if (isPidAlive(dPid)) {
          await runTaskkill(["/pid", String(dPid), "/F"]);
        }
      }
      // Fallback to direct ChildProcess kill if still running
      if (!isRootExited()) {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
    }
  } else {
    try {
      child.kill("SIGKILL");
    } catch {
      // ignore
    }
  }

  await waitForExitOrTimeout(exitPromise, Math.min(verifyTimeoutMs, 2_000));

  // ---------- Phase 3: Verify all tracked processes exited ----------
  const remainingPids = await verifyPidsExited(
    rootPid,
    descendantPids,
    isRootExited,
    isPidAlive,
    verifyTimeoutMs,
    verifyPollIntervalMs
  );

  if (remainingPids.length === 0) {
    const method: TerminationMethod = usedFallback ? "forced_fallback" : "forced_tree";
    log(
      `Termination verified (pid=${rootPid}, method=${method}, duration=${Date.now() - startedAt}ms).`
    );
    return {
      rootPid,
      method,
      gracefulAttempted: true,
      gracefulTimedOut,
      gracefulUnavailable,
      forceEscalated,
      verifiedDead: true,
      trackedPids,
      remainingPids: [],
      durationMs: Date.now() - startedAt,
      reason: null,
    };
  }

  const reason = `Failed to confirm termination of process(es): ${remainingPids.join(", ")}.`;
  log(`Termination NOT verified (pid=${rootPid}, remaining=${remainingPids.join(",")}).`);
  return {
    rootPid,
    method: "unverified",
    gracefulAttempted: true,
    gracefulTimedOut,
    gracefulUnavailable,
    forceEscalated,
    verifiedDead: false,
    trackedPids,
    remainingPids,
    durationMs: Date.now() - startedAt,
    reason,
  };
}
