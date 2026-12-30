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
  pythonVenvDir?: string | null;
  onStdout?: (chunk: string, truncated: boolean) => void;
  onStderr?: (chunk: string, truncated: boolean) => void;
  signal?: AbortSignal;
}

export const PG_INT_MIN = -2_147_483_648;
export const PG_INT_MAX = 2_147_483_647;
const UINT32_MAX = 4_294_967_295;
const UINT32_MODULO = 4_294_967_296;

/**
 * Common negative libuv errno values observed on Windows when Node/npm exits
 * with an OS error code that Windows wraps into an unsigned 32-bit DWORD.
 */
const LIBUV_WINDOWS_ERRNO_MAP: Record<number, string> = {
  [-4058]: "ENOENT",
  [-4092]: "EACCES",
  [-4048]: "EPERM",
  [-4082]: "EBUSY",
  [-4071]: "EINVAL",
  [-4075]: "EEXIST",
  [-4068]: "EISDIR",
  [-4052]: "ENOTDIR",
  [-4062]: "ENOMEM",
  [-4039]: "ETIMEDOUT",
};

export interface NormalizedExitCode {
  /** Safe PostgreSQL INTEGER exit code, or null when absent/out of range. */
  exitCode: number | null;
  /** Raw exit code reported by Node.js (preserved only for JSON diagnostics). */
  rawExitCode: number | null;
  /** Signed 32-bit interpretation when an unsigned DWORD wraps a negative errno. */
  signedExitCode: number | null;
  /** Symbolic OS error code string (e.g. "ENOENT") when identifiable. */
  osErrorCode: string | null;
  /** True when the raw exit code exceeded PostgreSQL INTEGER bounds. */
  wasOutOfRange: boolean;
}

/**
 * Returns the value if it is a finite integer inside PostgreSQL INTEGER bounds,
 * otherwise returns null. Never converts negative OS error codes to unsigned integers.
 */
export function toSafePgInteger(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
    return null;
  }
  if (value < PG_INT_MIN || value > PG_INT_MAX) {
    return null;
  }
  return value;
}

/**
 * Clamps duration values to a safe non-negative PostgreSQL INTEGER.
 */
export function toSafeDurationMs(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  if (rounded > PG_INT_MAX) return PG_INT_MAX;
  return rounded;
}

/**
 * Normalizes a child process exit code so values outside PostgreSQL's signed
 * 32-bit INTEGER range (such as Windows-wrapped negative libuv errno 4294963238
 * representing -4058 / ENOENT) never cause Prisma integer overflow errors.
 */
export function normalizeProcessExitCode(
  rawExitCode: number | null | undefined,
  platform: NodeJS.Platform = process.platform
): NormalizedExitCode {
  if (
    rawExitCode === null ||
    rawExitCode === undefined ||
    typeof rawExitCode !== "number" ||
    !Number.isFinite(rawExitCode) ||
    !Number.isInteger(rawExitCode)
  ) {
    return {
      exitCode: null,
      rawExitCode: null,
      signedExitCode: null,
      osErrorCode: null,
      wasOutOfRange: false,
    };
  }

  if (rawExitCode >= PG_INT_MIN && rawExitCode <= PG_INT_MAX) {
    const osErrorCode =
      rawExitCode < 0 ? (LIBUV_WINDOWS_ERRNO_MAP[rawExitCode] ?? null) : null;
    return {
      exitCode: rawExitCode,
      rawExitCode,
      signedExitCode: rawExitCode < 0 ? rawExitCode : null,
      osErrorCode,
      wasOutOfRange: false,
    };
  }

  // Handle Windows unsigned 32-bit DWORD wrapping of negative libuv errnos
  // e.g. -4058 >>> 0 === 4294963238 (ENOENT)
  if (platform === "win32" && rawExitCode > PG_INT_MAX && rawExitCode <= UINT32_MAX) {
    const signedExitCode = rawExitCode - UINT32_MODULO;
    const osErrorCode = LIBUV_WINDOWS_ERRNO_MAP[signedExitCode] ?? null;
    return {
      exitCode: null,
      rawExitCode,
      signedExitCode,
      osErrorCode,
      wasOutOfRange: true,
    };
  }

  return {
    exitCode: null,
    rawExitCode,
    signedExitCode: null,
    osErrorCode: null,
    wasOutOfRange: true,
  };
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
  diagnostics?: {
    platform: NodeJS.Platform;
    rawExitCode?: number | null;
    signedExitCode?: number | null;
    osErrorCode?: string | null;
    spawnErrorCode?: string | null;
    exitCodeOutOfRange?: boolean;
  };
}

