"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  FileCode2,
  History,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  Pencil,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { AiPromptComposer } from "@/components/workspace/ai-prompt-composer";
import { DependencyInstallCard } from "@/components/workspace/dependency-install-card";
import { TaskPlanPanel } from "@/components/workspace/task-plan-panel";
import { ExecutionEnginePanel } from "@/components/workspace/execution-engine-panel";
import { DecisionCard } from "@/components/workspace/decision-card";
import {
  buildDecisionFollowUpPrompt,
  type AgentDecisionDTO,
} from "@/lib/agent/decisions/decision-types";
import {
  getLiveInstallExecutions,
  getServerLiveInstallExecutions,
  subscribeLiveExecutions,
} from "@/lib/agent/execution/client-execution-bus";
import {
  hasActiveLocalHandle,
  readLocalProjectFile,
} from "@/lib/local-file-store";
import { isSensitiveFileName } from "@/lib/local-project-scanner";
import type {
  AgentContextSummary,
  AgentConversationSummary,
  AgentMessageDTO,
  AgentStreamEvent,
  ClientLocalFileContext,
  ImplementationPlan,
  PlanFileStatus,
} from "@/lib/agent/types";
import type { AgentTaskPlanSummaryDTO } from "@/lib/agent/planning/task-types";
import type {
  AgentExecutionDetailDTO,
  AgentExecutionSummaryDTO,
} from "@/lib/agent/engine/execution-types";
import {
  computeExecutionElapsedMs,
  computeRecoveryAttemptCount,
  formatElapsedDuration,
  formatExecutionStartTime,
  getDisplayExecutionStatus,
  getExecutionStatusMeta,
  getVerificationPhaseSummary,
  isExecutionActivelyRunning,
  resolveExecutionStartTimestamp,
} from "@/lib/agent/engine/status-presentation";
import type { FileTreeNode, ProjectDTO } from "@/lib/project-types";
import type { AgentFileMutationEvent } from "@/lib/projects/explorer-sync";

interface ProviderStatus {
  provider: string;
  model: string;
  configured: boolean;
  missingEnvVar: string | null;
  setupMessage: string | null;
}

type ResolveWorkspaceFileResult =
  | { ok: true; file: ClientLocalFileContext }
  | { ok: false; error: string };

interface AgentPanelProps {
  project: ProjectDTO;
  entries: FileTreeNode[];
  onOpenFile: (filePath: string) => void;
  onOpenTerminal?: () => void;
  onResolveWorkspaceFile?: (
    filePath: string
  ) => Promise<ResolveWorkspaceFileResult>;
  onFileMutated?: (mutation: AgentFileMutationEvent) => void;
  onExplorerRefreshNeeded?: () => void;
}

const FILE_STATUS_META: Record<
  PlanFileStatus,
  { label: string; className: string }
> = {
  verified_existing: {
    label: "existing",
    className: "bg-[#edf5e4] text-[#3f6b18]",
  },
  potentially_affected: {
    label: "affected",
    className: "bg-[#fcf2dc] text-[#8a5d00]",
  },
  newly_proposed: {
    label: "new",
    className: "bg-[#eef3ff] text-[#294c9e]",
  },
};

const RISK_META = {
  low: "bg-[#edf5e4] text-[#3f6b18]",
  medium: "bg-[#fcf2dc] text-[#8a5d00]",
  high: "bg-[#fbeceb] text-[#8f2d27]",
};

