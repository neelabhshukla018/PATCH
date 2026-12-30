import "server-only";
import { spawn, type ChildProcess } from "node:child_process";
import {
  buildSanitizedEnvironment,
  scrubSecretsFromOutput,
} from "@/lib/agent/execution/command-policy";
import { resolveShellFreeInvocation } from "@/lib/agent/execution/environment-detector";
import {
  MAX_OUTPUT_BYTES,
  type CommandExecutionStatus,
} from "@/lib/agent/execution/execution-types";

export interface SpawnManagedProcessInput {
  executionId: string;
  userId: string;
  command: string;
  args: string[];
  cwd: string;
  workspaceRoot: string;
  timeoutMs: number;
  onStdout?: (chunk: string, truncated: boolean) => void;
  onStderr?: (chunk: string, truncated: boolean) => void;
  signal?: AbortSignal;
}

export interface ManagedProcessResult {
  status: Extract<
    CommandExecutionStatus,
    "completed" | "failed" | "cancelled" | "timed_out"
  >;
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  durationMs: number;
  errorCode: string | null;
  errorMessage: string | null;
}

interface ActiveProcessEntry {
  executionId: string;
  userId: string;
  child: ChildProcess;
  cancelRequested: boolean;
  timedOut: boolean;
  startedAt: number;
}

const activeProcesses = new Map<string, ActiveProcessEntry>();

/**
 * Terminates a child process safely without leaving orphaned sub-processes.
 */
function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (process.platform === "win32") {
      // Best-effort tree termination on Windows via taskkill
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        shell: false,
        stdio: "ignore",
      });
      killer.on("error", () => {
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore
        }
      });
      return;
    }
    child.kill("SIGTERM");
    setTimeout(() => {
      try {
        if (!child.killed) child.kill("SIGKILL");
      } catch {
        // ignore
      }
    }, 1_500).unref();
  } catch {
    // ignore
  }
}

export function getActiveExecutionCountForUser(userId: string): number {
  let count = 0;
  for (const entry of activeProcesses.values()) {
    if (entry.userId === userId) count += 1;
  }
  return count;
}

export function isExecutionActive(executionId: string): boolean {
  return activeProcesses.has(executionId);
}

export function cancelActiveExecution(
  executionId: string,
  userId: string
): boolean {
  const entry = activeProcesses.get(executionId);
  if (!entry || entry.userId !== userId) {
    return false;
  }
  entry.cancelRequested = true;
  killProcessTree(entry.child);
  return true;
}

/**
 * Executes a validated command using shell-free `spawn` with strict env scrubbing,
 * stdout/stderr byte limits, secret scrubbing, timeout enforcement, and cancellation.
 */
export function runManagedProcess(
  input: SpawnManagedProcessInput
): Promise<ManagedProcessResult> {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const env = buildSanitizedEnvironment(input.workspaceRoot);
    const target = resolveShellFreeInvocation(input.command, input.args);

    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let settled = false;

    const child = spawn(target.executable, target.args, {
      cwd: input.cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const entry: ActiveProcessEntry = {
      executionId: input.executionId,
      userId: input.userId,
      child,
      cancelRequested: false,
      timedOut: false,
      startedAt,
    };
    activeProcesses.set(input.executionId, entry);

    const onAbort = () => {
      entry.cancelRequested = true;
      killProcessTree(child);
    };

    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
      } else {
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      entry.timedOut = true;
      killProcessTree(child);
    }, input.timeoutMs);
    timer.unref?.();

    const finish = (result: ManagedProcessResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (input.signal) {
        input.signal.removeEventListener("abort", onAbort);
      }
      activeProcesses.delete(input.executionId);
      resolve(result);
    };

    child.stdout?.on("data", (buf: Buffer) => {
      if (stdoutTruncated) return;
      const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
      if (remaining <= 0) {
        stdoutTruncated = true;
        input.onStdout?.("\n[stdout truncated at 128 KB limit]\n", true);
        return;
      }
      const slice = buf.byteLength > remaining ? buf.subarray(0, remaining) : buf;
      const wasTruncated = buf.byteLength > remaining;
      stdoutBytes += slice.byteLength;
      const safeChunk = scrubSecretsFromOutput(slice.toString("utf8"));
      stdout += safeChunk;
      if (wasTruncated) {
        stdoutTruncated = true;
        stdout += "\n[stdout truncated at 128 KB limit]\n";
      }
      input.onStdout?.(safeChunk, wasTruncated);
    });

    child.stderr?.on("data", (buf: Buffer) => {
      if (stderrTruncated) return;
      const remaining = MAX_OUTPUT_BYTES - stderrBytes;
      if (remaining <= 0) {
        stderrTruncated = true;
        input.onStderr?.("\n[stderr truncated at 128 KB limit]\n", true);
        return;
      }
      const slice = buf.byteLength > remaining ? buf.subarray(0, remaining) : buf;
      const wasTruncated = buf.byteLength > remaining;
      stderrBytes += slice.byteLength;
      const safeChunk = scrubSecretsFromOutput(slice.toString("utf8"));
      stderr += safeChunk;
      if (wasTruncated) {
        stderrTruncated = true;
        stderr += "\n[stderr truncated at 128 KB limit]\n";
      }
      input.onStderr?.(safeChunk, wasTruncated);
    });

    child.on("error", (err) => {
      const durationMs = Date.now() - startedAt;
      const code = (err as NodeJS.ErrnoException).code;
      const message =
        code === "ENOENT"
          ? `Executable "${input.command}" is not installed on the execution host.`
          : `Failed to start process: ${scrubSecretsFromOutput(err.message)}`;
      finish({
        status: "failed",
        exitCode: null,
        signal: null,
        stdout,
        stderr: stderr ? `${stderr}\n${message}` : message,
        stdoutTruncated,
        stderrTruncated,
        durationMs,
        errorCode: code === "ENOENT" ? "EXECUTABLE_NOT_FOUND" : "SPAWN_ERROR",
        errorMessage: message,
      });
    });

    child.on("close", (exitCode, signal) => {
      const durationMs = Date.now() - startedAt;
      if (entry.timedOut) {
        finish({
          status: "timed_out",
          exitCode,
          signal: signal ?? "SIGTERM",
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: "TIMEOUT",
          errorMessage: `Command exceeded the ${Math.round(input.timeoutMs / 1000)}s timeout limit and was terminated.`,
        });
        return;
      }

      if (entry.cancelRequested) {
        finish({
          status: "cancelled",
          exitCode,
          signal: signal ?? "SIGTERM",
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: "CANCELLED",
          errorMessage: "Command execution was cancelled by the user.",
        });
        return;
      }

      if (exitCode === 0) {
        finish({
          status: "completed",
          exitCode: 0,
          signal: signal ?? null,
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: null,
          errorMessage: null,
        });
        return;
      }

      finish({
        status: "failed",
        exitCode: exitCode ?? 1,
        signal: signal ?? null,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        durationMs,
        errorCode: "NON_ZERO_EXIT",
        errorMessage: `Process exited with code ${exitCode ?? "unknown"}.`,
      });
    });
  });
}