interface ActiveProcessEntry {
  executionId: string;
  userId: string;
  child: ChildProcess;
  cancelRequested: boolean;
  timedOut: boolean;
  exited: boolean;
  startedAt: number;
}

const activeProcesses = new Map<string, ActiveProcessEntry>();

/**
 * Terminates a child process safely without leaving orphaned sub-processes.
 */
function killProcessTree(child: ChildProcess, entry?: ActiveProcessEntry): void {
  if (!child.pid || entry?.exited || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      const fallbackKill = () => {
        try {
          if (!entry?.exited && child.exitCode === null && !child.killed) {
            child.kill("SIGKILL");
          }
        } catch {
          // ignore
        }
      };
      // Best-effort tree termination on Windows via taskkill, with direct kill fallback
      const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
        windowsHide: true,
        shell: false,
        stdio: "ignore",
      });
      const fallbackTimer = setTimeout(fallbackKill, 1_500);
      fallbackTimer.unref?.();
      killer.on("error", () => {
        clearTimeout(fallbackTimer);
        fallbackKill();
      });
      killer.on("close", (code) => {
        clearTimeout(fallbackTimer);
        if (code !== 0) {
          fallbackKill();
        }
      });
      return;
    }
    child.kill("SIGTERM");
    setTimeout(() => {
      try {
        if (!entry?.exited && child.exitCode === null && !child.killed) {
          child.kill("SIGKILL");
        }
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
  killProcessTree(entry.child, entry);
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
    const env = buildSanitizedEnvironment(input.workspaceRoot, {
      pythonVenvDir: input.pythonVenvDir,
    });
    const target = resolveShellFreeInvocation(input.command, input.args, {
      pythonVenvDir: input.pythonVenvDir,
    });
    if (!target.exists || target.resolutionErrorCode) {
      const errorCode = target.resolutionErrorCode ?? "EXECUTABLE_NOT_FOUND";
      const message =
        target.resolutionErrorMessage ??
        `Executable "${input.command}" is not installed on the execution host.`;
      input.onStderr?.(message, false);
      resolve({
        status: "failed",
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: message,
        stdoutTruncated: false,
        stderrTruncated: false,
        durationMs: toSafeDurationMs(Date.now() - startedAt),
        errorCode,
        errorMessage: message,
        diagnostics: {
          platform: process.platform,
          spawnErrorCode: errorCode,
        },
      });
      return;
    }

    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutTruncated = false;
    let stderrTruncated = false;
    let settled = false;

    const classifySpawnError = (
      err: unknown
    ): { errorCode: string; spawnErrorCode: string | null; message: string } => {
      const errno = err as NodeJS.ErrnoException;
      const rawCode = typeof errno?.code === "string" ? errno.code : null;
      const rawMsg =
        err instanceof Error
          ? scrubSecretsFromOutput(err.message)
          : "Unknown process startup error.";

      if (rawCode === "ENOENT") {
        return {
          errorCode: "EXECUTABLE_NOT_FOUND",
          spawnErrorCode: rawCode,
          message: `Executable "${input.command}" is not installed on the execution host.`,
        };
      }
      if (rawCode === "EACCES" || rawCode === "EPERM") {
        return {
          errorCode: "EXECUTABLE_PERMISSION_DENIED",
          spawnErrorCode: rawCode,
          message: `Permission denied when starting "${input.command}" (${rawCode}).`,
        };
      }
      if (rawCode === "EINVAL") {
        return {
          errorCode: "SPAWN_EINVAL",
          spawnErrorCode: rawCode,
          message: `Invalid arguments or executable format while starting "${input.command}" (EINVAL).`,
        };
      }
      return {
        errorCode: "SPAWN_ERROR",
        spawnErrorCode: rawCode,
        message: `Failed to start process: ${rawMsg}`,
      };
    };

    let child: ChildProcess;
    try {
      child = spawn(target.executable, target.args, {
        cwd: input.cwd,
        env,
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      const classified = classifySpawnError(err);
      input.onStderr?.(classified.message, false);
      resolve({
        status: "failed",
        exitCode: null,
        signal: null,
        stdout: "",
        stderr: classified.message,
        stdoutTruncated: false,
        stderrTruncated: false,
        durationMs: toSafeDurationMs(Date.now() - startedAt),
        errorCode: classified.errorCode,
        errorMessage: classified.message,
        diagnostics: {
          platform: process.platform,
          spawnErrorCode: classified.spawnErrorCode,
        },
      });
      return;
    }

    const entry: ActiveProcessEntry = {
      executionId: input.executionId,
      userId: input.userId,
      child,
      cancelRequested: false,
      timedOut: false,
      exited: false,
      startedAt,
    };
    activeProcesses.set(input.executionId, entry);

    const onAbort = () => {
      if (entry.exited) return;
      entry.cancelRequested = true;
      killProcessTree(child, entry);
    };

    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
      } else {
        input.signal.addEventListener("abort", onAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      if (entry.exited) return;
      entry.timedOut = true;
      killProcessTree(child, entry);
    }, input.timeoutMs);
    timer.unref?.();

    const finish = (result: ManagedProcessResult) => {
      if (settled) return;
      settled = true;
      entry.exited = true;
      clearTimeout(timer);
      if (input.signal) {
        input.signal.removeEventListener("abort", onAbort);
      }
      child.stdout?.removeAllListeners("data");
      child.stderr?.removeAllListeners("data");
      activeProcesses.delete(input.executionId);
      resolve(result);
    };

    child.on("exit", () => {
      entry.exited = true;
      clearTimeout(timer);
    });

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
      const durationMs = toSafeDurationMs(Date.now() - startedAt);
      const classified = classifySpawnError(err);
      finish({
        status: "failed",
        exitCode: null,
        signal: null,
        stdout,
        stderr: stderr ? `${stderr}\n${classified.message}` : classified.message,
        stdoutTruncated,
        stderrTruncated,
        durationMs,
        errorCode: classified.errorCode,
        errorMessage: classified.message,
        diagnostics: {
          platform: process.platform,
          spawnErrorCode: classified.spawnErrorCode,
        },
      });
    });

    child.on("close", (rawExitCode, signal) => {
      const durationMs = toSafeDurationMs(Date.now() - startedAt);
      const normalized = normalizeProcessExitCode(rawExitCode);
      const safeSignal = typeof signal === "string" ? signal : null;
      const diagnostics = {
        platform: process.platform,
        rawExitCode: normalized.rawExitCode,
        signedExitCode: normalized.signedExitCode,
        osErrorCode: normalized.osErrorCode,
        exitCodeOutOfRange: normalized.wasOutOfRange,
      };

      if (entry.timedOut) {
        finish({
          status: "timed_out",
          exitCode: normalized.exitCode,
          signal: safeSignal ?? "SIGTERM",
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: "TIMEOUT",
          errorMessage: `Command exceeded the ${Math.round(input.timeoutMs / 1000)}s timeout limit and was terminated.`,
          diagnostics,
        });
        return;
      }

      if (entry.cancelRequested) {
        finish({
          status: "cancelled",
          exitCode: normalized.exitCode,
          signal: safeSignal ?? "SIGTERM",
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: "CANCELLED",
          errorMessage: "Command execution was cancelled by the user.",
          diagnostics,
        });
        return;
      }

      if (normalized.exitCode === 0 && !normalized.wasOutOfRange) {
        finish({
          status: "completed",
          exitCode: 0,
          signal: safeSignal,
          stdout,
          stderr,
          stdoutTruncated,
          stderrTruncated,
          durationMs,
          errorCode: null,
          errorMessage: null,
          diagnostics,
        });
        return;
      }

      let errorCode = "NON_ZERO_EXIT";
      let errorMessage: string;
      if (normalized.wasOutOfRange) {
        if (normalized.osErrorCode) {
          errorCode = `OS_${normalized.osErrorCode}`;
          errorMessage = `Process failed with OS error ${normalized.osErrorCode} (code ${normalized.signedExitCode ?? normalized.rawExitCode}).`;
        } else {
          errorCode = "EXIT_CODE_OUT_OF_RANGE";
          errorMessage = `Process exited with out-of-range status code (${normalized.rawExitCode}).`;
        }
      } else if (normalized.osErrorCode) {
        errorCode = `OS_${normalized.osErrorCode}`;
        errorMessage = `Process failed with OS error ${normalized.osErrorCode} (code ${normalized.exitCode}).`;
      } else {
        errorMessage = `Process exited with code ${normalized.exitCode ?? "unknown"}.`;
      }

      finish({
        status: "failed",
        exitCode: normalized.exitCode,
        signal: safeSignal,
        stdout,
        stderr,
        stdoutTruncated,
        stderrTruncated,
        durationMs,
        errorCode,
        errorMessage,
        diagnostics,
      });
    });
  });
}
