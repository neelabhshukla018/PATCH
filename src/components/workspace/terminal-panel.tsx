"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Eraser,
  FlaskConical,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  Terminal,
  XCircle,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ExplorerFileIcon,
  LanguageIcon,
  PackageManagerIcon,
} from "@/components/workspace/file-icons";
import { parseStructuredCommandInput } from "@/lib/agent/execution/command-policy";
import {
  consumeExecutionSseStream,
  getLiveInstallExecutions,
  publishExecutionRecord,
  publishExecutionStreamEvent,
  subscribeLiveExecutions,
  subscribeReadinessRefresh,
} from "@/lib/agent/execution/client-execution-bus";
import {
  isDependencyInstallCommand,
  type CommandExecutionDetailDTO,
  type CommandExecutionStatus,
  type CommandExecutionSummaryDTO,
  type CommandPreset,
  type ExecutionCapabilities,
  type ExecutionEnvironmentInfo,
  type ExecutionStreamEvent,
} from "@/lib/agent/execution/execution-types";

interface TerminalPanelProps {
  projectId: string;
  projectSource: "LOCAL" | "CREATED" | "GITHUB";
}

const STATUS_BADGE: Record<
  CommandExecutionStatus,
  { label: string; className: string }
> = {
  queued: { label: "Queued", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  validating: { label: "Validating", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  awaiting_approval: {
    label: "Awaiting approval",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  running: { label: "Running", className: "bg-[#eef3ff] text-[#294c9e]" },
  completed: { label: "Completed", className: "bg-[#edf5e4] text-[#3f6b18]" },
  failed: { label: "Failed", className: "bg-[#fbeceb] text-[#8f2d27]" },
  cancelled: { label: "Cancelled", className: "bg-[#f3f2ed] text-[#5c5b55]" },
  timed_out: { label: "Timed out", className: "bg-[#fbeceb] text-[#8f2d27]" },
  blocked: { label: "Blocked", className: "bg-[#fbeceb] text-[#8f2d27]" },
};

const ERROR_CODE_LABELS: Record<string, string> = {
  PROJECT_NOT_INITIALIZED: "Project not initialized",
  MISSING_PACKAGE_JSON: "Missing package.json",
  INVALID_PACKAGE_JSON: "Invalid package.json",
  INVALID_PYTHON_MANIFEST: "Invalid Python manifest",
  MISSING_SCRIPT: "Missing script",
  DEPENDENCIES_NOT_INSTALLED: "Dependencies not installed",
  DEPENDENCY_INSTALL_FAILED: "Dependency installation failed",
  UNSUPPORTED_PACKAGE_MANAGER: "Unsupported package manager",
  WORKSPACE_PREPARATION_FAILED: "Workspace materialization failed",
  COMMAND_BLOCKED: "Command blocked",
  APPROVAL_REQUIRED: "Approval required",
};

function getReadinessTone(status: string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "ready":
      return {
        label: "Ready",
        className: "border-[#cfe3b9] bg-[#edf5e4] text-[#3f6b18]",
      };
    case "no_manifest_needed":
      return {
        label: "Initialized",
        className: "border-[#e3e1da] bg-white text-[#4a4943]",
      };
    case "dependencies_not_installed":
      return {
        label: "Dependencies needed",
        className: "border-[#ead9b5] bg-[#fcf2dc] text-[#8a5d00]",
      };
    case "missing_package_json":
    case "invalid_package_json":
    case "invalid_python_manifest":
    case "not_initialized":
      return {
        label:
          status === "not_initialized"
            ? "Not initialized"
            : status === "missing_package_json"
              ? "Missing package.json"
              : status === "invalid_python_manifest"
                ? "Invalid Python manifest"
                : "Invalid package.json",
        className: "border-[#ecc8c5] bg-[#fbeceb] text-[#8f2d27]",
      };
    default:
      return {
        label: "Unknown",
        className: "border-[#e3e1da] bg-white text-[#5c5b55]",
      };
  }
}

function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatRuntimeVersion(version: string | null | undefined): string {
  if (!version) return "";
  return version
    .trim()
    .replace(/^git\s+version\s+/i, "")
    .replace(/^python\s+/i, "")
    .replace(/^node\s+/i, "")
    .replace(/^v(?=\d)/i, "")
    .replace(/\.windows\.\d+$/i, "");
}

function RuntimeBrandIcon({
  name,
  className = "h-3.5 w-3.5 shrink-0",
}: {
  name: string;
  className?: string;
}) {
  const key = name.trim().toLowerCase();

  if (key === "node" || key === "node.js" || key === "nodejs") {
    return <LanguageIcon language="node" className={className} />;
  }
  if (key === "npm" || key === "pnpm" || key === "yarn" || key === "bun") {
    return <PackageManagerIcon manager={key} className={className} />;
  }
  if (key === "git") {
    return <ExplorerFileIcon name=".gitignore" className={className} />;
  }
  if (key === "python" || key === "python3" || key === "py") {
    return <LanguageIcon language="python" className={className} />;
  }
  if (key === "prisma") {
    return <ExplorerFileIcon name="schema.prisma" className={className} />;
  }
  if (key === "eslint") {
    return <ExplorerFileIcon name="eslint.config.mjs" className={className} />;
  }
  if (key === "tsc" || key === "typescript") {
    return <LanguageIcon language="typescript" className={className} />;
  }

  return <Terminal className={`${className} text-[#5c5b55]`} />;
}

function PresetBrandIcon({
  preset,
  className = "h-3.5 w-3.5 shrink-0",
}: {
  preset: CommandPreset;
  className?: string;
}) {
  const id = preset.id.toLowerCase();
  const cmd = preset.command.toLowerCase();
  const argStr = preset.args.join(" ").toLowerCase();

  if (id.includes("typecheck") || argStr.includes("tsc")) {
    return <LanguageIcon language="typescript" className={className} />;
  }
  if (id.includes("lint") || argStr.includes("eslint")) {
    return <ExplorerFileIcon name="eslint.config.mjs" className={className} />;
  }
  if (id.includes("prisma") || argStr.includes("prisma")) {
    return <ExplorerFileIcon name="schema.prisma" className={className} />;
  }
  if (
    id.includes("test") ||
    argStr.includes("vitest") ||
    argStr.includes("jest")
  ) {
    return <FlaskConical className={`${className} text-[#2f9e44]`} />;
  }
  return <RuntimeBrandIcon name={cmd} className={className} />;
}

function TerminalPanelSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#faf9f5]"
    >
      <span className="sr-only">Loading terminal environment...</span>

      {/* Header skeleton */}
      <div
        aria-hidden="true"
        className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e3e1da] px-4 py-3 sm:px-6"
      >
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <Skeleton height={16} width={16} className="rounded" />
            <Skeleton height={15} width={124} className="rounded" />
          </div>
          <Skeleton height={11} width="72%" className="rounded" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Skeleton height={30} width={68} className="rounded-lg" />
          <Skeleton height={30} width={82} className="rounded-lg" />
        </div>
      </div>

      {/* Body skeleton */}
      <div
        aria-hidden="true"
        className="patch-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6"
      >
        {/* Runtime pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[104, 88, 92, 98].map((w, i) => (
            <Skeleton key={i} height={26} width={w} className="rounded-md" />
          ))}
        </div>

        {/* Command bar */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Skeleton height={38} className="min-w-0 flex-1 rounded-lg" />
          <Skeleton height={38} width={84} className="shrink-0 rounded-lg" />
        </div>

        {/* Presets */}
        <div className="flex flex-wrap gap-1.5">
          {[96, 94, 84, 78, 108, 86, 62, 88].map((w, i) => (
            <Skeleton key={i} height={26} width={w} className="rounded-md" />
          ))}
        </div>

        {/* Output box */}
        <div className="overflow-hidden rounded-xl border border-[#2a2925] bg-[#161614]">
          <div className="flex items-center justify-between border-b border-[#2a2925] px-3.5 py-2.5">
            <Skeleton height={11} width={160} className="rounded opacity-20" />
            <Skeleton height={11} width={96} className="rounded opacity-20" />
          </div>
          <div className="space-y-2.5 p-3.5">
            <Skeleton height={11} width="46%" className="rounded opacity-15" />
            <Skeleton height={11} width="68%" className="rounded opacity-15" />
            <Skeleton height={11} width="32%" className="rounded opacity-15" />
          </div>
        </div>

        {/* Execution history */}
        <div className="space-y-2">
          <Skeleton height={11} width={132} className="rounded" />
          <div className="divide-y divide-[#e3e1da] rounded-xl border border-[#e3e1da] bg-white">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Skeleton height={14} width={14} className="rounded-full" />
                  <Skeleton height={12} width={120 + i * 24} className="rounded" />
                  <Skeleton height={16} width={60} className="rounded" />
                </div>
                <div className="flex items-center gap-3">
                  <Skeleton height={10} width={36} className="rounded" />
                  <Skeleton height={10} width={44} className="rounded" />
                  <Skeleton height={10} width={58} className="rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function TerminalPanel({ projectId }: TerminalPanelProps) {
  const [capabilities, setCapabilities] = useState<ExecutionCapabilities | null>(
    null
  );
  const [environment, setEnvironment] =
    useState<ExecutionEnvironmentInfo | null>(null);
  const [history, setHistory] = useState<CommandExecutionSummaryDTO[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [commandInput, setCommandInput] = useState("node --version");
  const [activeExecution, setActiveExecution] =
    useState<CommandExecutionDetailDTO | null>(null);
  const [streamStdout, setStreamStdout] = useState("");
  const [streamStderr, setStreamStderr] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [stdoutTruncated, setStdoutTruncated] = useState(false);
  const [stderrTruncated, setStderrTruncated] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const outputEndRef = useRef<HTMLDivElement | null>(null);
  const activeExecutionIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeExecutionIdRef.current = activeExecution?.id ?? null;
  }, [activeExecution?.id]);

  const loadHistory = useCallback(async () => {
    const res = await fetch(
      `/api/projects/${projectId}/execution?limit=25&offset=0`,
      { cache: "no-store" }
    );
    const data = (await res.json().catch(() => ({}))) as {
      executions?: CommandExecutionSummaryDTO[];
      total?: number;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error || "Unable to load execution history.");
    }
    setHistory(data.executions ?? []);
    setHistoryTotal(data.total ?? 0);
  }, [projectId]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [capRes, envRes, histRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/execution/capabilities`, {
          cache: "no-store",
        }),
        fetch(`/api/projects/${projectId}/execution/environment`, {
          cache: "no-store",
        }),
        fetch(`/api/projects/${projectId}/execution?limit=25&offset=0`, {
          cache: "no-store",
        }),
      ]);

      const capData = (await capRes.json().catch(() => ({}))) as {
        capabilities?: ExecutionCapabilities;
        error?: string;
      };
      if (!capRes.ok) {
        throw new Error(capData.error || "Unable to inspect execution capabilities.");
      }

      const envData = (await envRes.json().catch(() => ({}))) as {
        environment?: ExecutionEnvironmentInfo;
      };
      const histData = (await histRes.json().catch(() => ({}))) as {
        executions?: CommandExecutionSummaryDTO[];
        total?: number;
      };

      setCapabilities(capData.capabilities ?? null);
      setEnvironment(envData.environment ?? null);
      setHistory(histData.executions ?? []);
      setHistoryTotal(histData.total ?? 0);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load terminal execution environment."
      );
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetch(`/api/projects/${projectId}/execution/capabilities`, {
        cache: "no-store",
      }),
      fetch(`/api/projects/${projectId}/execution/environment`, {
        cache: "no-store",
      }),
      fetch(`/api/projects/${projectId}/execution?limit=25&offset=0`, {
        cache: "no-store",
      }),
    ])
      .then(async ([capRes, envRes, histRes]) => {
        const capData = (await capRes.json().catch(() => ({}))) as {
          capabilities?: ExecutionCapabilities;
          error?: string;
        };
        if (!capRes.ok) {
          throw new Error(
            capData.error || "Unable to inspect execution capabilities."
          );
        }
        const envData = (await envRes.json().catch(() => ({}))) as {
          environment?: ExecutionEnvironmentInfo;
        };
        const histData = (await histRes.json().catch(() => ({}))) as {
          executions?: CommandExecutionSummaryDTO[];
          total?: number;
        };
        if (!active) return;
        setCapabilities(capData.capabilities ?? null);
        setEnvironment(envData.environment ?? null);
        setHistory(histData.executions ?? []);
        setHistoryTotal(histData.total ?? 0);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load terminal execution environment."
        );
        setLoading(false);
      });

    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [projectId]);

  useEffect(() => {
    outputEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [streamStdout, streamStderr]);

  useEffect(() => {
    return subscribeReadinessRefresh(projectId, () => {
      void loadAll();
    });
  }, [projectId, loadAll]);

  // Keep TerminalPanel in sync when an installation is approved, streaming,
  // completed, failed, or cancelled from the PATCH Agent chat panel.
  useEffect(() => {
    const syncFromBus = () => {
      const snaps = getLiveInstallExecutions(projectId);
      if (snaps.length === 0) return;

      const currentId = activeExecutionIdRef.current;
      const activeSnap = currentId
        ? snaps.find((s) => s.executionId === currentId)
        : undefined;

      if (activeSnap) {
        if (activeSnap.status === "running" || activeSnap.status === "queued") {
          setIsRunning(true);
        } else if (
          activeSnap.status === "completed" ||
          activeSnap.status === "failed" ||
          activeSnap.status === "cancelled" ||
          activeSnap.status === "timed_out" ||
          activeSnap.status === "blocked"
        ) {
          setIsRunning(false);
          void loadHistory().catch(() => undefined);
        }

        setStreamStdout(activeSnap.stdout);
        setStreamStderr(activeSnap.stderr);
        setStdoutTruncated(activeSnap.stdoutTruncated);
        setStderrTruncated(activeSnap.stderrTruncated);

        setActiveExecution((prev) =>
          prev && prev.id === activeSnap.executionId
            ? {
                ...prev,
                status: activeSnap.status,
                approvedAt: activeSnap.approvedAt,
                exitCode: activeSnap.exitCode,
                durationMs: activeSnap.durationMs,
                errorCode: activeSnap.errorCode,
                errorMessage: activeSnap.errorMessage,
                stdout: activeSnap.stdout,
                stderr: activeSnap.stderr,
                stdoutTruncated: activeSnap.stdoutTruncated,
                stderrTruncated: activeSnap.stderrTruncated,
                completedAt: activeSnap.completedAt,
              }
            : prev
        );
      }

      setHistory((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          const match = snaps.find((s) => s.executionId === item.id);
          if (!match) return item;
          if (
            item.status !== match.status ||
            item.exitCode !== match.exitCode ||
            item.durationMs !== match.durationMs ||
            item.errorMessage !== match.errorMessage
          ) {
            changed = true;
            return {
              ...item,
              status: match.status,
              approvedAt: match.approvedAt,
              exitCode: match.exitCode,
              durationMs: match.durationMs,
              errorCode: match.errorCode,
              errorMessage: match.errorMessage,
              completedAt: match.completedAt,
            };
          }
          return item;
        });
        return changed ? next : prev;
      });
    };

    syncFromBus();
    return subscribeLiveExecutions(projectId, syncFromBus);
  }, [projectId, loadHistory]);

  const handleStreamEvent = useCallback(
    (event: ExecutionStreamEvent) => {
      publishExecutionStreamEvent(projectId, undefined, event);

      if (event.type === "meta") {
        setActiveExecution(event.execution);
        setStreamStdout(event.execution.stdout || "");
        setStreamStderr(event.execution.stderr || "");
        setStdoutTruncated(event.execution.stdoutTruncated);
        setStderrTruncated(event.execution.stderrTruncated);
        return;
      }
      if (event.type === "status") {
        setActiveExecution((prev) =>
          prev && prev.id === event.executionId
            ? { ...prev, status: event.status }
            : prev
        );
        return;
      }
      if (event.type === "progress") {
        return;
      }
      if (event.type === "stdout") {
        setStreamStdout((prev) => prev + event.chunk);
        if (event.truncated) setStdoutTruncated(true);
        return;
      }
      if (event.type === "stderr") {
        setStreamStderr((prev) => prev + event.chunk);
        if (event.truncated) setStderrTruncated(true);
        return;
      }
      if (event.type === "done") {
        setActiveExecution(event.execution);
        setStreamStdout(event.execution.stdout);
        setStreamStderr(event.execution.stderr);
        setStdoutTruncated(event.execution.stdoutTruncated);
        setStderrTruncated(event.execution.stderrTruncated);
        return;
      }
      if (event.type === "error") {
        setError(event.message);
      }
    },
    [projectId]
  );

  const runStructuredCommand = async (command: string, args: string[]) => {
    if (!capabilities?.supported || isRunning) return;
    setError(null);
    setStreamStdout("");
    setStreamStderr("");
    setStdoutTruncated(false);
    setStderrTruncated(false);
    setIsRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(`/api/projects/${projectId}/execution`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          command,
          args,
          workingDirectory: ".",
          stream: true,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream")) {
        await consumeExecutionSseStream(res, handleStreamEvent);
        await loadHistory();
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        requiresApproval?: boolean;
        error?: string;
        message?: string;
      };

      if (!res.ok) {
        setError(data.error || "Command execution rejected.");
        await loadHistory().catch(() => undefined);
        return;
      }

      if (data.execution) {
        publishExecutionRecord(data.execution);
        setActiveExecution(data.execution);
        setStreamStdout(data.execution.stdout || "");
        setStreamStderr(data.execution.stderr || "");
        setStdoutTruncated(data.execution.stdoutTruncated);
        setStderrTruncated(data.execution.stderrTruncated);
      }
      await loadHistory();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(
        err instanceof Error ? err.message : "Failed to execute command."
      );
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseStructuredCommandInput(commandInput);
    if (!parsed.ok) {
      setError(parsed.error || "Invalid command.");
      return;
    }
    await runStructuredCommand(parsed.command, parsed.args);
  };

  const handlePresetClick = (preset: CommandPreset) => {
    setCommandInput([preset.command, ...preset.args].join(" "));
    void runStructuredCommand(preset.command, preset.args);
  };

  const handleApproveAndRun = async (executionId: string) => {
    setApprovingId(executionId);
    setError(null);
    setStreamStdout("");
    setStreamStderr("");
    setStdoutTruncated(false);
    setStderrTruncated(false);
    setIsRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch(
        `/api/projects/${projectId}/execution/${executionId}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ confirmApproval: true, stream: true }),
        }
      );

      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/event-stream")) {
        await consumeExecutionSseStream(res, handleStreamEvent);
        await loadHistory();
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Unable to approve command.");
        return;
      }
      if (data.execution) {
        publishExecutionRecord(data.execution);
        setActiveExecution(data.execution);
        setStreamStdout(data.execution.stdout);
        setStreamStderr(data.execution.stderr);
      }
      await loadHistory();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      setError(
        err instanceof Error ? err.message : "Failed to approve execution."
      );
    } finally {
      setApprovingId(null);
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleCancel = async (executionId: string) => {
    setCancellingId(executionId);
    try {
      abortRef.current?.abort();
      const res = await fetch(
        `/api/projects/${projectId}/execution/${executionId}/cancel`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "Cancelled from Workspace Terminal." }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Unable to cancel execution.");
        return;
      }
      if (data.execution) {
        publishExecutionRecord(data.execution);
        setActiveExecution(data.execution);
      }
      await loadHistory();
    } finally {
      setCancellingId(null);
      setIsRunning(false);
    }
  };

  const handleInspectHistoryItem = async (item: CommandExecutionSummaryDTO) => {
    setError(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/execution/${item.id}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as {
        execution?: CommandExecutionDetailDTO;
        error?: string;
      };
      if (!res.ok || !data.execution) {
        throw new Error(data.error || "Unable to load execution output.");
      }
      setActiveExecution(data.execution);
      setStreamStdout(data.execution.stdout);
      setStreamStderr(data.execution.stderr);
      setStdoutTruncated(data.execution.stdoutTruncated);
      setStderrTruncated(data.execution.stderrTruncated);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load execution details."
      );
    }
  };

  const clearOutput = () => {
    setActiveExecution(null);
    setStreamStdout("");
    setStreamStderr("");
    setStdoutTruncated(false);
    setStderrTruncated(false);
    setError(null);
  };

  if (loading) {
    return <TerminalPanelSkeleton />;
  }

  const supported = Boolean(capabilities?.supported);
  const badge = activeExecution
    ? STATUS_BADGE[activeExecution.status] ?? STATUS_BADGE.queued
    : null;
  const readiness = environment?.readiness;
  const isPythonProject = readiness?.runtime === "python";
  const isMixedProject = readiness?.runtime === "mixed";
  const pythonInstallArgs =
    readiness?.pythonInstallArgs ?? ["-m", "pip", "install", "-e", ".[dev]"];
  const pythonInstallActive =
    isRunning &&
    activeExecution &&
    isDependencyInstallCommand(activeExecution.command, activeExecution.arguments) &&
    (activeExecution.command === "python" || activeExecution.command === "python3");
  const nodeInstallActive =
    isRunning &&
    activeExecution &&
    isDependencyInstallCommand(activeExecution.command, activeExecution.arguments) &&
    activeExecution.command === "npm";
  const anyInstallActive = Boolean(pythonInstallActive || nodeInstallActive);

  const installCommandForProject: { command: string; args: string[]; label: string } =
    isPythonProject || (isMixedProject && readiness?.dependenciesInstalled && !readiness?.pythonDependenciesInstalled)
      ? {
          command: "python",
          args: pythonInstallArgs,
          label: "Install Dependencies",
        }
      : {
          command: "npm",
          args: ["install"],
          label: "Install Dependencies",
        };

  const displayPresets: CommandPreset[] = (capabilities?.presets ?? [])
    .filter((preset) => {
      if (isPythonProject && preset.id.startsWith("npm-")) return false;
      if (!isPythonProject && !isMixedProject && preset.id === "python-pytest") {
        return false;
      }
      return true;
    })
    .map((preset) => {
      if (isPythonProject && preset.id === "python-pytest") {
        return preset;
      }
      return preset;
    });

  const handleInstallDependencies = () => {
    setCommandInput(
      [installCommandForProject.command, ...installCommandForProject.args].join(" ")
    );
    void runStructuredCommand(
      installCommandForProject.command,
      installCommandForProject.args
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#faf9f5]">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e3e1da] px-4 py-3 sm:px-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Terminal className="h-4 w-4 shrink-0 text-[#5c5b55]" />
            <h2 className="text-[14px] font-semibold text-[#1b1a17]">
              Secure Terminal
            </h2>
            {!supported && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#fcf2dc] px-1.5 py-0.5 text-[10px] font-medium text-[#8a5d00]">
                <ShieldAlert className="h-3 w-3" />
                Unavailable
              </span>
            )}
          </div>
          <p
            className="mt-0.5 text-[12px] text-[#8b8980]"
            title={capabilities?.isolationNotice}
          >
            {supported
              ? "Runs commands in an isolated temp workspace with scrubbed environment variables."
              : capabilities?.isolationNotice ??
                "Commands are validated against PATCH security policy before execution."}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={clearOutput}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d7d4cb] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed]"
          >
            <Eraser className="h-3.5 w-3.5" />
            Clear
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d7d4cb] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      <div className="patch-scroll min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-[#ecc8c5] bg-[#fbeceb] px-3 py-2.5 text-[12px] text-[#8f2d27]">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="break-words">{error}</span>
          </div>
        )}

        {supported && capabilities && (
          <div className="space-y-3">
            {environment?.readiness && (
              <div className="space-y-2 rounded-lg border border-[#e3e1da] bg-white px-3.5 py-2.5 text-[11.5px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${
                      anyInstallActive
                        ? "border-[#c7d6fa] bg-[#eef3ff] text-[#294c9e]"
                        : activeExecution?.status === "failed" &&
                            isDependencyInstallCommand(
                              activeExecution.command,
                              activeExecution.arguments
                            )
                          ? "border-[#ecc8c5] bg-[#fbeceb] text-[#8f2d27]"
                          : getReadinessTone(environment.readiness.status).className
                    }`}
                  >
                    {anyInstallActive
                      ? "Installing dependencies"
                      : activeExecution?.status === "failed" &&
                          isDependencyInstallCommand(
                            activeExecution.command,
                            activeExecution.arguments
                          )
                        ? "Installation failed"
                        : getReadinessTone(environment.readiness.status).label}
                  </span>

                  {environment.readiness.status === "dependencies_not_installed" &&
                    !anyInstallActive && (
                      <button
                        type="button"
                        onClick={handleInstallDependencies}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#1b1a17] px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#33312c]"
                      >
                        <Lock className="h-3 w-3" />
                        Install Dependencies
                      </button>
                    )}
                </div>

                <p className="text-[11.5px] leading-relaxed text-[#4a4943]">
                  {environment.readiness.message}
                </p>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-[#8b8980]">
                  <span>{environment.readiness.persistedFileCount} files persisted</span>
                  {environment.readiness.hasPythonManifest &&
                    environment.readiness.pythonVersion && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{environment.readiness.pythonVersion}</span>
                      </>
                    )}
                  {environment.readiness.hasPackageJson && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        npm deps:{" "}
                        {environment.readiness.dependenciesInstalled
                          ? "cached"
                          : `${environment.readiness.dependenciesDeclared} missing`}
                      </span>
                    </>
                  )}
                  {environment.readiness.hasPythonManifest && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        py deps:{" "}
                        {environment.readiness.pythonDependenciesInstalled
                          ? "cached"
                          : `${environment.readiness.pythonDependenciesDeclared ?? 0} missing`}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span
                    className="font-sans"
                    title="Generated build output, node_modules, and Python virtual environments remain temporary/cached outside Neon and are not written back to the database."
                  >
                    temp output discarded
                  </span>
                </div>
              </div>
            )}

            {environment && environment.runtimes.some((r) => r.available) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {environment.runtimes
                  .filter((r) => r.available)
                  .map((r) => {
                    const cleanVersion = formatRuntimeVersion(r.version);
                    return (
                      <span
                        key={r.name}
                        title={r.version ? `${r.name} ${r.version}` : r.name}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#e3e1da] bg-white px-2 py-1 text-[11px] font-medium text-[#1b1a17] shadow-[0_1px_2px_rgba(17,17,16,0.03)]"
                      >
                        <RuntimeBrandIcon name={r.name} className="h-3.5 w-3.5 shrink-0" />
                        <span>{r.name}</span>
                        {cleanVersion && (
                          <span className="font-mono text-[10.5px] font-normal text-[#8b8980]">
                            {cleanVersion}
                          </span>
                        )}
                      </span>
                    );
                  })}
                {environment.packageManager &&
                  !environment.runtimes.some(
                    (r) =>
                      r.available &&
                      r.name.toLowerCase() ===
                        environment.packageManager?.toLowerCase()
                  ) && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#e3e1da] bg-white px-2 py-1 text-[11px] font-medium text-[#1b1a17] shadow-[0_1px_2px_rgba(17,17,16,0.03)]">
                      <PackageManagerIcon
                        manager={environment.packageManager}
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span>{environment.packageManager}</span>
                    </span>
                  )}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#d7d4cb] bg-white px-3 py-2 transition focus-within:border-[#1b1a17]">
                <span className="select-none font-mono text-[12px] font-semibold text-[#8b8980]">
                  $
                </span>
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  placeholder="node --version, npm run build, git status"
                  aria-label="Command to execute"
                  disabled={isRunning}
                  className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-[#1b1a17] outline-none placeholder:text-[#a8a59c] disabled:opacity-60"
                />
              </div>
              {isRunning && activeExecution ? (
                <button
                  type="button"
                  onClick={() => void handleCancel(activeExecution.id)}
                  disabled={cancellingId === activeExecution.id}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#8f2d27] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-[#77231e] disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1b1a17] px-4 py-2 text-[12px] font-medium text-white transition hover:bg-[#33312c]"
                >
                  <Play className="h-3.5 w-3.5" />
                  Run
                </button>
              )}
            </form>

            <div className="flex flex-wrap gap-1.5">
              {isPythonProject && (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={handleInstallDependencies}
                  title={`Install declared Python dependencies into an isolated cached virtual environment (${installCommandForProject.command} ${installCommandForProject.args.join(" ")}). Approval required.`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#3b3a36] transition hover:border-[#cfcbb8] hover:bg-[#f6f5f0] disabled:opacity-50"
                >
                  <RuntimeBrandIcon name="python" className="h-3.5 w-3.5 shrink-0" />
                  <span>Install Dependencies</span>
                  <Lock
                    className="h-2.5 w-2.5 shrink-0 text-[#9c6b10]"
                    aria-label="Requires approval"
                  />
                </button>
              )}
              {displayPresets.slice(0, 9).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isRunning}
                  onClick={() => handlePresetClick(preset)}
                  title={
                    preset.requiresApproval
                      ? `${preset.description} (Approval required)`
                      : preset.description
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#e3e1da] bg-white px-2.5 py-1 text-[11px] font-medium text-[#3b3a36] transition hover:border-[#cfcbb8] hover:bg-[#f6f5f0] disabled:opacity-50"
                >
                  <PresetBrandIcon preset={preset} className="h-3.5 w-3.5 shrink-0" />
                  <span>{preset.label}</span>
                  {preset.requiresApproval && (
                    <Lock
                      className="h-2.5 w-2.5 shrink-0 text-[#9c6b10]"
                      aria-label="Requires approval"
                    />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeExecution?.status === "awaiting_approval" &&
          !isDependencyInstallCommand(
            activeExecution.command,
            activeExecution.arguments
          ) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#e6dec8] bg-[#fcfaf3] px-3.5 py-2.5 shadow-[0_1px_2px_rgba(17,17,16,0.03)]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f6ecd2] text-[#8a5d00]">
                <Lock className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[12px] font-semibold text-[#1b1a17]">
                    Approval required
                  </span>
                  <code className="max-w-full truncate rounded bg-[#f1efe8] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#3b3a36]">
                    {activeExecution.displayCommand}
                  </code>
                </div>
                <p className="text-[11px] text-[#7a766a]">
                  Mutating script · runs in isolated temp workspace
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCancel(activeExecution.id)}
                disabled={cancellingId === activeExecution.id}
                className="inline-flex h-7 items-center rounded-lg border border-[#d7d4cb] bg-white px-2.5 text-[11.5px] font-medium text-[#4a4943] transition hover:bg-[#f3f2ed] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleApproveAndRun(activeExecution.id)}
                disabled={approvingId === activeExecution.id}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#111110] px-3 text-[11.5px] font-medium text-white transition hover:bg-[#2a2925] disabled:opacity-50"
              >
                {approvingId === activeExecution.id && (
                  <Loader2 className="h-3 w-3 animate-spin" />
                )}
                Approve
              </button>
            </div>
          </div>
        )}

        <section className="overflow-hidden rounded-xl border border-[#2a2925] bg-[#161614] text-[#eceae4] shadow-[0_8px_24px_rgba(17,17,16,0.12)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2a2925] bg-[#1f1e1b] px-4 py-2.5 text-[11.5px]">
            <div className="flex min-w-0 items-center gap-3">
              <div
                aria-hidden="true"
                className="flex shrink-0 items-center gap-1.5"
              >
                <span className="h-3 w-3 rounded-full bg-[#ff5f57] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.25)]" />
                <span className="h-3 w-3 rounded-full bg-[#febc2e] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.25)]" />
                <span className="h-3 w-3 rounded-full bg-[#28c840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.25)]" />
              </div>
              <span className="truncate font-mono text-[#d8d5cc]">
                {activeExecution
                  ? `$ ${activeExecution.displayCommand}`
                  : supported
                    ? "Ready — select a command or type above."
                    : "Terminal output unavailable."}
              </span>
              {isRunning && (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9db4ff]" />
              )}
            </div>
            {activeExecution && badge && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {activeExecution.errorCode &&
                  activeExecution.status !== "completed" &&
                  ERROR_CODE_LABELS[activeExecution.errorCode] && (
                    <span className="rounded bg-[#3a2523] px-1.5 py-0.5 text-[10px] font-medium text-[#f5b4ae]">
                      {ERROR_CODE_LABELS[activeExecution.errorCode]}
                    </span>
                  )}
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                >
                  {badge.label}
                </span>
                <span className="font-mono text-[10.5px] text-[#a7a49b]">
                  exit: {activeExecution.exitCode ?? "—"}
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#a7a49b]">
                  <Clock className="h-3 w-3" />
                  {formatDuration(activeExecution.durationMs)}
                </span>
              </div>
            )}
          </div>

          <div className="patch-scroll max-h-[28rem] min-h-64 overflow-auto p-4 font-mono text-[12px] leading-relaxed">
            {streamStdout ? (
              <pre className="whitespace-pre-wrap break-words text-[#eceae4]">
                {streamStdout}
              </pre>
            ) : !streamStderr && !activeExecution?.errorMessage ? (
              <p className="text-[#78756d]">
                {isRunning
                  ? "Running command in isolated workspace…"
                  : "No output yet."}
              </p>
            ) : null}

            {stdoutTruncated && (
              <p className="mt-1 text-[10.5px] text-[#d9a441]">
                stdout truncated at 128 KB limit.
              </p>
            )}

            {streamStderr && (
              <pre className="mt-2 whitespace-pre-wrap break-words border-t border-[#2a2925] pt-2 text-[#f0a59e]">
                {streamStderr}
              </pre>
            )}

            {stderrTruncated && (
              <p className="mt-1 text-[10.5px] text-[#d9a441]">
                stderr truncated at 128 KB limit.
              </p>
            )}

            {activeExecution?.errorMessage &&
              activeExecution.status !== "completed" &&
              !streamStderr.includes(activeExecution.errorMessage) && (
                <p className="mt-2 text-[#f0a59e]">
                  {activeExecution.errorMessage}
                </p>
              )}

            <div ref={outputEndRef} />
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[#8b8980]">
              Execution History ({historyTotal})
            </h3>
          </div>

          {history.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#d7d4cb] bg-white px-4 py-8 text-center text-[12px] text-[#8b8980]">
              No commands have been executed for this project yet.
            </div>
          ) : (
            <div className="divide-y divide-[#e3e1da] rounded-xl border border-[#e3e1da] bg-white">
              {history.map((item) => {
                const itemBadge =
                  STATUS_BADGE[item.status] ?? STATUS_BADGE.queued;
                const isSelected = activeExecution?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void handleInspectHistoryItem(item)}
                    className={`flex w-full flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-[#faf9f5] ${
                      isSelected ? "bg-[#f3f2ed]/70" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.status === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#3f6b18]" />
                        ) : item.status === "failed" ||
                          item.status === "timed_out" ||
                          item.status === "blocked" ? (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-[#8f2d27]" />
                        ) : (
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#8b8980]" />
                        )}
                        <span className="truncate font-mono text-[11.5px] font-medium text-[#1b1a17]">
                          {item.displayCommand}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${itemBadge.className}`}
                        >
                          {itemBadge.label}
                        </span>
                      </div>
                      {item.errorMessage && (
                        <p className="truncate pl-5 text-[11px] text-[#8f2d27]">
                          {item.errorMessage}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3 font-mono text-[10.5px] text-[#8b8980]">
                      <span>exit {item.exitCode ?? "—"}</span>
                      <span>{formatDuration(item.durationMs)}</span>
                      <span>
                        {new Date(item.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