const MAX_ATTACHED_FILES = 8;
const MAX_ATTACHED_BYTES = 24 * 1024;
const BLOCKED_BINARY_EXTS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "avif",
  "pdf", "zip", "tar", "gz", "7z", "rar", "woff", "woff2",
  "ttf", "otf", "mp3", "wav", "mp4", "mov", "webm", "exe",
  "dll", "so", "wasm", "bin", "db", "sqlite", "sqlite3",
]);

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#111110]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-[#f3f2ed] px-1 py-0.5 font-mono text-[11px] text-[#111110]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function FormattedMessage({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 break-words">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }
        if (/^#{1,3}\s+/.test(line)) {
          const text = line.replace(/^#{1,3}\s+/, "");
          return (
            <div
              key={idx}
              className="pt-1 text-[12.5px] font-semibold text-[#111110]"
            >
              {renderInlineMarkdown(text)}
            </div>
          );
        }
        if (/^\d+\.\s+/.test(line)) {
          return (
            <div key={idx} className="pl-1">
              {renderInlineMarkdown(line)}
            </div>
          );
        }
        if (/^[-*]\s+/.test(line)) {
          const text = line.replace(/^[-*]\s+/, "");
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-2">
              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#8b8980]" />
              <span>{renderInlineMarkdown(text)}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

function selectLocalFilesForPrompt(
  prompt: string,
  entries: FileTreeNode[]
): string[] {
  const tokens = prompt
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  const files = entries.filter((e) => e.type === "file");
  const scored = files.map((file) => {
    const lower = file.path.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (lower.includes(token)) score += 10;
    }
    if (
      lower === "package.json" ||
      lower === "readme.md" ||
      lower.endsWith("schema.prisma")
    ) {
      score += 3;
    }
    return { path: file.path, score };
  });

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map((s) => s.path);
}

function PlanCard({
  plan,
  taskPlanId,
  onOpenFile,
  onOpenTaskPlan,
}: {
  plan: ImplementationPlan;
  taskPlanId?: string | null;
  onOpenFile: (path: string) => void;
  onOpenTaskPlan?: (planId: string) => void;
}) {
  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-[#e4e2da] bg-[#faf9f6] p-3.5 text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceae2] pb-2">
        <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5c5b55]">
          Implementation Plan
        </span>
        <span className="rounded-full bg-[#f3f2ed] px-2 py-0.5 font-mono text-[10px] text-[#5c5b55]">
          Read-only preview
        </span>
      </div>

      <div>
        <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
          Objective
        </div>
        <p className="mt-0.5 font-medium text-[#111110]">{plan.objective}</p>
      </div>

      {plan.projectUnderstanding.length > 0 && (
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
            Analysis
          </div>
          <ul className="mt-1 space-y-1 text-[#3b3a36]">
            {plan.projectUnderstanding.map((item, idx) => (
              <li key={idx} className="flex items-start gap-1.5">
                <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-[#4f7e21]" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {plan.filesInvolved.length > 0 && (
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
            Relevant files
          </div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {plan.filesInvolved.map((f, idx) => {
              const meta = FILE_STATUS_META[f.status];
              return (
                <button
                  key={`${f.path}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (f.status !== "newly_proposed") onOpenFile(f.path);
                  }}
                  title={f.reason}
                  className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#e8e6df] bg-white px-2 py-0.5 font-mono text-[10.5px] text-[#111110] hover:bg-[#f3f2ed]"
                >
                  <FileCode2 className="h-3 w-3 shrink-0 text-[#8b8980]" />
                  <span className="truncate">{f.path}</span>
                  <span
                    className={`shrink-0 rounded px-1 py-0.2 text-[9.5px] font-medium ${meta.className}`}
                  >
                    {meta.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
          Steps ({plan.steps.length})
        </div>
        {plan.steps.map((step, idx) => (
          <div
            key={step.id || idx}
            className="rounded-xl border border-[#e8e6df] bg-white p-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="font-medium text-[#111110]">
                {idx + 1}. {step.title}
              </div>
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium ${RISK_META[step.riskLevel]}`}
              >
                {step.riskLevel}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-[#5c5b55]">
              {step.description}
            </p>
            <div className="mt-1.5 text-[11px] text-[#5c5b55]">
              <span className="font-medium text-[#3b3a36]">Result:</span>{" "}
              {step.expectedResult}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5c5b55]">
              <span className="font-medium text-[#3b3a36]">Verify:</span>{" "}
              {step.verification}
            </div>
          </div>
        ))}
      </div>

      {plan.risks.length > 0 && (
        <div>
          <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#8a5d00]">
            <AlertTriangle className="h-3 w-3" />
            Risks
          </div>
          <ul className="mt-1 space-y-0.5 text-[#5c5b55]">
            {plan.risks.map((risk, idx) => (
              <li key={idx}>• {risk}</li>
            ))}
          </ul>
        </div>
      )}

      {plan.missingInformation.length > 0 && (
        <div>
          <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
            <ShieldAlert className="h-3 w-3" />
            Missing information
          </div>
          <ul className="mt-1 space-y-0.5 text-[#5c5b55]">
            {plan.missingInformation.map((item, idx) => (
              <li key={idx}>• {item}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[#d8d5cb] bg-[#f3f2ed]/70 px-2.5 py-1.5 font-mono text-[10px] text-[#5c5b55]">
        <span>{plan.readOnlyNotice}</span>
        {taskPlanId && onOpenTaskPlan && (
          <button
            type="button"
            onClick={() => onOpenTaskPlan(taskPlanId)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#111110] px-2.5 py-0.5 font-sans text-[10.5px] font-medium text-[#faf9f6] hover:bg-[#2a2a28]"
          >
            <ListChecks className="h-3 w-3" />
            Review Task Plan
          </button>
        )}
      </div>
    </div>
  );
}

function ContextFooter({
  summary,
  onOpenFile,
}: {
  summary: AgentContextSummary;
  onOpenFile: (path: string) => void;
}) {
  const retrieved = summary.retrievedFiles.filter(
    (f) => f.status === "retrieved" || f.status === "truncated"
  );
  if (retrieved.length === 0 && summary.missingFiles.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {retrieved.slice(0, 4).map((f) => (
        <button
          key={f.path}
          type="button"
          onClick={() => onOpenFile(f.path)}
          title={`${f.reason} (${f.status})`}
          className="inline-flex max-w-[200px] items-center gap-1 rounded-md border border-[#e8e6df] bg-[#faf9f6] px-1.5 py-0.5 font-mono text-[10px] text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
        >
          <FileCode2 className="h-2.5 w-2.5 shrink-0" />
          <span className="truncate">{f.path}</span>
        </button>
      ))}
      {retrieved.length > 4 && (
        <span className="font-mono text-[10px] text-[#8b8980]">
          +{retrieved.length - 4} more
        </span>
      )}
    </div>
  );
}

export function AgentPanel({
  project,
  entries,
  onOpenFile,
  onOpenTerminal,
  onResolveWorkspaceFile,
  onFileMutated,
  onExplorerRefreshNeeded,
}: AgentPanelProps) {
  const [loadingInit, setLoadingInit] = useState(true);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(
    null
  );
  const [conversations, setConversations] = useState<
    AgentConversationSummary[]
  >([]);
  const [activeConversationId, setActiveConversationId] = useState<
    string | null
  >(null);
  const [messages, setMessages] = useState<AgentMessageDTO[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingPlan, setStreamingPlan] =
    useState<ImplementationPlan | null>(null);
  const [streamingDecision, setStreamingDecision] =
    useState<AgentDecisionDTO | null>(null);
  const [streamingContext, setStreamingContext] =
    useState<AgentContextSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<ClientLocalFileContext[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gemini-3.5-flash-lite");
  const [panelTab, setPanelTab] = useState<"chat" | "plans" | "run">("chat");
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [selectedExecutionId, setSelectedExecutionId] = useState<string | null>(null);
  const [syncedExecution, setSyncedExecution] = useState<
    AgentExecutionDetailDTO | AgentExecutionSummaryDTO | null
  >(null);
  const [execNowMs, setExecNowMs] = useState<number>(() => Date.now());
  const [workflowPlans, setWorkflowPlans] = useState<AgentTaskPlanSummaryDTO[]>([]);
  const [planRefreshToken, setPlanRefreshToken] = useState(0);

  const loadWorkflowPlans = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${project.id}/agent/plans`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        plans?: AgentTaskPlanSummaryDTO[];
      } | null;
      if (Array.isArray(data?.plans)) {
        setWorkflowPlans(data.plans);
      }
    } catch {
      // non-fatal background sync
    }
  }, [project.id]);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const liveInstalls = useSyncExternalStore(
    useCallback(
      (listener) => subscribeLiveExecutions(project.id, listener),
      [project.id]
    ),
    useCallback(() => getLiveInstallExecutions(project.id), [project.id]),
    getServerLiveInstallExecutions
  );

  const loadConversations = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/projects/${project.id}/agent/conversations`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Unable to load agent conversations.");
      }
      const data = (await res.json()) as {
        conversations: AgentConversationSummary[];
        providerStatus: ProviderStatus;
      };
      setConversations(data.conversations ?? []);
      setProviderStatus(data.providerStatus ?? null);
      if (data.providerStatus?.model) {
        setSelectedModel((prev) => prev || data.providerStatus.model);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load agent status."
      );
    } finally {
      setLoadingInit(false);
    }
  }, [project.id]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const res = await fetch(
          `/api/projects/${project.id}/agent/conversations`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(body?.error || "Unable to load agent conversations.");
        }
        const data = (await res.json()) as {
          conversations: AgentConversationSummary[];
          providerStatus: ProviderStatus;
        };
        if (!cancelled) {
          setConversations(data.conversations ?? []);
          setProviderStatus(data.providerStatus ?? null);
          if (data.providerStatus?.model) {
            setSelectedModel(data.providerStatus.model);
          }
        }
        const plansRes = await fetch(`/api/projects/${project.id}/agent/plans`, {
          cache: "no-store",
        });
        if (!cancelled && plansRes.ok) {
          const plansData = (await plansRes.json().catch(() => null)) as {
            plans?: AgentTaskPlanSummaryDTO[];
          } | null;
          if (!cancelled && Array.isArray(plansData?.plans)) {
            setWorkflowPlans(plansData.plans);
          }
        }
        const execRes = await fetch(
          `/api/projects/${project.id}/agent/executions`,
          { cache: "no-store" }
        );
        if (!cancelled && execRes.ok) {
          const execData = (await execRes.json().catch(() => null)) as {
            executions?: AgentExecutionSummaryDTO[];
          } | null;
          const latestExec = execData?.executions?.[0] ?? null;
          if (!cancelled && latestExec) {
            setSyncedExecution((prev) => prev ?? latestExec);
            setSelectedExecutionId((prev) => prev ?? latestExec.id);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to load agent status."
          );
        }
      } finally {
        if (!cancelled) setLoadingInit(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  const syncedExecStatus = syncedExecution?.status ?? null;
  useEffect(() => {
    if (!isExecutionActivelyRunning(syncedExecStatus)) return;
    const timer = setInterval(() => {
      setExecNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [syncedExecStatus]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, streamingText, streamingPlan, liveInstalls]);

  const handleSelectConversation = async (conversationId: string) => {
    setError(null);
    setShowHistory(false);
    try {
      const res = await fetch(
        `/api/projects/${project.id}/agent/conversations/${conversationId}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => null)) as {
        conversation?: { id: string; messages: AgentMessageDTO[] };
        error?: string;
      } | null;
      if (!res.ok || !data?.conversation) {
        throw new Error(data?.error || "Unable to load conversation.");
      }
      setActiveConversationId(data.conversation.id);
      setMessages(data.conversation.messages);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load conversation."
      );
    }
  };

  const handleNewConversation = () => {
    abortRef.current?.abort();
    setActiveConversationId(null);
    setMessages([]);
    setStreamingText("");
    setStreamingPlan(null);
    setStreamingContext(null);
    setError(null);
    setShowHistory(false);
  };

  const handleRenameSubmit = async (conversationId: string) => {
    const clean = renameDraft.trim();
    if (!clean) return;
    try {
      const res = await fetch(
        `/api/projects/${project.id}/agent/conversations/${conversationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: clean }),
        }
      );
      if (res.ok) {
        setConversations((prev) =>
          prev.map((c) => (c.id === conversationId ? { ...c, title: clean } : c))
        );
      }
    } finally {
      setRenamingId(null);
      setRenameDraft("");
    }
  };

  const handleDeleteConversation = async (conversationId: string) => {
    try {
      const res = await fetch(
        `/api/projects/${project.id}/agent/conversations/${conversationId}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setConversations((prev) => prev.filter((c) => c.id !== conversationId));
        if (activeConversationId === conversationId) {
          handleNewConversation();
        }
      }
    } catch {
      setError("Unable to delete conversation.");
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setStreaming(false);
  };

  const ingestFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const skipped: string[] = [];
    const next: ClientLocalFileContext[] = [];

    for (const file of incoming) {
      if (attachedFiles.length + next.length >= MAX_ATTACHED_FILES) {
        skipped.push(`${file.name} (max ${MAX_ATTACHED_FILES} files)`);
        continue;
      }
      const name = file.name;
      if (isSensitiveFileName(name)) {
        skipped.push(`${name} (sensitive file blocked)`);
        continue;
      }
      const ext = name.includes(".")
        ? name.slice(name.lastIndexOf(".") + 1).toLowerCase()
        : "";
      if (BLOCKED_BINARY_EXTS.has(ext)) {
        skipped.push(`${name} (binary file skipped)`);
        continue;
      }
      if (file.size > MAX_ATTACHED_BYTES * 2) {
        skipped.push(`${name} (exceeds 48 KB limit)`);
        continue;
      }
      try {
        const text = await file.text();
        if (text.includes("\0")) {
          skipped.push(`${name} (binary content skipped)`);
          continue;
        }
        const relPath =
          (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
          name;
        const truncated = text.length > MAX_ATTACHED_BYTES;
        next.push({
          path: relPath.replace(/\\/g, "/"),
          content: truncated ? text.slice(0, MAX_ATTACHED_BYTES) : text,
          truncated,
          size: file.size,
        });
      } catch {
        skipped.push(`${name} (unreadable)`);
      }
    }

    if (next.length > 0) {
      setAttachedFiles((prev) => {
        const map = new Map<string, ClientLocalFileContext>();
        for (const item of prev) map.set(item.path, item);
        for (const item of next) map.set(item.path, item);
        return Array.from(map.values()).slice(0, MAX_ATTACHED_FILES);
      });
    }
    if (skipped.length > 0) {
      setError(`Skipped ${skipped.join(", ")}.`);
    } else {
      setError(null);
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    const types = Array.from(e.dataTransfer.types);
    if (types.includes("Files") || types.includes("application/x-patch-file")) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const attachWorkspaceFilePath = async (filePath: string) => {
    if (!filePath) return;
    if (isSensitiveFileName(filePath.split("/").pop() ?? filePath)) {
      setError(`Skipped ${filePath} (sensitive file blocked).`);
      return;
    }
    if (!onResolveWorkspaceFile) return;

    setError(null);
    const result = await onResolveWorkspaceFile(filePath);
    if (!result.ok) {
      setError(result.error);
      return;
    }

    setAttachedFiles((prev) => {
      const map = new Map<string, ClientLocalFileContext>();
      for (const item of prev) map.set(item.path, item);
      map.set(result.file.path, result.file);
      return Array.from(map.values()).slice(0, MAX_ATTACHED_FILES);
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const workspacePath = e.dataTransfer.getData("application/x-patch-file");
    if (workspacePath) {
      void attachWorkspaceFilePath(workspacePath);
      return;
    }

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void ingestFiles(e.dataTransfer.files);
    }
  };

  const handleSend = async (overrideMessage?: string) => {
    const trimmed = (overrideMessage ?? input).trim();
    if (!trimmed || streaming) return;

    const filesToSend = overrideMessage ? [] : attachedFiles;
    setError(null);
    if (!overrideMessage) {
      setInput("");
      setAttachedFiles([]);
    }
    setStreaming(true);
    setStreamingText("");
    setStreamingPlan(null);
    setStreamingDecision(null);
    setStreamingContext(null);

    const tempUserMsg: AgentMessageDTO = {
      id: `temp-${Date.now()}`,
      conversationId: activeConversationId ?? "pending",
      role: "user",
      content: trimmed,
      metadata: null,
      contextSummary: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    // For LOCAL projects, gather a small subset of relevant files from the
    // active browser handle without permanently uploading them to Neon.
    let localFiles: ClientLocalFileContext[] | undefined;
    let localHandleActive = false;
    if (project.source === "LOCAL") {
      localHandleActive = hasActiveLocalHandle(project.id);
      if (localHandleActive) {
        const candidatePaths = selectLocalFilesForPrompt(trimmed, entries);
        const collected: ClientLocalFileContext[] = [];
        for (const p of candidatePaths) {
          const outcome = await readLocalProjectFile(project.id, p);
          if (outcome.status === "ok" && !outcome.file.isBinary) {
            collected.push({
              path: outcome.file.path,
              content: outcome.file.content.slice(0, 24 * 1024),
              truncated:
                outcome.file.truncated ||
                outcome.file.content.length > 24 * 1024,
              size: outcome.file.size,
            });
          }
        }
        if (collected.length > 0) localFiles = collected;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch(`/api/projects/${project.id}/agent/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          model: selectedModel,
          ...(activeConversationId
            ? { conversationId: activeConversationId }
            : {}),
          ...(project.source === "LOCAL"
            ? { localHandleActive, localFiles }
            : {}),
          ...(filesToSend.length > 0 ? { attachedFiles: filesToSend } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error || "Unable to reach PATCH Agent.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          const line = frame
            .split("\n")
            .find((l) => l.startsWith("data: "));
          if (!line) continue;

          let event: AgentStreamEvent;
          try {
            event = JSON.parse(line.slice(6)) as AgentStreamEvent;
          } catch {
            continue;
          }

          if (event.type === "meta") {
            setActiveConversationId(event.conversationId);
            setStreamingContext(event.contextSummary);
          } else if (event.type === "delta") {
            setStreamingText((prev) => prev + event.text);
          } else if (event.type === "plan") {
            setStreamingPlan(event.plan);
          } else if (event.type === "decision") {
            setStreamingDecision(event.decision);
          } else if (event.type === "task_plan") {
            setSelectedPlanId(event.taskPlanId);
            setPlanRefreshToken((v) => v + 1);
            void loadWorkflowPlans();
            setPanelTab("plans");
          } else if (event.type === "done") {
            setMessages((prev) => [...prev, event.assistantMessage]);
            setStreamingText("");
            setStreamingPlan(null);
            setStreamingDecision(null);
            setStreamingContext(null);
            void loadConversations();
          } else if (event.type === "error") {
            setError(event.message);
          }
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        return;
      }
      setError(
        err instanceof Error ? err.message : "Agent request failed unexpectedly."
      );
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <section
      aria-label="AI coding agent panel"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative flex min-h-[420px] flex-col overflow-hidden rounded-[14px] border border-white/75 bg-white/84 shadow-[0_8px_32px_-12px_rgba(17,17,16,0.16)] backdrop-blur-md lg:h-full lg:min-h-0"
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-[#111110] bg-[#faf9f6]/92 p-6 text-center backdrop-blur-[1px]">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#111110] text-[#faf9f6]">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-[13.5px] font-semibold text-[#111110]">
            Drop files to attach as context
          </p>
          <p className="text-[11.5px] text-[#5c5b55]">
            Read-only · up to {MAX_ATTACHED_FILES} text files (sensitive files blocked)
          </p>
        </div>
      )}
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0eee8] px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center font-serif text-[20px] font-normal leading-none tracking-[-0.01em] text-[#111110] sm:text-[22px]">
          <span className="truncate">PATCH Agent</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <div className="mr-0.5 inline-flex shrink-0 rounded-full border border-[#e8e6df] bg-[#faf9f6] p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setPanelTab("chat")}
              className={`whitespace-nowrap rounded-full px-2 py-0.5 transition-colors sm:px-2.5 ${panelTab === "chat"
                ? "bg-[#111110] text-[#faf9f6]"
                : "text-[#5c5b55] hover:text-[#111110]"
                }`}
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => {
                setPanelTab("plans");
                setPlanRefreshToken((v) => v + 1);
              }}
              className={`whitespace-nowrap rounded-full px-2 py-0.5 transition-colors sm:px-2.5 ${panelTab === "plans"
                ? "bg-[#111110] text-[#faf9f6]"
                : "text-[#5c5b55] hover:text-[#111110]"
                }`}
            >
              Plans
            </button>
            <button
              type="button"
              onClick={() => setPanelTab("run")}
              className={`whitespace-nowrap rounded-full px-2 py-0.5 transition-colors sm:px-2.5 ${panelTab === "run"
                ? "bg-[#111110] text-[#faf9f6]"
                : "text-[#5c5b55] hover:text-[#111110]"
                }`}
            >
              Run
            </button>
          </div>
          {panelTab === "chat" && (
            <>
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                title="Conversation history"
                aria-label="Toggle conversation history"
                className={`rounded-lg p-1.5 transition-colors ${showHistory
                  ? "bg-[#111110] text-[#faf9f6]"
                  : "text-[#5c5b55] hover:bg-[#f3f2ed] hover:text-[#111110]"
                  }`}
              >
                <History className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNewConversation}
                title="New conversation"
                aria-label="Start new conversation"
                className="rounded-lg p-1.5 text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {panelTab === "plans" ? (
        <TaskPlanPanel
          projectId={project.id}
          conversationId={activeConversationId}
          initialPlanId={selectedPlanId}
          refreshToken={planRefreshToken}
          onOpenFile={onOpenFile}
          onPlanUpdated={() => {
            void loadWorkflowPlans();
          }}
          onExecutionStarted={(execution) => {
            setSelectedExecutionId(execution.id);
            setSyncedExecution(execution);
            void loadWorkflowPlans();
            setPanelTab("run");
          }}
          onSwitchToChat={() => setPanelTab("chat")}
        />
      ) : panelTab === "run" ? (
        <ExecutionEnginePanel
          projectId={project.id}
          projectName={project.name}
          initialExecutionId={selectedExecutionId}
          plans={workflowPlans}
          onOpenFile={onOpenFile}
          onReviewPlan={(planId) => {
            setSelectedPlanId(planId);
            setPlanRefreshToken((v) => v + 1);
            setPanelTab("plans");
          }}
          onSwitchToChat={() => setPanelTab("chat")}
          onExecutionChange={(exec) => {
            if (exec?.id) {
              setSelectedExecutionId(exec.id);
              setSyncedExecution(exec);
            }
          }}
          onFileMutated={onFileMutated}
          onExplorerRefreshNeeded={onExplorerRefreshNeeded}
        />
      ) : (
        <>
          {/* Synchronized Execution Status Bar (matches Run tab state & elapsed time) */}
          {syncedExecution && (() => {
            const detailVerifications =
              "verifications" in syncedExecution
                ? syncedExecution.verifications
                : undefined;
            const detailTasks =
              "tasks" in syncedExecution ? syncedExecution.tasks : undefined;
            const detailEvents =
              "events" in syncedExecution ? syncedExecution.events : undefined;
            const displayStatus = getDisplayExecutionStatus({
              status: syncedExecution.status,
              verifications: detailVerifications,
            });
            const meta = getExecutionStatusMeta(displayStatus);
            const startIso = resolveExecutionStartTimestamp(syncedExecution);
            const startLabel = formatExecutionStartTime(startIso);
            const elapsedLabel = formatElapsedDuration(
              computeExecutionElapsedMs(syncedExecution, execNowMs)
            );
            const recoveryCount = computeRecoveryAttemptCount({
              tasks: detailTasks,
              events: detailEvents,
            });
            const verificationPhase = detailVerifications
              ? getVerificationPhaseSummary({ verifications: detailVerifications })
              : null;
            return (
              <button
                type="button"
                onClick={() => {
                  setSelectedExecutionId(syncedExecution.id);
                  setPanelTab("run");
                }}
                className="flex w-full flex-wrap items-center justify-between gap-2 border-b border-[#f0eee8] bg-[#faf9f6] px-3.5 py-2 text-left text-[11.5px] transition-colors hover:bg-[#f3f2ed]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${meta.className}`}
                  >
                    {meta.label}
                  </span>
                  <span className="truncate font-medium text-[#111110]">
                    {syncedExecution.title}
                  </span>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-x-2 text-[11px] text-[#6d6b63]">
                  {startLabel && <span>Started {startLabel}</span>}
                  <span className="font-mono tabular-nums">
                    Elapsed {elapsedLabel}
                  </span>
                  {verificationPhase?.status != null && (
                    <span>· {verificationPhase.label}</span>
                  )}
                  {recoveryCount > 0 && <span>· Recovery {recoveryCount}</span>}
                </div>
              </button>
            );
          })()}

          {/* History drawer */}
          {showHistory && (
            <div className="patch-scroll max-h-56 overflow-y-auto border-b border-[#f0eee8] bg-[#faf9f6] p-2.5">
              <div className="mb-1.5 flex items-center justify-between px-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#8b8980]">
                  Conversations ({conversations.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="rounded p-0.5 text-[#8b8980] hover:text-[#111110]"
                  aria-label="Close history"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              {conversations.length === 0 ? (
                <p className="px-1 py-2 text-[12px] text-[#8b8980]">
                  No conversations yet for this project.
                </p>
              ) : (
                <div className="space-y-1">
                  {conversations.map((conv) => (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-1 rounded-xl px-2 py-1.5 text-[12px] ${activeConversationId === conv.id
                        ? "bg-[#111110] text-[#faf9f6]"
                        : "hover:bg-white"
                        }`}
                    >
                      {renamingId === conv.id ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleRenameSubmit(conv.id);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-1"
                        >
                          <input
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            autoFocus
                            className="min-w-0 flex-1 rounded bg-white px-1.5 py-0.5 text-[11.5px] text-[#111110] focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded p-0.5 text-[#4f7e21]"
                            aria-label="Save title"
                          >
                            <Check className="h-3 w-3" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleSelectConversation(conv.id)}
                            className="min-w-0 flex-1 truncate text-left"
                          >
                            {conv.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(conv.id);
                              setRenameDraft(conv.title);
                            }}
                            aria-label={`Rename ${conv.title}`}
                            className={`rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 ${activeConversationId === conv.id
                              ? "text-[#b5b2a8] hover:text-white"
                              : "text-[#8b8980] hover:text-[#111110]"
                              }`}
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteConversation(conv.id)}
                            aria-label={`Delete ${conv.title}`}
                            className={`rounded p-0.5 opacity-0 transition-opacity group-hover:opacity-100 ${activeConversationId === conv.id
                              ? "text-[#b5b2a8] hover:text-white"
                              : "text-[#8b8980] hover:text-[#8f2d27]"
                              }`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Messages area */}
          <div
            ref={scrollRef}
            className="patch-scroll flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4"
          >
            {loadingInit ? (
              <div className="space-y-3" aria-busy="true">
                <div className="h-14 animate-pulse rounded-2xl bg-[#f3f2ed]" />
                <div className="h-20 animate-pulse rounded-2xl bg-[#f3f2ed]" />
              </div>
            ) : (
              <>
                {providerStatus && !providerStatus.configured && (
                  <div className="rounded-2xl border border-[#f2dca8] bg-[#fcf7e8] p-3 text-[12px] leading-relaxed text-[#705008]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      AI Provider Not Configured
                    </div>
                    <p className="mt-1">{providerStatus.setupMessage}</p>
                  </div>
                )}

                {messages.length === 0 && !streaming && liveInstalls.length === 0 && (
                  <div className="my-auto space-y-3 py-4 text-[12.5px]">
                    <div className="flex justify-center pb-1">
                      <svg
                        viewBox="0 0 120 110"
                        className="h-24 w-24 select-none"
                        role="img"
                        aria-label="Animated panda assistant"
                      >
                        <style>{`
                          @keyframes panda-bob {
                            0%, 100% { transform: translateY(0px); }
                            50% { transform: translateY(-3.5px); }
                          }
                          @keyframes panda-wave {
                            0%, 100% { transform: rotate(0deg); }
                            25% { transform: rotate(-18deg); }
                            50% { transform: rotate(6deg); }
                            75% { transform: rotate(-14deg); }
                          }
                          @keyframes panda-blink {
                            0%, 44%, 48%, 100% { transform: scaleY(1); }
                            46% { transform: scaleY(0.12); }
                          }
                          .panda-body-group {
                            animation: panda-bob 3s ease-in-out infinite;
                            transform-origin: 60px 92px;
                          }
                          .panda-paw-wave {
                            animation: panda-wave 2.6s ease-in-out infinite;
                            transform-origin: 92px 74px;
                          }
                          .panda-eye {
                            animation: panda-blink 4.2s ease-in-out infinite;
                            transform-box: fill-box;
                            transform-origin: center;
                          }
                        `}</style>
                        <ellipse cx="60" cy="100" rx="28" ry="5" fill="#e8e5dc" />
                        <g className="panda-body-group">
                          <circle cx="36" cy="28" r="11" fill="#1b1a17" />
                          <circle cx="36" cy="28" r="5" fill="#43413c" />
                          <circle cx="84" cy="28" r="11" fill="#1b1a17" />
                          <circle cx="84" cy="28" r="5" fill="#43413c" />
                          <ellipse cx="60" cy="82" rx="25" ry="20" fill="#ffffff" stroke="#e4e1d8" strokeWidth="1.5" />
                          <ellipse cx="60" cy="84" rx="14" ry="12" fill="#f5f3ec" />
                          <ellipse cx="35" cy="80" rx="8" ry="12" transform="rotate(18 35 80)" fill="#1b1a17" />
                          <g className="panda-paw-wave">
                            <ellipse cx="90" cy="64" rx="7.5" ry="13" transform="rotate(28 90 64)" fill="#1b1a17" />
                            <circle cx="94" cy="54" r="3" fill="#4a4842" />
                          </g>
                          <ellipse cx="47" cy="97" rx="9" ry="5.5" fill="#1b1a17" />
                          <ellipse cx="73" cy="97" rx="9" ry="5.5" fill="#1b1a17" />
                          <ellipse cx="60" cy="48" rx="30" ry="25" fill="#ffffff" stroke="#e4e1d8" strokeWidth="1.5" />
                          <ellipse cx="46" cy="47" rx="9" ry="7.5" transform="rotate(-14 46 47)" fill="#1b1a17" />
                          <ellipse cx="74" cy="47" rx="9" ry="7.5" transform="rotate(14 74 47)" fill="#1b1a17" />
                          <g className="panda-eye">
                            <circle cx="47" cy="46.5" r="3.4" fill="#ffffff" />
                            <circle cx="47.8" cy="46.5" r="1.7" fill="#111110" />
                            <circle cx="46.8" cy="45.3" r="0.9" fill="#ffffff" />
                          </g>
                          <g className="panda-eye">
                            <circle cx="73" cy="46.5" r="3.4" fill="#ffffff" />
                            <circle cx="72.2" cy="46.5" r="1.7" fill="#111110" />
                            <circle cx="73.2" cy="45.3" r="0.9" fill="#ffffff" />
                          </g>
                          <ellipse cx="38" cy="56" rx="4.5" ry="2.6" fill="#f3c5bf" opacity="0.7" />
                          <ellipse cx="82" cy="56" rx="4.5" ry="2.6" fill="#f3c5bf" opacity="0.7" />
                          <ellipse cx="60" cy="53" rx="3.8" ry="2.6" fill="#1b1a17" />
                          <path
                            d="M55 57.5 Q60 61.5 65 57.5"
                            fill="none"
                            stroke="#1b1a17"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                          />
                        </g>
                      </svg>
                    </div>
                    <p className="text-center font-medium text-[#111110]">
                      Ask about this codebase or plan a feature
                    </p>
                    <p className="text-center leading-relaxed text-[#5c5b55]">
                      Ask questions about your code, trace how files connect,
                      or draft step-by-step implementation plans using your
                      project&apos;s indexed context.
                    </p>
                    <div className="flex flex-col gap-1.5">
                      {[
                        "Explain how this project is structured.",
                        "Where is the main entry point and how does it work?",
                        "Plan how to add user settings to this project.",
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => setInput(prompt)}
                          className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3 py-2 text-left text-[12px] text-[#3b3a36] transition-colors hover:bg-[#f3f2ed]"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={
                      msg.role === "user"
                        ? "ml-8 rounded-2xl rounded-br-md bg-[#111110] px-4 py-3 text-[13.5px] leading-relaxed text-[#faf9f6]"
                        : "rounded-2xl rounded-bl-md border border-[#eceae2] bg-white px-4 py-3 text-[13.5px] leading-relaxed text-[#1b1a18]"
                    }
                  >
                    {msg.role === "assistant" ? (
                      <FormattedMessage content={msg.content} />
                    ) : (
                      <div className="whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    )}
                    {msg.role === "assistant" && msg.metadata?.plan && (
                      <PlanCard
                        plan={msg.metadata.plan}
                        taskPlanId={msg.metadata.taskPlanId}
                        onOpenFile={onOpenFile}
                        onOpenTaskPlan={(planId) => {
                          setSelectedPlanId(planId);
                          setPanelTab("plans");
                        }}
                      />
                    )}
                    {msg.role === "assistant" && msg.metadata?.decision && (
                      <DecisionCard
                        projectId={project.id}
                        decision={msg.metadata.decision}
                        onOpenFile={onOpenFile}
                        onResolved={(updated, info) => {
                          setMessages((prev) =>
                            prev.map((m) =>
                              m.id === msg.id
                                ? {
                                    ...m,
                                    metadata: {
                                      ...(m.metadata ?? {}),
                                      decision: updated,
                                      decisionId: updated.id,
                                    },
                                  }
                                : m
                            )
                          );
                          if (info?.executionUpdated && updated.executionId) {
                            setSelectedExecutionId(updated.executionId);
                          }
                          const followUp = buildDecisionFollowUpPrompt(updated);
                          void handleSend(followUp);
                        }}
                      />
                    )}
                    {msg.role === "assistant" && msg.contextSummary && (
                      <ContextFooter
                        summary={msg.contextSummary}
                        onOpenFile={onOpenFile}
                      />
                    )}
                  </div>
                ))}

                {liveInstalls.map((snapshot) => (
                  <DependencyInstallCard
                    key={snapshot.executionId}
                    snapshot={snapshot}
                    onOpenTerminal={onOpenTerminal}
                  />
                ))}

                {streaming && (
                  <div className="mr-2 rounded-2xl rounded-bl-md border border-[#eceae2] bg-white px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[#1b1a18]">
                    {streamingText ? (
                      <FormattedMessage content={streamingText} />
                    ) : (
                      <div className="flex items-center gap-2 text-[#5c5b55]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Inspecting project context...
                      </div>
                    )}
                    {streamingPlan && (
                      <PlanCard plan={streamingPlan} onOpenFile={onOpenFile} />
                    )}
                    {streamingDecision && (
                      <DecisionCard
                        projectId={project.id}
                        decision={streamingDecision}
                        onOpenFile={onOpenFile}
                        onResolved={(updated) => setStreamingDecision(updated)}
                      />
                    )}
                    {streamingContext && (
                      <ContextFooter
                        summary={streamingContext}
                        onOpenFile={onOpenFile}
                      />
                    )}
                  </div>
                )}

                {error && (
                  <div className="flex items-start gap-2 rounded-2xl border border-[#f2d0cd] bg-[#fbeceb] px-3 py-2.5 text-[12px] text-[#8f2d27]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Hidden file input for composer attachment button */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              if (e.target.files) {
                void ingestFiles(e.target.files);
              }
              e.target.value = "";
            }}
          />

          {/* AI Prompt Composer with Model Selector */}
          <AiPromptComposer
            value={input}
            onChange={setInput}
            onSubmit={() => void handleSend()}
            onStop={handleStop}
            streaming={streaming}
            selectedModel={selectedModel}
            configuredModel={providerStatus?.model ?? null}
            onModelChange={setSelectedModel}
            attachedFiles={attachedFiles}
            onRemoveFile={(filePath) =>
              setAttachedFiles((prev) => prev.filter((f) => f.path !== filePath))
            }
            onAttachClick={() => fileInputRef.current?.click()}
            maxAttachedFiles={MAX_ATTACHED_FILES}
          />
        </>
      )}
    </section>
  );
}
