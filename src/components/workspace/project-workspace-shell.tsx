"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Code2,
  Copy,
  ExternalLink,
  FileDiff,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  Globe,
  History,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ScanSearch,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { GitHubIcon } from "@/components/auth/auth-icons";
import {
  ExplorerFileIcon,
  ExplorerFolderIcon,
  LanguageIcon,
  PackageManagerIcon,
} from "@/components/workspace/file-icons";
import { WorkspaceHeader } from "@/components/workspace/workspace-header";
import { CodebaseIntelligencePanel } from "@/components/workspace/codebase-intelligence-panel";
import { AgentPanel } from "@/components/workspace/agent-panel";
import { FileDiffViewer } from "@/components/workspace/file-diff-viewer";
import { FileHistoryPanel } from "@/components/workspace/file-history-panel";
import { ChangeSetsPanel } from "@/components/workspace/change-sets-panel";
import { VerificationPanel } from "@/components/workspace/verification-panel";
import { RecoveryPanel } from "@/components/workspace/recovery-panel";
import { EngineeringReviewPanel } from "@/components/workspace/engineering-review-panel";
import { TerminalPanel } from "@/components/workspace/terminal-panel";
import { PreviewPanel } from "@/components/workspace/preview-panel";
import { generateFileDiff } from "@/lib/agent/tools/diff/diff-generator";
import type { FileDiffResult } from "@/lib/agent/tools/diff/diff-types";
import { computeContentFingerprint } from "@/lib/agent/tools/security/file-security";
import { LocalFileOperationAdapter } from "@/lib/agent/tools/adapters/local-file-operations";
import {
  applyAgentFileMutationToTree,
  diffFileTrees,
  evaluateOpenTabRefresh,
  normalizeExplorerTree,
  pruneExpandedDirs,
  shouldApplyRefreshResponse,
  type AgentFileMutationEvent,
  type EditorRefreshConflict,
  type ExplorerFileSnapshot,
} from "@/lib/projects/explorer-sync";
import {
  buildFileOpDedupeKey,
  canExposeUndo,
  executeLocalUndo,
  formatFileOpErrorMessage,
  formatFileOpSuccessMessage,
  type ReversibleFileOperation,
} from "@/lib/agent/tools/client/file-operation-notifications";
import type { OperationActivityEvent } from "@/lib/agent/tools/types/file-operation-types";
import { EditorContentSkeleton } from "@/components/skeletons";
import { useAnimatedToast } from "@/components/ui/animated-toast";
import { CloudShader } from "@/components/ui/cloud-shader";
import type { WorkspaceUserSummary } from "@/components/workspace/user-profile-menu";
import {
  createLocalProjectEntry,
  deleteLocalProjectEntry,
  getActiveLocalHandle,
  hasActiveLocalHandle,
  readLocalProjectFile,
  requestSavedLocalHandlePermission,
  setLocalProjectFiles,
  setLocalProjectHandle,
  writeLocalProjectFile,
  writeProjectSnapshotToFolder,
} from "@/lib/local-file-store";
import {
  classifyDirectoryPickerError,
  type DirectoryPickerWindow,
} from "@/lib/local-project-scanner";
import { getTemplateFileContent } from "@/lib/project-templates";
import type { FileTreeNode, ProjectDTO } from "@/lib/project-types";
import type { UnifiedProjectSession } from "@/lib/projects/types";

interface ProjectWorkspaceShellProps {
  user: WorkspaceUserSummary;
  project: ProjectDTO;
  session?: UnifiedProjectSession;
}

interface TreeItem {
  name: string;
  path: string;
  type: "file" | "dir";
  children: TreeItem[];
}

interface LoadedFile {
  path: string;
  content: string;
  size: number;
  isBinary: boolean;
  truncated: boolean;
}

function buildNestedTree(flat: FileTreeNode[]): TreeItem[] {
  const root: TreeItem[] = [];
  const dirMap = new Map<string, TreeItem>();
  const fileSet = new Set<string>();

  const ensureDir = (dirPath: string): TreeItem => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;

    const parts = dirPath.split("/");
    const name = parts[parts.length - 1] || dirPath;
    const node: TreeItem = { name, path: dirPath, type: "dir", children: [] };
    dirMap.set(dirPath, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parentPath = parts.slice(0, -1).join("/");
      const parent = ensureDir(parentPath);
      parent.children.push(node);
    }
    return node;
  };

  for (const entry of flat) {
    if (entry.type === "dir") {
      ensureDir(entry.path);
    } else {
      if (fileSet.has(entry.path)) continue;
      fileSet.add(entry.path);
      const parts = entry.path.split("/");
      const name = parts[parts.length - 1] || entry.name;
      const fileNode: TreeItem = {
        name,
        path: entry.path,
        type: "file",
        children: [],
      };
      if (parts.length === 1) {
        root.push(fileNode);
      } else {
        const parentPath = parts.slice(0, -1).join("/");
        const parent = ensureDir(parentPath);
        parent.children.push(fileNode);
      }
    }
  }

  const sortRecursive = (items: TreeItem[]) => {
    items.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const item of items) {
      if (item.children.length > 0) sortRecursive(item.children);
    }
  };

  sortRecursive(root);
  return root;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ProjectWorkspaceShell({
  user,
  project,
  session,
}: ProjectWorkspaceShellProps) {
  const virtualWritable = Boolean(session?.runtime.virtualStorage?.writeFiles);
  const isEditable =
    session !== undefined
      ? virtualWritable || session.source === "local"
      : project.source === "CREATED" || project.source === "LOCAL";
  const [entries, setEntries] = useState<FileTreeNode[]>(
    () => project.fileTree ?? []
  );
  const configFiles = project.configFiles ?? [];
  const languageEntries = project.languages
    ? Object.entries(project.languages).sort((a, b) => b[1] - a[1])
    : [];

  const nestedTree = useMemo(() => buildNestedTree(entries), [entries]);
  const [treeFilter, setTreeFilter] = useState("");
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    for (const item of buildNestedTree(project.fileTree ?? [])) {
      if (item.type === "dir" && (item.name === "src" || item.name === "app")) {
        initial.add(item.path);
      }
    }
    return initial;
  });

  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<string>("__overview__");
  const [fileCache, setFileCache] = useState<Record<string, LoadedFile>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingPath, setSavingPath] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [fileFingerprints, setFileFingerprints] = useState<Record<string, string | null>>({});
  const [pendingDiff, setPendingDiff] = useState<{
    filePath: string;
    proposedContent: string;
    diff: FileDiffResult;
  } | null>(null);
  const [activityEvents, setActivityEvents] = useState<OperationActivityEvent[]>([]);
  const [historyRefreshToken, setHistoryRefreshToken] = useState(0);
  const [previewViewResetKey, setPreviewViewResetKey] = useState(0);
  const [moreTabsOpen, setMoreTabsOpen] = useState(false);
  const moreTabsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!moreTabsOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (moreTabsRef.current && !moreTabsRef.current.contains(e.target as Node)) {
        setMoreTabsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreTabsOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreTabsOpen]);

  const pushActivity = (event: Omit<OperationActivityEvent, "id" | "timestamp">) => {
    setActivityEvents((prev) =>
      [
        {
          ...event,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          timestamp: new Date().toISOString(),
        },
        ...prev,
      ].slice(0, 50)
    );
  };
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [syncedFolderName, setSyncedFolderName] = useState<string | null>(null);
  const [refreshingGitHub, setRefreshingGitHub] = useState(false);
  const refreshingGitHubRef = useRef(false);
  const [refreshingExplorer, setRefreshingExplorer] = useState(false);
  const refreshingExplorerRef = useRef(false);
  const refreshRequestIdRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const lastSilentRefreshAtRef = useRef(0);
  const [localSyncActive, setLocalSyncActive] = useState(false);
  const [refreshConflicts, setRefreshConflicts] = useState<
    Record<string, EditorRefreshConflict>
  >({});
  const [explorerReconnectBanner, setExplorerReconnectBanner] = useState<{
    message: string;
    hasSavedHandle: boolean;
    folderName?: string;
  } | null>(null);
  const [creatingMode, setCreatingMode] = useState<"file" | "dir" | null>(null);
  const [creatingPath, setCreatingPath] = useState("");
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);
  const [loadingPath, setLoadingPath] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [localReconnect, setLocalReconnect] = useState<{
    needed: boolean;
    hasSavedHandle: boolean;
    folderName?: string;
  } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const { addToast } = useAnimatedToast();
  const reconnectInputRef = useRef<HTMLInputElement | null>(null);

  const sourceLabel =
    project.source === "GITHUB"
      ? "GitHub"
      : project.source === "LOCAL"
        ? "Local folder"
        : "Created in PATCH";

  const sourceIcon =
    project.source === "GITHUB" ? (
      <GitHubIcon className="h-3.5 w-3.5" />
    ) : project.source === "LOCAL" ? (
      <Folder className="h-3.5 w-3.5" />
    ) : (
      <Plus className="h-3.5 w-3.5" />
    );

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const loadLocalFile = async (filePath: string) => {
    setLoadingPath(filePath);
    setFileError(null);
    setLocalReconnect(null);
    try {
      const result = await readLocalProjectFile(project.id, filePath);
      if (result.status === "ok") {
        setFileCache((prev) => ({ ...prev, [filePath]: result.file }));
        if (!result.file.isBinary && !result.file.truncated) {
          const fp = await computeContentFingerprint(result.file.content);
          setFileFingerprints((prev) => ({ ...prev, [filePath]: fp }));
        }
      } else if (result.status === "needs_reconnect") {
        setLocalReconnect({
          needed: true,
          hasSavedHandle: result.hasSavedHandle,
          folderName: result.folderName,
        });
      } else {
        setFileError(result.error);
      }
    } finally {
      setLoadingPath(null);
    }
  };

  const handleOpenFile = async (filePath: string) => {
    setActiveTab(filePath);
    setFileError(null);
    setLocalReconnect(null);
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));

    if (fileCache[filePath]) {
      return;
    }

    if (project.source === "LOCAL") {
      await loadLocalFile(filePath);
      return;
    }

    if (project.source === "CREATED") {
      setLoadingPath(filePath);
      try {
        const params = new URLSearchParams({ path: filePath });
        const res = await fetch(
          `/api/projects/${project.id}/file?${params.toString()}`,
          { cache: "no-store" }
        );
        const data = (await res.json().catch(() => null)) as {
          file?: LoadedFile;
          error?: string;
        } | null;

        if (res.ok && data?.file) {
          setFileCache((prev) => ({
            ...prev,
            [filePath]: data.file as LoadedFile,
          }));
          if (!data.file.isBinary && !data.file.truncated) {
            const fp = await computeContentFingerprint(data.file.content);
            setFileFingerprints((prev) => ({ ...prev, [filePath]: fp }));
          }
          return;
        }

        // Graceful fallback to starter content if API fails
        const fallback = getTemplateFileContent(
          project.template,
          filePath,
          project.name
        );
        if (fallback !== null) {
          setFileCache((prev) => ({
            ...prev,
            [filePath]: {
              path: filePath,
              content: fallback,
              size: new TextEncoder().encode(fallback).length,
              isBinary: false,
              truncated: false,
            },
          }));
        } else {
          setFileError(data?.error || `Unable to open "${filePath}".`);
        }
      } catch {
        const fallback = getTemplateFileContent(
          project.template,
          filePath,
          project.name
        );
        if (fallback !== null) {
          setFileCache((prev) => ({
            ...prev,
            [filePath]: {
              path: filePath,
              content: fallback,
              size: new TextEncoder().encode(fallback).length,
              isBinary: false,
              truncated: false,
            },
          }));
        } else {
          setFileError("Network error while loading file.");
        }
      } finally {
        setLoadingPath(null);
      }
      return;
    }

    if (project.source !== "GITHUB") {
      setFileError("Unable to preview this file source.");
      return;
    }

    setLoadingPath(filePath);
    try {
      const params = new URLSearchParams({ path: filePath });
      const res = await fetch(
        `/api/projects/${project.id}/file?${params.toString()}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => null)) as {
        file?: LoadedFile;
        error?: string;
      } | null;

      if (!res.ok || !data?.file) {
        setFileError(data?.error || "Unable to load file content.");
        return;
      }

      setFileCache((prev) => ({ ...prev, [filePath]: data.file as LoadedFile }));
    } catch {
      setFileError("Network error while reading file.");
    } finally {
      setLoadingPath(null);
    }
  };

  const handleReconnectLocalFolder = async () => {
    setFileError(null);
    setTreeError(null);
    const hasSavedHandle =
      localReconnect?.hasSavedHandle ??
      explorerReconnectBanner?.hasSavedHandle ??
      false;
    if (hasSavedHandle) {
      setReconnecting(true);
      const permission = await requestSavedLocalHandlePermission(project.id);
      setReconnecting(false);
      if (permission === "granted") {
        setLocalReconnect(null);
        setExplorerReconnectBanner(null);
        if (activeTab !== "__overview__" && activeTab !== "__intelligence__" && activeTab !== "__history__" && activeTab !== "__changes__" && activeTab !== "__verification__" && activeTab !== "__recovery__") {
          await loadLocalFile(activeTab);
        }
        await handleRefreshExplorerFiles();
        return;
      }
      if (permission === "denied") {
        setFileError(
          "Read permission was denied. Click Reconnect folder to choose the folder again."
        );
        setLocalReconnect({ needed: true, hasSavedHandle: false });
        setExplorerReconnectBanner({
          message: "Read permission was denied. Reconnect the folder to refresh files.",
          hasSavedHandle: false,
          folderName: project.localFolderName || project.name,
        });
        return;
      }
    }

    const win = window as unknown as DirectoryPickerWindow;
    if (
      window.isSecureContext &&
      typeof win.showDirectoryPicker === "function"
    ) {
      try {
        const handle = await win.showDirectoryPicker({ mode: "read" });
        setLocalProjectHandle(project.id, handle);
        setLocalReconnect(null);
        setExplorerReconnectBanner(null);
        if (activeTab !== "__overview__" && activeTab !== "__intelligence__" && activeTab !== "__history__" && activeTab !== "__changes__" && activeTab !== "__verification__" && activeTab !== "__recovery__") {
          await loadLocalFile(activeTab);
        }
        await handleRefreshExplorerFiles();
      } catch (err) {
        const message = classifyDirectoryPickerError(err);
        if (message) setFileError(message);
      }
      return;
    }

    reconnectInputRef.current?.click();
  };

  const handleReconnectInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const firstRel = files[0].webkitRelativePath || files[0].name;
    const folderName = firstRel.split("/")[0] || project.localFolderName || project.name;
    setLocalProjectFiles(project.id, files, folderName);
    event.target.value = "";
    setLocalReconnect(null);
    setExplorerReconnectBanner(null);

    if (activeTab !== "__overview__" && activeTab !== "__intelligence__" && activeTab !== "__history__" && activeTab !== "__changes__" && activeTab !== "__verification__" && activeTab !== "__recovery__" && activeTab !== "__terminal__" && activeTab !== "__preview__") {
      await loadLocalFile(activeTab);
    }
  };

  const handleCloseTab = (filePath: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((p) => p !== filePath);
      if (activeTab === filePath) {
        setActiveTab(next.length > 0 ? next[next.length - 1] : "__overview__");
        setFileError(null);
        setLocalReconnect(null);
      }
      return next;
    });
  };

  const activeFile =
    activeTab !== "__overview__" ? fileCache[activeTab] ?? null : null;

  const activeContent =
    activeFile !== null
      ? drafts[activeFile.path] !== undefined
        ? drafts[activeFile.path]
        : activeFile.content
      : "";

  const isDirty =
    isEditable &&
    activeFile !== null &&
    drafts[activeFile.path] !== undefined &&
    drafts[activeFile.path] !== activeFile.content;

  const logLocalHistory = (payload: {
    operation:
      | "create_file"
      | "edit_file"
      | "delete_file"
      | "rename_file"
      | "create_directory"
      | "rollback";
    status: "applied" | "failed" | "conflict" | "rejected" | "rolled_back";
    path: string;
    newPath?: string;
    summary: string;
    previousFingerprint?: string | null;
    newFingerprint?: string | null;
    previousSize?: number | null;
    newSize?: number | null;
    diffStats?: {
      addedLines: number;
      removedLines: number;
      modifiedLines: number;
      hunkCount: number;
      isNewFile?: boolean;
      isDeletedFile?: boolean;
      isRename?: boolean;
    } | null;
    errorCode?: string | null;
    errorMessage?: string | null;
  }) => {
    const sanitizedPayload = {
      ...payload,
      summary: payload.summary.slice(0, 300),
      errorMessage: payload.errorMessage ? payload.errorMessage.slice(0, 500) : payload.errorMessage,
    };
    void fetch(`/api/projects/${project.id}/files/history`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sanitizedPayload),
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: string;
            code?: string;
          } | null;
          const errMsg =
            data?.error || `Failed to record file operation history (HTTP ${res.status}).`;
          console.error("[files/history] Failed to persist local audit log:", errMsg);
          addToast({
            dedupeKey: `history-persist-error:${payload.operation}:${payload.path}`,
            title: "History audit log failed",
            message: errMsg,
            type: "warning",
            duration: 5000,
          });
          return;
        }
        setHistoryRefreshToken((n) => n + 1);
      })
      .catch((err) => {
        const errMsg =
          err instanceof Error
            ? err.message
            : "Network error while recording file operation history.";
        console.error("[files/history] Failed to persist local audit log:", errMsg);
        addToast({
          dedupeKey: `history-persist-error:${payload.operation}:${payload.path}`,
          title: "History audit log failed",
          message: errMsg,
          type: "warning",
          duration: 5000,
        });
      });
  };

  const refreshOpenFileContent = async (filePath: string) => {
    if (project.source === "LOCAL") {
      const res = await readLocalProjectFile(project.id, filePath);
      if (res.status === "ok") {
        setFileCache((prev) => ({ ...prev, [filePath]: res.file }));
        if (!res.file.isBinary && !res.file.truncated) {
          const fp = await computeContentFingerprint(res.file.content);
          setFileFingerprints((prev) => ({ ...prev, [filePath]: fp }));
        }
        setDrafts((prev) => {
          const copy = { ...prev };
          delete copy[filePath];
          return copy;
        });
      }
      return;
    }

    if (project.source === "CREATED") {
      const params = new URLSearchParams({ path: filePath });
      const res = await fetch(
        `/api/projects/${project.id}/file?${params.toString()}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => null)) as {
        file?: LoadedFile;
      } | null;
      if (res.ok && data?.file) {
        setFileCache((prev) => ({ ...prev, [filePath]: data.file as LoadedFile }));
        if (!data.file.isBinary && !data.file.truncated) {
          const fp = await computeContentFingerprint(data.file.content);
          setFileFingerprints((prev) => ({ ...prev, [filePath]: fp }));
        }
        setDrafts((prev) => {
          const copy = { ...prev };
          delete copy[filePath];
          return copy;
        });
      }
    }
  };

  const notifyFileOpError = (
    operation: Parameters<typeof formatFileOpErrorMessage>[0],
    targetPath: string,
    code?: string | null,
    detail?: string | null
  ) => {
    const formatted = formatFileOpErrorMessage(operation, code, detail);
    addToast({
      dedupeKey: buildFileOpDedupeKey(
        operation,
        targetPath,
        formatted.type === "warning" ? "warning" : "error"
      ),
      title: formatted.title,
      message: formatted.message,
      type: formatted.type,
      duration: 5500,
    });
  };

  const handleUndoOperation = async (params: {
    operation: ReversibleFileOperation;
    path: string;
    newPath?: string;
    operationId?: string | null;
    previousContent?: string;
    previousFingerprint?: string | null;
    expectedCurrentFingerprint?: string | null;
  }) => {
    if (project.source === "GITHUB") return;

    if (project.source === "LOCAL") {
      const undoRes = await executeLocalUndo(project.id, {
        operationId: params.operationId ?? undefined,
        operation: params.operation,
        path: params.path,
        newPath: params.newPath,
        previousContent: params.previousContent,
        previousFingerprint: params.previousFingerprint,
        expectedCurrentFingerprint: params.expectedCurrentFingerprint,
      });

      if (!undoRes.success) {
        if (undoRes.needsReconnect) {
          setLocalReconnect({
            needed: true,
            hasSavedHandle: true,
            folderName: project.localFolderName || project.name,
          });
        }
        notifyFileOpError("revert_change", params.path, undoRes.code, undoRes.message);
        pushActivity({
          operation: "revert_change",
          path: params.path,
          status: undoRes.code === "VERSION_CONFLICT" ? "conflict" : "error",
          message: undoRes.message,
        });
        logLocalHistory({
          operation: "rollback",
          status: undoRes.code === "VERSION_CONFLICT" ? "conflict" : "failed",
          path: params.path,
          newPath: params.newPath,
          summary: undoRes.message,
          errorCode: undoRes.code ?? null,
          errorMessage: undoRes.message,
        });
        return;
      }

      if (undoRes.removedPath && undoRes.removedType) {
        const removed = undoRes.removedPath;
        const removedType = undoRes.removedType;
        const matchesRemoved = (p: string) =>
          p === removed || (removedType === "dir" && p.startsWith(`${removed}/`));
        mutationSeqRef.current += 1;
        setEntries((prev) => prev.filter((n) => !matchesRemoved(n.path)));
        setOpenTabs((prev) => {
          const next = prev.filter((p) => !matchesRemoved(p));
          if (activeTab !== "__overview__" && matchesRemoved(activeTab)) {
            setActiveTab(next.length > 0 ? next[next.length - 1] : "__overview__");
          }
          return next;
        });
        setFileCache((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
      }

      if (undoRes.renameRestore) {
        const { from, to } = undoRes.renameRestore;
        setEntries((prev) =>
          prev
            .map((n) =>
              n.path === from
                ? { ...n, path: to, name: to.split("/").pop() || to }
                : n
            )
            .sort((a, b) => a.path.localeCompare(b.path))
        );
        setOpenTabs((prev) => prev.map((p) => (p === from ? to : p)));
        if (activeTab === from) setActiveTab(to);
        setFileCache((prev) => {
          const copy = { ...prev };
          if (copy[from]) {
            copy[to] = { ...copy[from], path: to };
            delete copy[from];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          if (copy[from] !== undefined) {
            copy[to] = undoRes.currentFingerprint ?? copy[from];
            delete copy[from];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          if (copy[from] !== undefined) {
            copy[to] = copy[from];
            delete copy[from];
          }
          return copy;
        });
      } else if (undoRes.restoredPath && undoRes.restoredContent !== undefined) {
        const restored = undoRes.restoredPath;
        const size = new TextEncoder().encode(undoRes.restoredContent).length;
        const parts = restored.split("/");
        setEntries((prev) => {
          const map = new Map(prev.map((n) => [n.path, n]));
          for (let i = 1; i < parts.length; i++) {
            const parent = parts.slice(0, i).join("/");
            if (!map.has(parent)) {
              map.set(parent, {
                path: parent,
                name: parent.split("/").pop() || parent,
                type: "dir",
              });
            }
          }
          map.set(restored, {
            path: restored,
            name: parts[parts.length - 1] || restored,
            type: "file",
            size,
          });
          return Array.from(map.values()).sort((a, b) =>
            a.path.localeCompare(b.path)
          );
        });
        setFileCache((prev) => ({
          ...prev,
          [restored]: {
            path: restored,
            content: undoRes.restoredContent!,
            size,
            isBinary: false,
            truncated: false,
          },
        }));
        setFileFingerprints((prev) => ({
          ...prev,
          [restored]: undoRes.currentFingerprint ?? null,
        }));
        setDrafts((prev) => {
          const copy = { ...prev };
          delete copy[restored];
          return copy;
        });
        setPendingDiff((curr) => (curr?.filePath === restored ? null : curr));
      }

      logLocalHistory({
        operation: "rollback",
        status: "applied",
        path: params.path,
        newPath: params.newPath,
        summary: undoRes.message,
        previousFingerprint: params.expectedCurrentFingerprint ?? null,
        newFingerprint: undoRes.currentFingerprint ?? null,
      });
      pushActivity({
        operation: "revert_change",
        path: params.path,
        status: "rolled_back",
        message: undoRes.message,
      });
      addToast({
        dedupeKey: buildFileOpDedupeKey("rollback", params.path, "rolled_back"),
        message: undoRes.message,
        type: "success",
        duration: 3500,
      });
      return;
    }

    // CREATED project: execute real transactional rollback via Stage 5 rollback endpoint
    if (!params.operationId) {
      notifyFileOpError(
        "revert_change",
        params.path,
        "ROLLBACK_UNAVAILABLE",
        "No operation record is available to undo this change."
      );
      return;
    }

    try {
      const res = await fetch(`/api/projects/${project.id}/files/rollback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operationId: params.operationId,
          confirmRollback: true,
          expectedCurrentFingerprint: params.expectedCurrentFingerprint ?? undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        fileTree?: FileTreeNode[];
        operationId?: string;
        currentVersion?: string | null;
        error?: string | { code?: string; message?: string };
      } | null;

      if (!res.ok || data?.success === false) {
        const errCode = typeof data?.error === "object" ? data.error?.code : undefined;
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || "Rollback could not be completed.";
        notifyFileOpError("revert_change", params.path, errCode, errMsg);
        pushActivity({
          operation: "revert_change",
          path: params.path,
          status: errCode === "VERSION_CONFLICT" ? "conflict" : "error",
          message: errMsg,
        });
        return;
      }

      if (data?.fileTree) {
        mutationSeqRef.current += 1;
        setEntries(data.fileTree);
      }

      if (params.operation === "create_file" || params.operation === "create_directory") {
        const removed = params.path;
        const matchesRemoved = (p: string) =>
          p === removed ||
          (params.operation === "create_directory" && p.startsWith(`${removed}/`));
        setOpenTabs((prev) => {
          const next = prev.filter((p) => !matchesRemoved(p));
          if (activeTab !== "__overview__" && matchesRemoved(activeTab)) {
            setActiveTab(next.length > 0 ? next[next.length - 1] : "__overview__");
          }
          return next;
        });
        setFileCache((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesRemoved(key)) delete copy[key];
          }
          return copy;
        });
      } else if (params.operation === "rename_file" && params.newPath) {
        const from = params.newPath;
        const to = params.path;
        setOpenTabs((prev) => prev.map((p) => (p === from ? to : p)));
        if (activeTab === from) setActiveTab(to);
        setFileCache((prev) => {
          const copy = { ...prev };
          if (copy[from]) {
            copy[to] = { ...copy[from], path: to };
            delete copy[from];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          if (copy[from] !== undefined) {
            copy[to] = data?.currentVersion ?? copy[from];
            delete copy[from];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          if (copy[from] !== undefined) {
            copy[to] = copy[from];
            delete copy[from];
          }
          return copy;
        });
      } else {
        // edit_file or delete_file: refresh content from server so editor stays accurate
        setPendingDiff((curr) => (curr?.filePath === params.path ? null : curr));
        if (
          openTabs.includes(params.path) ||
          activeTab === params.path ||
          fileCache[params.path] !== undefined
        ) {
          await refreshOpenFileContent(params.path);
        }
      }

      setHistoryRefreshToken((n) => n + 1);
      const revertedMsg = formatFileOpSuccessMessage("revert_change", params.path);
      pushActivity({
        operation: "revert_change",
        path: params.path,
        status: "rolled_back",
        operationId: data?.operationId,
        message: revertedMsg,
      });
      addToast({
        dedupeKey: buildFileOpDedupeKey("rollback", params.path, "rolled_back"),
        message: revertedMsg,
        type: "success",
        duration: 3500,
      });
    } catch {
      notifyFileOpError(
        "revert_change",
        params.path,
        "INTERNAL_ERROR",
        "Network error while reverting changes."
      );
    }
  };

  const notifyFileOpSuccess = (params: {
    operation: ReversibleFileOperation | "delete_directory";
    path: string;
    newPath?: string;
    operationId?: string | null;
    previousContent?: string;
    previousFingerprint?: string | null;
    expectedCurrentFingerprint?: string | null;
    reversible?: boolean;
  }) => {
    const message = formatFileOpSuccessMessage(
      params.operation,
      params.path,
      params.newPath
    );
    const allowUndo = canExposeUndo({
      source: project.source,
      operation: params.operation,
      operationId: params.operationId,
      reversible: params.reversible,
    });

    addToast({
      dedupeKey: buildFileOpDedupeKey(params.operation, params.path, "success"),
      message,
      type: "success",
      duration: allowUndo ? 7000 : 3500,
      ...(allowUndo
        ? {
            action: {
              label: "Undo",
              icon: "undo" as const,
              onClick: () =>
                handleUndoOperation({
                  operation: params.operation as ReversibleFileOperation,
                  path: params.path,
                  newPath: params.newPath,
                  operationId: params.operationId,
                  previousContent: params.previousContent,
                  previousFingerprint: params.previousFingerprint,
                  expectedCurrentFingerprint: params.expectedCurrentFingerprint,
                }),
            },
          }
        : {}),
    });
  };

  const startCreate = (mode: "file" | "dir", prefix = "") => {
    setCreatingMode(mode);
    setCreatingPath(prefix ? `${prefix}/` : "");
    setTreeError(null);
    window.setTimeout(() => {
      createInputRef.current?.focus();
    }, 0);
  };

  const cancelCreate = () => {
    setCreatingMode(null);
    setCreatingPath("");
    setTreeError(null);
  };

  const submitCreate = async () => {
    if (!creatingMode || creatingBusy) return;
    const raw = creatingPath.trim();
    if (!raw) {
      cancelCreate();
      return;
    }

    const opName = creatingMode === "dir" ? "create_directory" : "create_file";
    setCreatingBusy(true);
    setTreeError(null);
    try {
      if (project.source === "LOCAL") {
        const localAdapter = new LocalFileOperationAdapter(project.id);
        const result =
          creatingMode === "dir"
            ? await localAdapter.createDirectory(raw)
            : await localAdapter.createFile(raw, "");

        if (!result.success) {
          if (result.error?.code === "SOURCE_DISCONNECTED") {
            setTreeError("Reconnect your local folder first to create files or folders.");
            setLocalReconnect({
              needed: true,
              hasSavedHandle: true,
              folderName: project.localFolderName || project.name,
            });
          } else {
            setTreeError(result.error?.message || "Unable to create entry.");
          }
          notifyFileOpError(opName, raw, result.error?.code, result.error?.message);
          pushActivity({
            operation: opName,
            path: raw,
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "error",
            message: result.error?.message || `Failed to create "${raw}".`,
          });
          logLocalHistory({
            operation: opName,
            status: "failed",
            path: raw,
            summary: result.error?.message || `Failed to create "${raw}".`,
            errorCode: result.error?.code ?? null,
            errorMessage: result.error?.message ?? null,
          });
          return;
        }

        const createdPath = result.path;
        const createdFp = result.currentVersion ?? null;
        const parts = createdPath.split("/");
        mutationSeqRef.current += 1;
        setEntries((prev) => {
          const map = new Map(prev.map((n) => [n.path, n]));
          for (let i = 1; i < parts.length; i++) {
            const p = parts.slice(0, i).join("/");
            if (!map.has(p)) {
              map.set(p, {
                path: p,
                name: p.split("/").pop() || p,
                type: "dir",
              });
            }
          }
          map.set(createdPath, {
            path: createdPath,
            name: createdPath.split("/").pop() || createdPath,
            type: creatingMode,
            ...(creatingMode === "file" ? { size: 0 } : {}),
          });
          return Array.from(map.values()).sort((a, b) =>
            a.path.localeCompare(b.path)
          );
        });

        setExpandedDirs((prev) => {
          const next = new Set(prev);
          for (let i = 1; i < parts.length; i++) {
            next.add(parts.slice(0, i).join("/"));
          }
          if (creatingMode === "dir") next.add(createdPath);
          return next;
        });

        if (creatingMode === "file") {
          setFileCache((prev) => ({
            ...prev,
            [createdPath]: {
              path: createdPath,
              content: "",
              size: 0,
              isBinary: false,
              truncated: false,
            },
          }));
          setFileFingerprints((prev) => ({
            ...prev,
            [createdPath]: createdFp,
          }));
          setOpenTabs((prev) =>
            prev.includes(createdPath) ? prev : [...prev, createdPath]
          );
          setActiveTab(createdPath);
          setFileError(null);
        }

        logLocalHistory({
          operation: opName,
          status: "applied",
          path: createdPath,
          summary: `Created ${creatingMode} "${createdPath}" via local browser handle.`,
          newFingerprint: createdFp,
          newSize: creatingMode === "file" ? 0 : null,
        });
        pushActivity({
          operation: opName,
          path: createdPath,
          status: "success",
          message: formatFileOpSuccessMessage(opName, createdPath),
        });
        notifyFileOpSuccess({
          operation: opName,
          path: createdPath,
          expectedCurrentFingerprint: createdFp,
        });

        setCreatingMode(null);
        setCreatingPath("");
        return;
      }

      const res = await fetch(`/api/projects/${project.id}/files/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: creatingMode,
          path: raw,
          content: "",
          confirmMutation: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        path?: string;
        currentVersion?: string | null;
        operationId?: string;
        fileTree?: FileTreeNode[];
        data?: LoadedFile & { createdPath?: string; fingerprint?: string | null };
        error?: string | { code?: string; message?: string };
      } | null;

      if (!res.ok || data?.success === false || !data?.fileTree) {
        const errCode = typeof data?.error === "object" ? data.error?.code : undefined;
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || "Unable to create entry.";
        setTreeError(errMsg);
        notifyFileOpError(opName, raw, errCode, errMsg);
        pushActivity({
          operation: opName,
          path: raw,
          status: errCode === "VERSION_CONFLICT" ? "conflict" : "error",
          message: errMsg,
        });
        return;
      }

      const createdPath = data.path || data.data?.createdPath || raw;
      const createdFp = data.currentVersion ?? data.data?.fingerprint ?? null;
      mutationSeqRef.current += 1;
      setEntries(data.fileTree);

      // Expand any parent directories along the created path
      const parts = createdPath.split("/");
      setExpandedDirs((prev) => {
        const next = new Set(prev);
        for (let i = 1; i < parts.length; i++) {
          next.add(parts.slice(0, i).join("/"));
        }
        if (creatingMode === "dir") {
          next.add(createdPath);
        }
        return next;
      });

      if (creatingMode === "file") {
        setFileCache((prev) => ({
          ...prev,
          [createdPath]: {
            path: createdPath,
            content: data.data?.content ?? "",
            size: data.data?.size ?? 0,
            isBinary: false,
            truncated: false,
          },
        }));
        setFileFingerprints((prev) => ({
          ...prev,
          [createdPath]: createdFp,
        }));
        setOpenTabs((prev) =>
          prev.includes(createdPath) ? prev : [...prev, createdPath]
        );
        setActiveTab(createdPath);
        setFileError(null);
      }

      // Mirror new entry to linked local folder if user synced this project
      if (hasActiveLocalHandle(project.id)) {
        void createLocalProjectEntry(project.id, createdPath, creatingMode);
      }

      setHistoryRefreshToken((n) => n + 1);
      pushActivity({
        operation: opName,
        path: createdPath,
        status: "success",
        operationId: data.operationId,
        message: formatFileOpSuccessMessage(opName, createdPath),
      });
      notifyFileOpSuccess({
        operation: opName,
        path: createdPath,
        operationId: data.operationId,
        expectedCurrentFingerprint: createdFp,
      });

      setCreatingMode(null);
      setCreatingPath("");
    } catch {
      const msg = "Network error while creating entry.";
      setTreeError(msg);
      notifyFileOpError(opName, raw, "INTERNAL_ERROR", msg);
    } finally {
      setCreatingBusy(false);
    }
  };

  const handlePreviewDiff = (filePath: string) => {
    const original = fileCache[filePath]?.content ?? "";
    const proposed = drafts[filePath] !== undefined ? drafts[filePath] : original;
    const diff = generateFileDiff({
      path: filePath,
      operation: "edit_file",
      originalContent: original,
      proposedContent: proposed,
    });
    setPendingDiff({ filePath, proposedContent: proposed, diff });
  };

  const handleSaveFile = async (filePath: string) => {
    if (!isEditable || savingPath === filePath) return;
    const originalContent = fileCache[filePath]?.content ?? "";
    const nextContent =
      drafts[filePath] !== undefined ? drafts[filePath] : originalContent;

    setSavingPath(filePath);
    setFileError(null);
    pushActivity({
      operation: "edit_file",
      path: filePath,
      status: "pending",
      message: `Saving "${filePath}"...`,
    });

    try {
      if (project.source === "LOCAL") {
        const localAdapter = new LocalFileOperationAdapter(project.id);
        const expectedFp =
          fileFingerprints[filePath] ??
          (originalContent ? await computeContentFingerprint(originalContent) : null);

        const result = await localAdapter.editFile(filePath, nextContent, {
          expectedFingerprint: expectedFp,
        });

        if (!result.success) {
          if (result.error?.code === "SOURCE_DISCONNECTED") {
            setLocalReconnect({
              needed: true,
              hasSavedHandle: true,
              folderName: project.localFolderName || project.name,
            });
          } else {
            setFileError(result.error?.message || "Unable to save local file.");
          }
          notifyFileOpError(
            "edit_file",
            filePath,
            result.error?.code,
            result.error?.message
          );
          pushActivity({
            operation: "edit_file",
            path: filePath,
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "error",
            message: result.error?.message || `Failed to save "${filePath}".`,
          });
          logLocalHistory({
            operation: "edit_file",
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "failed",
            path: filePath,
            summary: result.error?.message || `Failed to save "${filePath}".`,
            errorCode: result.error?.code ?? null,
            errorMessage: result.error?.message ?? null,
          });
          return;
        }

        const savedData = result.data!;
        setFileCache((prev) => ({
          ...prev,
          [filePath]: {
            path: savedData.path,
            content: savedData.content,
            size: savedData.size,
            isBinary: false,
            truncated: false,
          },
        }));
        setFileFingerprints((prev) => ({
          ...prev,
          [filePath]: result.currentVersion ?? null,
        }));
        setDrafts((prev) => {
          const copy = { ...prev };
          delete copy[filePath];
          return copy;
        });
        setPendingDiff((curr) => (curr?.filePath === filePath ? null : curr));
        setRefreshConflicts((prev) => {
          if (!prev[filePath]) return prev;
          const copy = { ...prev };
          delete copy[filePath];
          return copy;
        });
        setSavedNotice(filePath);
        pushActivity({
          operation: "edit_file",
          path: filePath,
          status: "success",
          message: formatFileOpSuccessMessage("edit_file", filePath),
        });
        notifyFileOpSuccess({
          operation: "edit_file",
          path: filePath,
          previousContent: originalContent,
          previousFingerprint: result.previousVersion ?? null,
          expectedCurrentFingerprint: result.currentVersion ?? null,
        });

        // Metadata-only audit log (never sends local file content to Neon)
        const diffStats = generateFileDiff({
          path: filePath,
          operation: "edit_file",
          originalContent,
          proposedContent: nextContent,
        }).stats;
        logLocalHistory({
          operation: "edit_file",
          status: "applied",
          path: filePath,
          summary: `Edited "${filePath}" via local browser handle (verified).`,
          previousFingerprint: result.previousVersion ?? null,
          newFingerprint: result.currentVersion ?? null,
          previousSize: new TextEncoder().encode(originalContent).length,
          newSize: savedData.size,
          diffStats,
        });

        window.setTimeout(() => {
          setSavedNotice((curr) => (curr === filePath ? null : curr));
        }, 1800);
        return;
      }

      const expectedFp =
        fileFingerprints[filePath] ??
        (fileCache[filePath] ? await computeContentFingerprint(originalContent) : null);

      const res = await fetch(`/api/projects/${project.id}/files/edit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: filePath,
          content: nextContent,
          expectedFingerprint: expectedFp,
          confirmMutation: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: LoadedFile & { fingerprint?: string | null };
        currentVersion?: string | null;
        fileTree?: FileTreeNode[];
        operationId?: string;
        error?: string | { code?: string; message?: string };
      } | null;

      if (!res.ok || !data?.success || !data?.data) {
        const errCode = typeof data?.error === "object" ? data.error?.code : undefined;
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || "Unable to save file.";
        setFileError(errMsg);
        notifyFileOpError("edit_file", filePath, errCode, errMsg);
        pushActivity({
          operation: "edit_file",
          path: filePath,
          status: errCode === "VERSION_CONFLICT" ? "conflict" : "error",
          message: errMsg,
        });
        return;
      }

      const savedFp = data.currentVersion ?? data.data?.fingerprint ?? null;
      setFileCache((prev) => ({
        ...prev,
        [filePath]: {
          path: data.data!.path,
          content: data.data!.content,
          size: data.data!.size,
          isBinary: data.data!.isBinary,
          truncated: data.data!.truncated,
        },
      }));
      setFileFingerprints((prev) => ({
        ...prev,
        [filePath]: savedFp,
      }));
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[filePath];
        return copy;
      });
      setPendingDiff((curr) => (curr?.filePath === filePath ? null : curr));
      setRefreshConflicts((prev) => {
        if (!prev[filePath]) return prev;
        const copy = { ...prev };
        delete copy[filePath];
        return copy;
      });
      if (data.fileTree) {
        mutationSeqRef.current += 1;
        setEntries(data.fileTree);
      }

      // Mirror save to linked local folder if user synced this project
      if (hasActiveLocalHandle(project.id)) {
        void writeLocalProjectFile(project.id, filePath, nextContent);
      }

      setSavedNotice(filePath);
      setHistoryRefreshToken((n) => n + 1);
      pushActivity({
        operation: "edit_file",
        path: filePath,
        status: "success",
        operationId: data.operationId,
        message: formatFileOpSuccessMessage("edit_file", filePath),
      });
      notifyFileOpSuccess({
        operation: "edit_file",
        path: filePath,
        operationId: data.operationId,
        expectedCurrentFingerprint: savedFp,
      });
      window.setTimeout(() => {
        setSavedNotice((curr) => (curr === filePath ? null : curr));
      }, 1800);
    } catch {
      const msg = "Network error while saving file.";
      setFileError(msg);
      notifyFileOpError("edit_file", filePath, "INTERNAL_ERROR", msg);
      pushActivity({
        operation: "edit_file",
        path: filePath,
        status: "error",
        message: msg,
      });
    } finally {
      setSavingPath(null);
    }
  };

  const handleDeleteEntry = async (
    targetPath: string,
    type: "file" | "dir"
  ) => {
    if (!isEditable || deletingPath) return;
    const opName = type === "dir" ? "delete_directory" : "delete_file";
    setDeletingPath(targetPath);
    setTreeError(null);
    try {
      const matchesDeleted = (p: string) =>
        p === targetPath || (type === "dir" && p.startsWith(`${targetPath}/`));

      if (project.source === "LOCAL") {
        const localAdapter = new LocalFileOperationAdapter(project.id);
        const expectedFp =
          type === "file" ? fileFingerprints[targetPath] ?? undefined : undefined;
        const result = await localAdapter.deleteFile(targetPath, {
          type,
          expectedFingerprint: expectedFp,
        });
        if (!result.success) {
          if (result.error?.code === "SOURCE_DISCONNECTED") {
            setTreeError("Reconnect your local folder first to delete entries.");
            setLocalReconnect({
              needed: true,
              hasSavedHandle: true,
              folderName: project.localFolderName || project.name,
            });
          } else {
            setTreeError(result.error?.message || "Unable to delete entry.");
          }
          notifyFileOpError(opName, targetPath, result.error?.code, result.error?.message);
          pushActivity({
            operation: "delete_file",
            path: targetPath,
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "error",
            message: result.error?.message || `Failed to delete "${targetPath}".`,
          });
          logLocalHistory({
            operation: "delete_file",
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "failed",
            path: targetPath,
            summary: result.error?.message || `Failed to delete "${targetPath}".`,
            errorCode: result.error?.code ?? null,
            errorMessage: result.error?.message ?? null,
          });
          return;
        }

        const prevContent = result.data?.previousContent;
        const prevSize = result.data?.previousSize;
        const prevFp = result.previousVersion ?? null;

        mutationSeqRef.current += 1;
        setEntries((prev) => prev.filter((n) => !matchesDeleted(n.path)));
        setOpenTabs((prev) => {
          const next = prev.filter((p) => !matchesDeleted(p));
          if (activeTab !== "__overview__" && matchesDeleted(activeTab)) {
            setActiveTab(next.length > 0 ? next[next.length - 1] : "__overview__");
          }
          return next;
        });
        setFileCache((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesDeleted(key)) delete copy[key];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesDeleted(key)) delete copy[key];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          for (const key of Object.keys(copy)) {
            if (matchesDeleted(key)) delete copy[key];
          }
          return copy;
        });

        logLocalHistory({
          operation: "delete_file",
          status: "applied",
          path: targetPath,
          summary: formatFileOpSuccessMessage(opName, targetPath),
          previousFingerprint: prevFp,
          previousSize: prevSize ?? null,
        });
        pushActivity({
          operation: "delete_file",
          path: targetPath,
          status: "success",
          message: formatFileOpSuccessMessage(opName, targetPath),
        });
        notifyFileOpSuccess({
          operation: opName,
          path: targetPath,
          previousContent: prevContent,
          previousFingerprint: prevFp,
          reversible: type === "file" && prevContent !== undefined,
        });
        return;
      }

      const expectedFp =
        type === "file" ? fileFingerprints[targetPath] ?? undefined : undefined;
      const res = await fetch(`/api/projects/${project.id}/files/delete`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          path: targetPath,
          type,
          expectedFingerprint: expectedFp,
          confirmMutation: true,
          confirmDestructive: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        operationId?: string;
        fileTree?: FileTreeNode[];
        error?: string | { code?: string; message?: string };
      } | null;

      if (!res.ok || data?.success === false || !data?.fileTree) {
        const errCode = typeof data?.error === "object" ? data.error?.code : undefined;
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || "Unable to delete entry.";
        setTreeError(errMsg);
        notifyFileOpError(opName, targetPath, errCode, errMsg);
        pushActivity({
          operation: "delete_file",
          path: targetPath,
          status: errCode === "VERSION_CONFLICT" ? "conflict" : "error",
          message: errMsg,
        });
        return;
      }

      mutationSeqRef.current += 1;
      setEntries(data.fileTree);

      // Mirror delete to linked local folder if user synced this project
      if (hasActiveLocalHandle(project.id)) {
        void deleteLocalProjectEntry(project.id, targetPath, type);
      }

      setOpenTabs((prev) => {
        const next = prev.filter((p) => !matchesDeleted(p));
        if (activeTab !== "__overview__" && matchesDeleted(activeTab)) {
          setActiveTab(next.length > 0 ? next[next.length - 1] : "__overview__");
        }
        return next;
      });

      setFileCache((prev) => {
        const copy = { ...prev };
        for (const key of Object.keys(copy)) {
          if (matchesDeleted(key)) delete copy[key];
        }
        return copy;
      });
      setFileFingerprints((prev) => {
        const copy = { ...prev };
        for (const key of Object.keys(copy)) {
          if (matchesDeleted(key)) delete copy[key];
        }
        return copy;
      });
      setDrafts((prev) => {
        const copy = { ...prev };
        for (const key of Object.keys(copy)) {
          if (matchesDeleted(key)) delete copy[key];
        }
        return copy;
      });

      setHistoryRefreshToken((n) => n + 1);
      pushActivity({
        operation: "delete_file",
        path: targetPath,
        status: "success",
        operationId: data.operationId,
        message: formatFileOpSuccessMessage(opName, targetPath),
      });
      notifyFileOpSuccess({
        operation: opName,
        path: targetPath,
        operationId: data.operationId,
        reversible: type === "file",
      });
    } catch {
      const msg = "Network error while deleting entry.";
      setTreeError(msg);
      notifyFileOpError(opName, targetPath, "INTERNAL_ERROR", msg);
    } finally {
      setDeletingPath(null);
    }
  };

  const startRename = (filePath: string) => {
    if (!isEditable) return;
    setRenamingPath(filePath);
    setRenameValue(filePath);
    setTreeError(null);
    window.setTimeout(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }, 0);
  };

  const cancelRename = () => {
    setRenamingPath(null);
    setRenameValue("");
  };

  const submitRename = async () => {
    if (!isEditable || !renamingPath || renameBusy) return;
    const oldPath = renamingPath;
    const newPath = renameValue.trim();
    if (!newPath || newPath === oldPath) {
      cancelRename();
      return;
    }

    setRenameBusy(true);
    setTreeError(null);
    try {
      const expectedFp = fileFingerprints[oldPath] ?? undefined;

      if (project.source === "LOCAL") {
        const localAdapter = new LocalFileOperationAdapter(project.id);
        const result = await localAdapter.renameFile(oldPath, newPath, {
          type: "file",
          expectedFingerprint: expectedFp,
        });

        if (!result.success) {
          if (result.error?.code === "SOURCE_DISCONNECTED") {
            setTreeError("Reconnect your local folder first to rename files.");
            setLocalReconnect({
              needed: true,
              hasSavedHandle: true,
              folderName: project.localFolderName || project.name,
            });
          } else {
            setTreeError(result.error?.message || "Unable to rename file.");
          }
          notifyFileOpError("rename_file", oldPath, result.error?.code, result.error?.message);
          pushActivity({
            operation: "rename_file",
            path: oldPath,
            newPath,
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "error",
            message: result.error?.message || `Failed to rename "${oldPath}".`,
          });
          logLocalHistory({
            operation: "rename_file",
            status: result.error?.code === "VERSION_CONFLICT" ? "conflict" : "failed",
            path: oldPath,
            newPath,
            summary: result.error?.message || `Failed to rename "${oldPath}".`,
            errorCode: result.error?.code ?? null,
            errorMessage: result.error?.message ?? null,
          });
          return;
        }

        const renamedTo = result.newPath || newPath;
        const nextFp = result.currentVersion ?? null;
        mutationSeqRef.current += 1;
        setEntries((prev) =>
          prev
            .map((n) =>
              n.path === oldPath
                ? { ...n, path: renamedTo, name: renamedTo.split("/").pop() || renamedTo }
                : n
            )
            .sort((a, b) => a.path.localeCompare(b.path))
        );
        setOpenTabs((prev) => prev.map((p) => (p === oldPath ? renamedTo : p)));
        if (activeTab === oldPath) setActiveTab(renamedTo);
        setFileCache((prev) => {
          const copy = { ...prev };
          if (copy[oldPath]) {
            copy[renamedTo] = { ...copy[oldPath], path: renamedTo };
            delete copy[oldPath];
          }
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          if (copy[oldPath] !== undefined) {
            copy[renamedTo] = nextFp ?? copy[oldPath];
            delete copy[oldPath];
          }
          return copy;
        });
        setDrafts((prev) => {
          const copy = { ...prev };
          if (copy[oldPath] !== undefined) {
            copy[renamedTo] = copy[oldPath];
            delete copy[oldPath];
          }
          return copy;
        });

        logLocalHistory({
          operation: "rename_file",
          status: "applied",
          path: oldPath,
          newPath: renamedTo,
          summary: formatFileOpSuccessMessage("rename_file", oldPath, renamedTo),
          previousFingerprint: result.previousVersion ?? null,
          newFingerprint: nextFp,
          diffStats: {
            addedLines: 0,
            removedLines: 0,
            modifiedLines: 0,
            hunkCount: 0,
            isRename: true,
          },
        });
        pushActivity({
          operation: "rename_file",
          path: oldPath,
          newPath: renamedTo,
          status: "success",
          message: formatFileOpSuccessMessage("rename_file", oldPath, renamedTo),
        });
        notifyFileOpSuccess({
          operation: "rename_file",
          path: oldPath,
          newPath: renamedTo,
          previousFingerprint: result.previousVersion ?? null,
          expectedCurrentFingerprint: nextFp,
        });
        cancelRename();
        return;
      }

      const res = await fetch(`/api/projects/${project.id}/files/rename`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          oldPath,
          newPath,
          type: "file",
          expectedFingerprint: expectedFp,
          confirmMutation: true,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        newPath?: string;
        currentVersion?: string | null;
        operationId?: string;
        fileTree?: FileTreeNode[];
        error?: string | { code?: string; message?: string };
      } | null;

      if (!res.ok || data?.success === false || !data?.fileTree) {
        const errCode = typeof data?.error === "object" ? data.error?.code : undefined;
        const errMsg =
          typeof data?.error === "string"
            ? data.error
            : data?.error?.message || "Unable to rename file.";
        setTreeError(errMsg);
        notifyFileOpError("rename_file", oldPath, errCode, errMsg);
        pushActivity({
          operation: "rename_file",
          path: oldPath,
          newPath,
          status: errCode === "VERSION_CONFLICT" ? "conflict" : "error",
          message: errMsg,
        });
        return;
      }

      const renamedTo = data.newPath || newPath;
      const nextFp = data.currentVersion ?? null;
      mutationSeqRef.current += 1;
      setEntries(data.fileTree);
      setOpenTabs((prev) => prev.map((p) => (p === oldPath ? renamedTo : p)));
      if (activeTab === oldPath) setActiveTab(renamedTo);
      setFileCache((prev) => {
        const copy = { ...prev };
        if (copy[oldPath]) {
          copy[renamedTo] = { ...copy[oldPath], path: renamedTo };
          delete copy[oldPath];
        }
        return copy;
      });
      setFileFingerprints((prev) => {
        const copy = { ...prev };
        if (copy[oldPath] !== undefined) {
          copy[renamedTo] = nextFp ?? copy[oldPath];
          delete copy[oldPath];
        }
        return copy;
      });
      setDrafts((prev) => {
        const copy = { ...prev };
        if (copy[oldPath] !== undefined) {
          copy[renamedTo] = copy[oldPath];
          delete copy[oldPath];
        }
        return copy;
      });

      setHistoryRefreshToken((n) => n + 1);
      pushActivity({
        operation: "rename_file",
        path: oldPath,
        newPath: renamedTo,
        status: "success",
        operationId: data.operationId,
        message: formatFileOpSuccessMessage("rename_file", oldPath, renamedTo),
      });
      notifyFileOpSuccess({
        operation: "rename_file",
        path: oldPath,
        newPath: renamedTo,
        operationId: data.operationId,
        expectedCurrentFingerprint: nextFp,
      });
      cancelRename();
    } catch {
      const msg = "Network error while renaming file.";
      setTreeError(msg);
      notifyFileOpError("rename_file", oldPath, "INTERNAL_ERROR", msg);
    } finally {
      setRenameBusy(false);
    }
  };

  const handleSyncToLocalFolder = async () => {
    setFileError(null);
    const win = window as unknown as DirectoryPickerWindow;
    if (
      !window.isSecureContext ||
      typeof win.showDirectoryPicker !== "function"
    ) {
      setFileError(
        "Saving directly to a local folder requires the File System Access API (Chrome, Edge, Arc, or Brave with brave://flags/#file-system-access-api enabled)."
      );
      return;
    }

    let dirHandle;
    try {
      dirHandle = await win.showDirectoryPicker({ mode: "readwrite" });
    } catch (err) {
      const message = classifyDirectoryPickerError(err);
      if (message) setFileError(message);
      return;
    }

    setSyncingLocal(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/file?all=true`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        dirs?: string[];
        files?: { path: string; content: string }[];
        error?: string;
      } | null;

      if (!res.ok || !data?.files) {
        setFileError(data?.error || "Unable to fetch project files for sync.");
        return;
      }

      const result = await writeProjectSnapshotToFolder(
        project.id,
        dirHandle,
        data.dirs ?? [],
        data.files
      );
      setSyncedFolderName(result.folderName);
    } catch (err) {
      const message = classifyDirectoryPickerError(err);
      if (message) setFileError(message);
    } finally {
      setSyncingLocal(false);
    }
  };

  const handleResolveConflict = (
    filePath: string,
    resolution: "keep_mine" | "load_latest" | "close_tab"
  ) => {
    const conflict = refreshConflicts[filePath];
    setRefreshConflicts((prev) => {
      const copy = { ...prev };
      delete copy[filePath];
      return copy;
    });

    if (resolution === "close_tab") {
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[filePath];
        return copy;
      });
      setFileCache((prev) => {
        const copy = { ...prev };
        delete copy[filePath];
        return copy;
      });
      handleCloseTab(filePath);
      return;
    }

    if (!conflict) return;

    if (resolution === "load_latest" && conflict.latestFile) {
      setFileCache((prev) => ({
        ...prev,
        [filePath]: conflict.latestFile as LoadedFile,
      }));
      if (conflict.latestFingerprint !== undefined) {
        setFileFingerprints((prev) => ({
          ...prev,
          [filePath]: conflict.latestFingerprint ?? null,
        }));
      }
      setDrafts((prev) => {
        const copy = { ...prev };
        delete copy[filePath];
        return copy;
      });
      setPendingDiff((curr) => (curr?.filePath === filePath ? null : curr));
      addToast({
        title: "Loaded latest version",
        message: filePath,
        type: "info",
        duration: 2800,
      });
      return;
    }

    if (resolution === "keep_mine" && conflict.latestFile) {
      // Update baseline to the latest authoritative content/fingerprint so
      // the user's draft remains intact and can be diffed or explicitly saved.
      setFileCache((prev) => ({
        ...prev,
        [filePath]: conflict.latestFile as LoadedFile,
      }));
      if (conflict.latestFingerprint !== undefined) {
        setFileFingerprints((prev) => ({
          ...prev,
          [filePath]: conflict.latestFingerprint ?? null,
        }));
      }
      addToast({
        title: "Kept your unsaved changes",
        message: `Review Diff or Save "${filePath}" to overwrite the latest version.`,
        type: "info",
        duration: 3800,
      });
    }
  };

  const handleRefreshExplorerFiles = async (options?: { silent?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (project.source === "GITHUB") {
      if (!silent) {
        await handleRefreshGitHubTree();
      }
      return;
    }
    if (refreshingExplorerRef.current) return;

    const requestId = refreshRequestIdRef.current + 1;
    refreshRequestIdRef.current = requestId;
    const startedAtMutationSeq = mutationSeqRef.current;

    refreshingExplorerRef.current = true;
    if (!silent) {
      setRefreshingExplorer(true);
      setTreeError(null);
    }

    try {
      const currentState = latestExplorerStateRef.current;
      const previousEntries = currentState.entries;
      let nextTree: FileTreeNode[] = [];
      let truncated = false;

      if (project.source === "LOCAL") {
        const localAdapter = new LocalFileOperationAdapter(project.id);
        const result = await localAdapter.readDirectory();

        if (!result.success) {
          const isDisconnected = result.error?.code === "SOURCE_DISCONNECTED";
          const details = result.error?.details as
            | { hasSavedHandle?: boolean; folderName?: string; reason?: string }
            | undefined;
          const message =
            result.error?.message || "Unable to refresh local folder.";

          if (isDisconnected) {
            setLocalSyncActive(false);
            setExplorerReconnectBanner({
              message,
              hasSavedHandle: Boolean(details?.hasSavedHandle),
              folderName: details?.folderName ?? project.localFolderName ?? project.name,
            });
            setLocalReconnect({
              needed: true,
              hasSavedHandle: Boolean(details?.hasSavedHandle),
              folderName: details?.folderName ?? project.localFolderName ?? project.name,
            });
          } else if (!silent) {
            setTreeError(message);
          }
          if (!silent) {
            addToast({
              title: isDisconnected
                ? "Local folder access required"
                : "Failed to refresh files",
              message,
              type: isDisconnected ? "warning" : "error",
              duration: 5000,
            });
          }
          return;
        }

        setExplorerReconnectBanner(null);
        setLocalSyncActive(true);
        const normalized = normalizeExplorerTree(result.fileTree ?? []);
        nextTree = normalized.fileTree;
        truncated = normalized.truncated;
      } else {
        // CREATED project: fetch authoritative DB-reconciled tree via CreatedProjectAdapter
        const res = await fetch(
          `/api/projects/${project.id}/structure?refresh=true`,
          { cache: "no-store" }
        );
        const data = (await res.json().catch(() => null)) as {
          structure?: {
            fileTree?: FileTreeNode[];
            truncated?: boolean;
          };
          error?: string;
        } | null;

        if (!res.ok || !Array.isArray(data?.structure?.fileTree)) {
          const message =
            data?.error || "Unable to refresh project files from database.";
          if (!silent) {
            setTreeError(message);
            addToast({
              title: "Failed to refresh files",
              message,
              type: "error",
              duration: 4500,
            });
          }
          return;
        }

        const normalized = normalizeExplorerTree(data.structure.fileTree);
        nextTree = normalized.fileTree;
        truncated = Boolean(data.structure.truncated) || normalized.truncated;
      }

      // Guard against stale responses overwriting newer mutations or refreshes.
      if (
        !shouldApplyRefreshResponse({
          requestId,
          latestRequestId: refreshRequestIdRef.current,
          startedAtMutationSeq,
          currentMutationSeq: mutationSeqRef.current,
        })
      ) {
        return;
      }

      const diff = diffFileTrees(previousEntries, nextTree);
      setEntries(nextTree);
      setExpandedDirs((prev) => pruneExpandedDirs(prev, nextTree));

      // Reconcile open editor tabs safely without ever discarding unsaved drafts.
      const tabsSnapshot = latestExplorerStateRef.current.openTabs;
      const nextFilePaths = new Set(
        nextTree.filter((n) => n.type === "file").map((n) => n.path)
      );
      const refreshedFiles: Record<
        string,
        | { status: "ok"; file: ExplorerFileSnapshot; fingerprint: string | null }
        | { status: "deleted" }
      > = {};

      await Promise.all(
        tabsSnapshot.map(async (tabPath) => {
          if (!nextFilePaths.has(tabPath)) {
            refreshedFiles[tabPath] = { status: "deleted" };
            return;
          }

          if (project.source === "LOCAL") {
            const readRes = await readLocalProjectFile(project.id, tabPath);
            if (readRes.status === "ok") {
              const fp =
                readRes.file.isBinary || readRes.file.truncated
                  ? null
                  : await computeContentFingerprint(readRes.file.content);
              refreshedFiles[tabPath] = {
                status: "ok",
                file: readRes.file,
                fingerprint: fp,
              };
            }
            return;
          }

          try {
            const params = new URLSearchParams({ path: tabPath });
            const res = await fetch(
              `/api/projects/${project.id}/file?${params.toString()}`,
              { cache: "no-store" }
            );
            const data = (await res.json().catch(() => null)) as {
              file?: LoadedFile;
            } | null;
            if (res.ok && data?.file) {
              const fp =
                data.file.isBinary || data.file.truncated
                  ? null
                  : await computeContentFingerprint(data.file.content);
              refreshedFiles[tabPath] = {
                status: "ok",
                file: data.file,
                fingerprint: fp,
              };
            }
          } catch {
            // Preserve existing tab snapshot if individual file read fails
          }
        })
      );

      // Re-check staleness after async tab reads.
      if (
        !shouldApplyRefreshResponse({
          requestId,
          latestRequestId: refreshRequestIdRef.current,
          startedAtMutationSeq,
          currentMutationSeq: mutationSeqRef.current,
        })
      ) {
        return;
      }

      const freshState = latestExplorerStateRef.current;
      const evaluation = evaluateOpenTabRefresh({
        openTabs: freshState.openTabs,
        fileCache: freshState.fileCache,
        drafts: freshState.drafts,
        fileFingerprints: freshState.fileFingerprints,
        refreshedFiles,
      });

      setFileCache(evaluation.updatedCache);
      setFileFingerprints(evaluation.updatedFingerprints);

      // Handle clean tabs whose files were deleted externally
      if (evaluation.deletedCleanTabs.length > 0) {
        const deletedSet = new Set(evaluation.deletedCleanTabs);
        setOpenTabs((prev) => {
          const remaining = prev.filter((p) => !deletedSet.has(p));
          if (deletedSet.has(freshState.activeTab)) {
            setActiveTab(
              remaining.length > 0 ? remaining[remaining.length - 1] : "__overview__"
            );
          }
          return remaining;
        });
        setFileCache((prev) => {
          const copy = { ...prev };
          for (const path of deletedSet) delete copy[path];
          return copy;
        });
        setFileFingerprints((prev) => {
          const copy = { ...prev };
          for (const path of deletedSet) delete copy[path];
          return copy;
        });
      }

      // Surface conflicts for dirty tabs without discarding any user edits
      const conflictPaths = Object.keys(evaluation.conflicts);
      setRefreshConflicts((prev) => {
        const next = { ...prev };
        for (const path of freshState.openTabs) {
          if (evaluation.conflicts[path]) {
            next[path] = evaluation.conflicts[path];
          } else if (refreshedFiles[path] && next[path]) {
            // Clear resolved/obsolete conflict only if tab is no longer conflicting
            delete next[path];
          }
        }
        return next;
      });

      const summaryParts: string[] = [];
      if (diff.added.length > 0) summaryParts.push(`+${diff.added.length} added`);
      if (diff.deleted.length > 0) summaryParts.push(`-${diff.deleted.length} deleted`);
      if (diff.modified.length > 0 || evaluation.changedCleanTabs.length > 0) {
        const updatedCount = Math.max(
          diff.modified.length,
          evaluation.changedCleanTabs.length
        );
        summaryParts.push(`${updatedCount} updated`);
      }

      if (conflictPaths.length > 0) {
        addToast({
          title: "Unsaved changes conflict detected",
          message:
            conflictPaths.length === 1
              ? `"${conflictPaths[0]}" changed outside the editor. Review before saving or reloading.`
              : `${conflictPaths.length} open files changed outside the editor. Your unsaved edits were preserved.`,
          type: "warning",
          duration: 6000,
        });
      } else if (!silent || summaryParts.length > 0) {
        const sourceName =
          project.source === "LOCAL" ? "local folder" : "database";
        addToast({
          title: silent
            ? "Local folder synced"
            : truncated
              ? "Files refreshed (truncated)"
              : "Files refreshed",
          message:
            summaryParts.length > 0
              ? `Synced ${nextTree.length} entries from ${sourceName} (${summaryParts.join(", ")}).`
              : `Synced ${nextTree.length} entries from ${sourceName}. Up to date.`,
          type: truncated ? "info" : "success",
          duration: silent ? 2600 : 3200,
        });
      }
    } catch (err) {
      if (!silent) {
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Unexpected error while refreshing files.";
        setTreeError(message);
        addToast({
          title: "Failed to refresh files",
          message,
          type: "error",
          duration: 4500,
        });
      }
    } finally {
      refreshingExplorerRef.current = false;
      if (!silent) {
        setRefreshingExplorer(false);
      }
    }
  };

  // Keep refs updated so background watchers never read stale state closures.
  const latestExplorerStateRef = useRef({
    entries,
    openTabs,
    fileCache,
    drafts,
    fileFingerprints,
    activeTab,
  });
  const refreshExplorerRef = useRef(handleRefreshExplorerFiles);
  useEffect(() => {
    latestExplorerStateRef.current = {
      entries,
      openTabs,
      fileCache,
      drafts,
      fileFingerprints,
      activeTab,
    };
  }, [entries, openTabs, fileCache, drafts, fileFingerprints, activeTab]);
  useEffect(() => {
    refreshExplorerRef.current = handleRefreshExplorerFiles;
  });

  // Stable callbacks for Stage 8 execution engine SSE file mutation events.
  // Never mutates GitHub (read-only) projects. For CREATED projects, applies
  // confirmed mutations immediately and reconciles silently against the DB.
  // For LOCAL projects, refreshes silently against the real browser handle.
  const handleAgentFileMutated = useCallback(
    (mutation: AgentFileMutationEvent) => {
      if (project.source === "GITHUB" || !mutation.success) {
        return;
      }

      if (project.source === "LOCAL") {
        void refreshExplorerRef.current({ silent: true });
        return;
      }

      // CREATED project: apply confirmed mutation immediately to tree state
      mutationSeqRef.current += 1;
      setEntries((prev) => {
        const result = applyAgentFileMutationToTree(prev, mutation, {
          projectSource: project.source,
        });
        if (!result.applied) return prev;

        if (result.expandedDirsToAdd.length > 0) {
          setExpandedDirs((prevExpanded) => {
            const next = new Set(prevExpanded);
            for (const dir of result.expandedDirsToAdd) {
              next.add(dir);
            }
            return pruneExpandedDirs(next, result.fileTree);
          });
        } else {
          setExpandedDirs((prevExpanded) =>
            pruneExpandedDirs(prevExpanded, result.fileTree)
          );
        }

        if (result.renamed) {
          const { from, to } = result.renamed;
          setOpenTabs((prevTabs) =>
            prevTabs.map((tab) =>
              tab === from
                ? to
                : tab.startsWith(`${from}/`)
                  ? `${to}/${tab.slice(from.length + 1)}`
                  : tab
            )
          );
          setActiveTab((prevActive) =>
            prevActive === from
              ? to
              : prevActive.startsWith(`${from}/`)
                ? `${to}/${prevActive.slice(from.length + 1)}`
                : prevActive
          );
        }

        return result.fileTree;
      });

      // Confirm against authoritative PostgreSQL/Neon file list silently
      void refreshExplorerRef.current({ silent: true });
    },
    [project.source]
  );

  const handleExplorerRefreshNeeded = useCallback(() => {
    if (project.source === "GITHUB") return;
    void refreshExplorerRef.current({ silent: true });
  }, [project.source]);

  // Automatically sync Local Project filesystem changes to PATCH seamlessly:
  // 1. Native FileSystemObserver when available in the browser (near-instant).
  // 2. Window focus / tab visibility auto-sync when switching back from desktop.
  // 3. Quiet 3s background poll while visible & connected as universal fallback.
  useEffect(() => {
    if (project.source !== "LOCAL" || explorerReconnectBanner !== null) {
      return;
    }

    let cancelled = false;
    let debounceTimer: number | null = null;
    let observer: {
      observe: (
        handle: unknown,
        options?: { recursive?: boolean }
      ) => Promise<void>;
      disconnect: () => void;
    } | null = null;

    const triggerSilentRefresh = (force = false) => {
      if (cancelled || document.visibilityState !== "visible") return;
      if (refreshingExplorerRef.current || creatingBusy || renameBusy || deletingPath || savingPath) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastSilentRefreshAtRef.current < 1000) return;
      lastSilentRefreshAtRef.current = now;
      void refreshExplorerRef.current({ silent: true });
    };

    const scheduleDebouncedRefresh = () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        triggerSilentRefresh(true);
      }, 350);
    };

    // Attempt native FileSystemObserver for instant OS-level notifications
    const activeHandle = getActiveLocalHandle(project.id);
    const ObserverCtor = (
      window as unknown as {
        FileSystemObserver?: new (
          callback: (records: unknown[]) => void
        ) => {
          observe: (
            handle: unknown,
            options?: { recursive?: boolean }
          ) => Promise<void>;
          disconnect: () => void;
        };
      }
    ).FileSystemObserver;

    if (activeHandle && typeof ObserverCtor === "function") {
      try {
        observer = new ObserverCtor(() => {
          scheduleDebouncedRefresh();
        });
        void observer
          .observe(activeHandle, { recursive: true })
          .catch(() => {
            // Silently fall back to focus + polling if observer isn't supported for this handle
            observer?.disconnect();
            observer = null;
          });
      } catch {
        observer = null;
      }
    }

    // Immediate sync when returning to the PATCH browser tab from desktop/editor
    const onFocus = () => triggerSilentRefresh(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        triggerSilentRefresh(false);
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    // Universal quiet background poll (3s) so external file/folder creation appears
    // even in browsers without FileSystemObserver.
    const pollInterval = window.setInterval(() => {
      triggerSilentRefresh(false);
    }, 3000);

    return () => {
      cancelled = true;
      if (debounceTimer !== null) window.clearTimeout(debounceTimer);
      window.clearInterval(pollInterval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      observer?.disconnect();
    };
  }, [
    project.id,
    project.source,
    localSyncActive,
    explorerReconnectBanner,
    creatingBusy,
    renameBusy,
    deletingPath,
    savingPath,
  ]);

  const handleRefreshGitHubTree = async () => {
    if (project.source !== "GITHUB" || refreshingGitHubRef.current) return;
    refreshingGitHubRef.current = true;
    setRefreshingGitHub(true);
    setTreeError(null);
    try {
      const res = await fetch(`/api/projects/${project.id}/sync`, {
        method: "POST",
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        fileTree?: FileTreeNode[];
        branch?: string;
        truncated?: boolean;
        storedEntries?: number;
        totalEntries?: number;
        error?: string;
      } | null;

      if (!res.ok || !Array.isArray(data?.fileTree)) {
        const message =
          data?.error || "Unable to refresh repository files from GitHub.";
        setTreeError(message);
        addToast({
          title: "GitHub refresh failed",
          message,
          type: "error",
          duration: 4500,
        });
        return;
      }

      const normalized = normalizeExplorerTree(data.fileTree);
      setEntries(normalized.fileTree);
      setExpandedDirs((prev) => pruneExpandedDirs(prev, normalized.fileTree));
      addToast({
        title: data.truncated
          ? "Repository files refreshed (truncated)"
          : "Repository files refreshed",
        message: data.truncated
          ? `Showing ${data.storedEntries ?? normalized.fileTree.length} of ${data.totalEntries ?? normalized.fileTree.length}+ entries from ${data.branch || project.selectedBranch || "selected branch"}.`
          : `Synced ${normalized.fileTree.length} entries from ${data.branch || project.selectedBranch || "selected branch"}.`,
        type: data.truncated ? "info" : "success",
        duration: 3000,
      });
    } catch {
      const message =
        "Network error while refreshing repository files from GitHub.";
      setTreeError(message);
      addToast({
        title: "GitHub refresh failed",
        message,
        type: "error",
        duration: 4500,
      });
    } finally {
      refreshingGitHubRef.current = false;
      setRefreshingGitHub(false);
    }
  };

  const handleCopyContent = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopied(true);
      addToast({
        title: "Copied file contents",
        message: activeFile.path,
        type: "success",
        duration: 2500,
      });
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const filteredFiles = useMemo(() => {
    const query = treeFilter.trim().toLowerCase();
    if (!query) return null;
    return entries.filter(
      (entry) =>
        entry.type === "file" && entry.path.toLowerCase().includes(query)
    );
  }, [entries, treeFilter]);

  const renderTreeNodes = (nodes: TreeItem[], depth = 0) =>
    nodes.map((node) => {
      const paddingLeft = 10 + depth * 14;
      if (node.type === "dir") {
        const isExpanded = expandedDirs.has(node.path);
        return (
          <div key={node.path}>
            <div className="group flex items-center rounded-lg hover:bg-[#f3f2ed]">
              <button
                type="button"
                onClick={() => toggleDir(node.path)}
                style={{ paddingLeft }}
                className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 text-left font-mono text-[12px] text-[#3b3a36]"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3 shrink-0 text-[#8b8980]" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0 text-[#8b8980]" />
                )}
                <ExplorerFolderIcon name={node.name} open={isExpanded} />
                <span className="truncate">{node.name}</span>
              </button>
              {isEditable && (
                <div className="mr-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={() => startCreate("file", node.path)}
                    title={`New file in ${node.path}`}
                    aria-label={`New file in ${node.name}`}
                    className="rounded p-1 text-[#8b8980] hover:bg-white hover:text-[#111110]"
                  >
                    <FilePlus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startCreate("dir", node.path)}
                    title={`New folder in ${node.path}`}
                    aria-label={`New folder in ${node.name}`}
                    className="rounded p-1 text-[#8b8980] hover:bg-white hover:text-[#111110]"
                  >
                    <FolderPlus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteEntry(node.path, "dir")}
                    disabled={deletingPath === node.path}
                    title={`Delete ${node.path}`}
                    aria-label={`Delete folder ${node.name}`}
                    className="rounded p-1 text-[#8b8980] hover:bg-[#fbeceb] hover:text-[#8f2d27] disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
            {isExpanded && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const isActive = activeTab === node.path;
      const isRenaming = renamingPath === node.path;
      const nodeDirty =
        isEditable &&
        drafts[node.path] !== undefined &&
        drafts[node.path] !== fileCache[node.path]?.content;

      if (isRenaming && isEditable) {
        return (
          <form
            key={node.path}
            onSubmit={(e) => {
              e.preventDefault();
              void submitRename();
            }}
            style={{ paddingLeft: paddingLeft + 12 }}
            className="flex items-center gap-1 rounded-lg bg-[#faf9f6] py-1 pr-1"
          >
            <ExplorerFileIcon name={node.name} />
            <input
              ref={renameInputRef}
              type="text"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") cancelRename();
              }}
              disabled={renameBusy}
              aria-label={`Rename ${node.name}`}
              className="min-w-0 flex-1 rounded border border-[#111110]/30 bg-white px-1.5 py-0.5 font-mono text-[11.5px] text-[#111110] focus:border-[#111110] focus:outline-none"
            />
            <button
              type="button"
              onClick={cancelRename}
              aria-label="Cancel rename"
              className="rounded p-0.5 text-[#8b8980] hover:bg-[#f3f2ed] hover:text-[#111110]"
            >
              <X className="h-3 w-3" />
            </button>
          </form>
        );
      }

      return (
        <div
          key={node.path}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-patch-file", node.path);
            e.dataTransfer.setData("text/plain", node.path);
            e.dataTransfer.effectAllowed = "copy";
          }}
          title={`Click to open or drag "${node.path}" into PATCH Agent`}
          className={`group flex cursor-grab items-center rounded-lg transition-colors active:cursor-grabbing ${isActive ? "bg-[#111110] text-[#faf9f6]" : "hover:bg-[#f3f2ed]"
            }`}
        >
          <button
            type="button"
            onClick={() => void handleOpenFile(node.path)}
            style={{ paddingLeft: paddingLeft + 16 }}
            className={`flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-1 text-left font-mono text-[12px] ${isActive ? "text-[#faf9f6]" : "text-[#3b3a36]"
              }`}
          >
            <ExplorerFileIcon name={node.name} />
            <span className="truncate">{node.name}</span>
            {nodeDirty && (
              <span
                className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#d99b1e]"
                title="Unsaved changes"
              />
            )}
          </button>
          {isEditable && (
            <div className="mr-1 flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
              <button
                type="button"
                onClick={() => startRename(node.path)}
                disabled={deletingPath === node.path || renameBusy}
                title={`Rename ${node.path}`}
                aria-label={`Rename ${node.name}`}
                className={`rounded p-1 disabled:opacity-40 ${isActive
                  ? "text-[#b5b2a8] hover:bg-white/15 hover:text-white"
                  : "text-[#8b8980] hover:bg-white hover:text-[#111110]"
                  }`}
              >
                <Pencil className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteEntry(node.path, "file")}
                disabled={deletingPath === node.path}
                title={`Delete ${node.path}`}
                aria-label={`Delete ${node.name}`}
                className={`rounded p-1 disabled:opacity-40 ${isActive
                  ? "text-[#b5b2a8] hover:bg-white/15 hover:text-white"
                  : "text-[#8b8980] hover:bg-[#fbeceb] hover:text-[#8f2d27]"
                  }`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      );
    });

  const codeLines = activeFile ? activeContent.split("\n") : [];
  const CODE_LINE_HEIGHT = 22;
  const CODE_VERTICAL_PADDING = 32; // py-4 top (16px) + bottom (16px)
  const editorHeight = codeLines.length * CODE_LINE_HEIGHT + CODE_VERTICAL_PADDING;
  const gutterMinWidth = `${Math.max(3.5, String(codeLines.length).length + 1.5)}ch`;

  return (
    <div className="relative flex min-h-screen flex-col bg-[#faf9f6] text-[#111110] lg:h-dvh lg:overflow-hidden">
      {/* Full-viewport Cloud Shader visibly animating behind and through all three frosted cards */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <CloudShader
          className="h-full min-h-0 w-full opacity-95"
          speed={0.45}
          count={6}
          cloudColor="#f5f2eb"
          skyTopColor="#6a9bcf"
          skyBottomColor="#c8ddef"
        />
        {/* Soft atmospheric veil so clouds shine behind cards & gaps without reducing readability */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_95%_85%_at_50%_0%,rgba(250,249,246,0.04),rgba(250,249,246,0.22)_82%)]" />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#faf9f6]/12 via-60% to-[#faf9f6]/30" />
      </div>

      <WorkspaceHeader
        user={user}
        backHref="/workspace"
        backLabel="All projects"
        transparent
      />

      {/* Project Identity Bar — mixed seamlessly with shader & navbar */}
      <div className="relative z-10 shrink-0 bg-transparent">
        <div className="grid w-full grid-cols-1 items-center gap-3 px-4 pb-3.5 pt-1 sm:px-5 lg:grid-cols-[1fr_auto_1fr]">
          <div className="hidden lg:block" aria-hidden="true" />

          <div className="flex min-w-0 flex-col items-center text-center">
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
              <h1 className="max-w-full break-words font-serif text-[23px] font-normal leading-tight tracking-[-0.02em] text-[#111110] sm:text-[27px]">
                {project.name}
              </h1>
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#111110]/12 bg-white/75 px-3 py-0.5 text-[11.5px] font-medium text-[#2c2b28] shadow-[0_1px_2px_rgba(17,17,16,0.04)] backdrop-blur-sm">
                {sourceIcon}
                {sourceLabel}
              </span>
              {project.repoVisibility && (
                <span className="shrink-0 whitespace-nowrap rounded-full border border-[#111110]/10 bg-white/65 px-2.5 py-0.5 font-mono text-[10.5px] text-[#5c5b55] backdrop-blur-sm">
                  {project.repoVisibility}
                </span>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2.5 font-mono text-[11.5px] text-[#262926]">
              {project.repoOwner && project.repoName && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <GitHubIcon className="h-3.5 w-3.5 shrink-0 text-[#262926]" />
                  <span>
                    {project.repoOwner}/{project.repoName}
                  </span>
                </span>
              )}
              {project.selectedBranch && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <GitBranch className="h-3.5 w-3.5 shrink-0 text-[#4a4f4b]" />
                  <span>{project.selectedBranch}</span>
                </span>
              )}
              {project.localFolderName && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <ExplorerFolderIcon
                    name={project.localFolderName}
                    open
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span>{project.localFolderName}</span>
                </span>
              )}
              {project.framework && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <LanguageIcon
                    language={project.framework}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span>{project.framework}</span>
                </span>
              )}
              {project.primaryLanguage && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <LanguageIcon
                    language={project.primaryLanguage}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span>{project.primaryLanguage}</span>
                </span>
              )}
              {project.packageManager && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111110]/10 bg-white/65 px-2.5 py-1 backdrop-blur-sm">
                  <PackageManagerIcon
                    manager={project.packageManager}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span>{project.packageManager}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-end">
            {project.source === "CREATED" && (
              <button
                type="button"
                onClick={() => void handleSyncToLocalFolder()}
                disabled={syncingLocal}
                title={
                  syncedFolderName
                    ? `Synced to "${syncedFolderName}" — click to re-sync or pick another folder`
                    : "Write all project files to a folder on your computer"
                }
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-[12px] font-medium backdrop-blur-sm transition-colors disabled:opacity-60 ${syncedFolderName
                  ? "border-[#cce25c]/80 bg-[#edf5e4]/90 text-[#3f6b18] hover:bg-[#e3efd5]"
                  : "border-[#111110]/12 bg-white/75 text-[#111110] hover:bg-white"
                  }`}
              >
                {syncingLocal ? (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                    Syncing...
                  </>
                ) : syncedFolderName ? (
                  <>
                    <Check className="h-3 w-3 shrink-0" />
                    Synced to {syncedFolderName}
                  </>
                ) : (
                  <>
                    <FolderOpen className="h-3 w-3 shrink-0 text-[#5c5b55]" />
                    Save to local folder
                  </>
                )}
              </button>
            )}
            {project.repoUrl && (
              <a
                href={project.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#111110]/12 bg-white/75 px-3.5 py-1.5 text-[12px] font-medium text-[#111110] backdrop-blur-sm transition-colors hover:bg-white"
              >
                View on GitHub
                <ExternalLink className="h-3 w-3 shrink-0 text-[#5c5b55]" />
              </a>
            )}
            <Link
              href="/workspace"
              className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#111110]/12 bg-white/75 px-3.5 py-1.5 text-[12px] font-medium text-[#111110] backdrop-blur-sm transition-colors hover:bg-white"
            >
              Switch project
            </Link>
          </div>
        </div>
      </div>

      {/* 3-pane Workspace — fills full available viewport width & height with internal scrolling */}
      <main className="relative z-10 grid min-h-0 w-full flex-1 gap-2 px-2 pb-2 pt-0 sm:px-2.5 lg:grid-cols-[260px_minmax(0,1fr)_400px] xl:grid-cols-[280px_minmax(0,1fr)_440px] lg:overflow-hidden">
        {/* Pane 1: Collapsible File Explorer */}
        <section
          aria-label="File explorer"
          className="flex min-h-[280px] flex-col overflow-hidden rounded-[14px] border border-white/75 bg-white/84 shadow-[0_8px_32px_-12px_rgba(17,17,16,0.16)] backdrop-blur-md lg:h-full lg:min-h-0"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#f0eee8] px-4 py-3">
            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[#111110]">
              <FolderTree className="h-3.5 w-3.5 text-[#5c5b55]" />
              Explorer
            </div>
            <div className="flex items-center gap-1">
              {project.source === "GITHUB" ? (
                <button
                  type="button"
                  onClick={() => void handleRefreshGitHubTree()}
                  disabled={refreshingGitHub}
                  title={
                    refreshingGitHub
                      ? "Refreshing from GitHub..."
                      : `Refresh file tree from ${project.selectedBranch || "selected branch"}`
                  }
                  aria-label="Refresh GitHub file tree"
                  className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${refreshingGitHub ? "animate-spin" : ""}`}
                  />
                  <span className="sr-only sm:not-sr-only">
                    {refreshingGitHub ? "Syncing..." : "Refresh"}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleRefreshExplorerFiles()}
                  disabled={refreshingExplorer}
                  title="Refresh files"
                  aria-label="Refresh files"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshingExplorer ? "animate-spin" : ""}`}
                  />
                </button>
              )}
              {isEditable && (
                <>
                  <button
                    type="button"
                    onClick={() => startCreate("file")}
                    title="New file"
                    aria-label="New file"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
                  >
                    <FilePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => startCreate("dir")}
                    title="New folder"
                    aria-label="New folder"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <span className="ml-1 font-mono text-[10.5px] text-[#8b8980]">
                {entries.length}
              </span>
            </div>
          </div>

          {creatingMode && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitCreate();
              }}
              className="border-b border-[#f0eee8] bg-[#faf9f6] p-2.5"
            >
              <div className="flex items-center gap-1.5">
                {creatingMode === "dir" ? (
                  <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
                ) : (
                  <FilePlus className="h-3.5 w-3.5 shrink-0 text-[#5c5b55]" />
                )}
                <input
                  ref={createInputRef}
                  type="text"
                  value={creatingPath}
                  onChange={(e) => setCreatingPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") cancelCreate();
                  }}
                  disabled={creatingBusy}
                  placeholder={
                    creatingMode === "dir"
                      ? "src/utils"
                      : "src/components/Button.tsx"
                  }
                  className="min-w-0 flex-1 rounded-md border border-[#111110]/30 bg-white px-2 py-1 font-mono text-[11.5px] text-[#111110] placeholder:text-[#8b8980] focus:border-[#111110] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={cancelCreate}
                  aria-label="Cancel"
                  className="rounded p-1 text-[#8b8980] hover:bg-[#f3f2ed] hover:text-[#111110]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <p className="mt-1 font-mono text-[10px] text-[#8b8980]">
                Press Enter to create {creatingMode === "dir" ? "folder" : "file"} · Esc to cancel
              </p>
            </form>
          )}

          {treeError && (
            <div className="border-b border-[#f2d0cd] bg-[#fbeceb] px-3 py-2 text-[11.5px] text-[#8f2d27]">
              {treeError}
            </div>
          )}

          {explorerReconnectBanner && project.source === "LOCAL" && (
            <div className="border-b border-[#edd9a3] bg-[#fcf6e3] px-3 py-2.5 text-[11.5px] text-[#6d4b00]">
              <p className="leading-snug">{explorerReconnectBanner.message}</p>
              <button
                type="button"
                onClick={() => void handleReconnectLocalFolder()}
                disabled={reconnecting}
                className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#111110] px-2.5 py-1 text-[11px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] disabled:opacity-60"
              >
                {reconnecting ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <FolderOpen className="h-3 w-3" />
                )}
                {explorerReconnectBanner.hasSavedHandle
                  ? "Allow read access"
                  : "Reconnect folder"}
              </button>
            </div>
          )}

          {entries.length > 0 && (
            <div className="border-b border-[#f0eee8] p-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8b8980]" />
                <input
                  type="search"
                  value={treeFilter}
                  onChange={(e) => setTreeFilter(e.target.value)}
                  placeholder="Filter files..."
                  className="w-full rounded-lg border border-[#e8e6df] bg-[#faf9f6] py-1.5 pl-8 pr-2.5 font-mono text-[11.5px] text-[#111110] placeholder:text-[#8b8980] focus:border-[#111110] focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="patch-scroll max-h-[420px] flex-1 overflow-y-auto p-2 lg:max-h-none">
            {filteredFiles !== null ? (
              filteredFiles.length > 0 ? (
                <div className="space-y-0.5">
                  {filteredFiles.map((entry) => {
                    const isActive = activeTab === entry.path;
                    return (
                      <button
                        key={entry.path}
                        type="button"
                        onClick={() => void handleOpenFile(entry.path)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono text-[11.5px] transition-colors ${isActive
                          ? "bg-[#111110] text-[#faf9f6]"
                          : "text-[#3b3a36] hover:bg-[#f3f2ed]"
                          }`}
                      >
                        <ExplorerFileIcon name={entry.name} />
                        <span className="truncate">{entry.path}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="px-2 py-4 text-center font-mono text-[11.5px] text-[#8b8980]">
                  No matching files
                </p>
              )
            ) : nestedTree.length > 0 ? (
              <div className="space-y-0.5">{renderTreeNodes(nestedTree)}</div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] p-4 text-center text-[12px] leading-relaxed text-[#5c5b55]">
                No indexed files found for this project yet.
              </div>
            )}
          </div>
        </section>

        {/* Pane 2: Tabbed Editor / Overview */}
        <section
          aria-label="Code viewer and overview"
          className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[14px] border border-white/75 bg-white/84 shadow-[0_8px_32px_-12px_rgba(17,17,16,0.16)] backdrop-blur-md lg:h-full lg:min-h-0"
        >
          {/* Tabs bar — clean primary tabs + More dropdown (no horizontal scrollbar) */}
          <div
            role="tablist"
            aria-label="Workspace sections"
            className="relative z-20 flex shrink-0 flex-wrap items-center gap-1 border-b border-[#f0eee8] bg-[#faf9f6]/60 px-2 py-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "__overview__"}
              onClick={() => {
                setActiveTab("__overview__");
                setFileError(null);
                setLocalReconnect(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${activeTab === "__overview__"
                ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              Overview
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "__intelligence__"}
              onClick={() => {
                setActiveTab("__intelligence__");
                setFileError(null);
                setLocalReconnect(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${activeTab === "__intelligence__"
                ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                }`}
            >
              <ScanSearch className="h-3.5 w-3.5" />
              Intelligence
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "__history__"}
              onClick={() => {
                setActiveTab("__history__");
                setFileError(null);
                setLocalReconnect(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${activeTab === "__history__"
                ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                }`}
            >
              <History className="h-3.5 w-3.5" />
              History
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "__terminal__"}
              onClick={() => {
                setActiveTab("__terminal__");
                setFileError(null);
                setLocalReconnect(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${activeTab === "__terminal__"
                ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Terminal
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "__preview__"}
              onClick={() => {
                setActiveTab("__preview__");
                setPreviewViewResetKey((k) => k + 1);
                setFileError(null);
                setLocalReconnect(null);
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${activeTab === "__preview__"
                ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                }`}
            >
              <Globe className="h-3.5 w-3.5" />
              Preview
            </button>

            {/* Dropdown for Changes, Verification, Recovery, Review */}
            {(() => {
              const moreItems = [
                { id: "__changes__", label: "Changes", desc: "Change Sets & diffs", icon: Layers },
                { id: "__verification__", label: "Verification", desc: "Test, lint & build checks", icon: ShieldCheck },
                { id: "__recovery__", label: "Recovery", desc: "Safe snapshot restore", icon: RotateCcw },
                { id: "__review__", label: "Review", desc: "Readiness reports", icon: ClipboardCheck },
              ];
              const activeMore = moreItems.find((item) => item.id === activeTab);
              const ActiveIcon = activeMore?.icon ?? Layers;
              return (
                <div ref={moreTabsRef} className="relative shrink-0">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={moreTabsOpen}
                    onClick={() => setMoreTabsOpen((v) => !v)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition-colors ${
                      activeMore || moreTabsOpen
                        ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                        : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                    }`}
                  >
                    <ActiveIcon className="h-3.5 w-3.5" />
                    <span>{activeMore ? activeMore.label : "More"}</span>
                    <ChevronDown
                      className={`h-3 w-3 text-[#6d6b63] transition-transform duration-150 ${
                        moreTabsOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {moreTabsOpen && (
                    <div
                      role="menu"
                      aria-label="More workspace sections"
                      className="absolute right-0 top-[calc(100%+6px)] z-40 w-56 rounded-xl border border-[#e3e1da] bg-white p-1.5 shadow-[0_14px_34px_-12px_rgba(17,17,16,0.2)]"
                    >
                      {moreItems.map(({ id, label, desc, icon: Icon }) => {
                        const selected = activeTab === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setActiveTab(id);
                              setMoreTabsOpen(false);
                              setFileError(null);
                              setLocalReconnect(null);
                            }}
                            className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                              selected
                                ? "bg-[#f5f4ef] text-[#111110]"
                                : "text-[#3b3a36] hover:bg-[#faf9f6]"
                            }`}
                          >
                            <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#4a4942]" />
                            <div className="min-w-0">
                              <div className="text-[12.5px] font-medium text-[#111110]">
                                {label}
                              </div>
                              <div className="text-[11px] text-[#6d6b63]">
                                {desc}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {openTabs.map((tabPath) => {
              const name = tabPath.split("/").pop() || tabPath;
              const isActive = activeTab === tabPath;
              return (
                <div
                  key={tabPath}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg pl-2.5 pr-1 py-1 text-[12px] font-mono transition-colors ${isActive
                    ? "bg-white text-[#111110] shadow-[0_1px_4px_-1px_rgba(17,17,16,0.1)]"
                    : "text-[#5c5b55] hover:bg-white/70 hover:text-[#111110]"
                    }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab(tabPath);
                      setFileError(null);
                      setLocalReconnect(null);
                    }}
                    className="inline-flex max-w-[160px] items-center gap-1.5 truncate"
                    title={tabPath}
                  >
                    <ExplorerFileIcon name={name} className="h-3 w-3 shrink-0" />
                    <span className="truncate">{name}</span>
                    {refreshConflicts[tabPath] ? (
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#c2410c]"
                        title="Conflict with refreshed file — unsaved changes preserved"
                      />
                    ) : (
                      isEditable &&
                      drafts[tabPath] !== undefined &&
                      drafts[tabPath] !== fileCache[tabPath]?.content && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d99b1e]"
                          title="Unsaved changes"
                        />
                      )
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCloseTab(tabPath)}
                    aria-label={`Close ${name}`}
                    className="rounded p-0.5 text-[#8b8980] hover:bg-[#f3f2ed] hover:text-[#111110]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>

          {activeTab === "__intelligence__" ? (
            <CodebaseIntelligencePanel
              project={project}
              entries={entries}
              onOpenFile={(filePath) => void handleOpenFile(filePath)}
            />
          ) : activeTab === "__terminal__" ? (
            <TerminalPanel
              projectId={project.id}
              projectSource={project.source}
            />
          ) : activeTab === "__preview__" ? (
            <PreviewPanel
              projectId={project.id}
              projectSource={project.source}
              onOpenTerminal={() => setActiveTab("__terminal__")}
              viewResetKey={previewViewResetKey}
            />
          ) : activeTab === "__changes__" ? (
            <ChangeSetsPanel
              projectId={project.id}
              projectSource={project.source}
              refreshToken={historyRefreshToken}
              onOpenFile={(filePath) => void handleOpenFile(filePath)}
              onApplied={() => {
                setHistoryRefreshToken((n) => n + 1);
                void handleRefreshExplorerFiles();
              }}
            />
          ) : activeTab === "__verification__" ? (
            <VerificationPanel
              projectId={project.id}
              projectSource={project.source}
              refreshToken={historyRefreshToken}
              onOpenFile={(filePath) => void handleOpenFile(filePath)}
            />
          ) : activeTab === "__recovery__" ? (
            <RecoveryPanel
              projectId={project.id}
              projectSource={project.source}
              refreshToken={historyRefreshToken}
              onOpenFile={(filePath) => void handleOpenFile(filePath)}
              onRecovered={() => {
                setHistoryRefreshToken((n) => n + 1);
                void handleRefreshExplorerFiles();
              }}
            />
          ) : activeTab === "__review__" ? (
            <EngineeringReviewPanel
              projectId={project.id}
              refreshToken={historyRefreshToken}
              onOpenFile={(filePath) => void handleOpenFile(filePath)}
            />
          ) : activeTab === "__history__" ? (
            <FileHistoryPanel
              projectId={project.id}
              projectSource={project.source}
              activityEvents={activityEvents}
              refreshToken={historyRefreshToken}
              onRollbackSuccess={(nextTree, affectedPath) => {
                if (nextTree) {
                  mutationSeqRef.current += 1;
                  setEntries(nextTree);
                }
                if (affectedPath) {
                  setFileCache((prev) => {
                    const copy = { ...prev };
                    delete copy[affectedPath];
                    return copy;
                  });
                  setFileFingerprints((prev) => {
                    const copy = { ...prev };
                    delete copy[affectedPath];
                    return copy;
                  });
                  setDrafts((prev) => {
                    const copy = { ...prev };
                    delete copy[affectedPath];
                    return copy;
                  });
                  if (openTabs.includes(affectedPath)) {
                    void refreshOpenFileContent(affectedPath);
                  }
                }
                setHistoryRefreshToken((n) => n + 1);
                const msg = affectedPath
                  ? formatFileOpSuccessMessage("revert_change", affectedPath)
                  : "Changes reverted";
                pushActivity({
                  operation: "revert_change",
                  path: affectedPath || "/",
                  status: "rolled_back",
                  message: msg,
                });
                addToast({
                  dedupeKey: buildFileOpDedupeKey(
                    "rollback",
                    affectedPath || "/",
                    "rolled_back"
                  ),
                  message: msg,
                  type: "success",
                  duration: 3500,
                });
              }}
              onRollbackError={(message, isConflict) => {
                notifyFileOpError(
                  "revert_change",
                  "history",
                  isConflict ? "VERSION_CONFLICT" : "ROLLBACK_UNAVAILABLE",
                  message
                );
              }}
            />
          ) : activeTab === "__overview__" ? (
            <div className="patch-scroll flex flex-1 flex-col gap-6 overflow-y-auto p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0eee8] pb-4">
                <div className="min-w-0 space-y-1">
                  <h1 className="truncate font-serif text-[26px] font-normal leading-tight tracking-[-0.015em] text-[#111110]">
                    {project.name}
                  </h1>
                  <p className="text-[13px] text-[#5c5b55]">
                    {sourceLabel}
                    {project.source === "GITHUB"
                      ? " · Read-only repository inspection"
                      : project.source === "LOCAL"
                        ? " · Browser-scoped local workspace"
                        : " · Managed editable workspace"}
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full border border-[#e8e6df] bg-[#faf9f6] px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.06em] text-[#4a4942]">
                  {project.source}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5">
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6d6b63]">
                    Files
                  </div>
                  <div className="mt-1 truncate text-[15px] font-semibold tabular-nums text-[#111110]">
                    {entries.filter((e) => e.type === "file").length}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5">
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6d6b63]">
                    Folders
                  </div>
                  <div className="mt-1 truncate text-[15px] font-semibold tabular-nums text-[#111110]">
                    {entries.filter((e) => e.type === "dir").length}
                  </div>
                </div>
                {project.framework && (
                  <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5">
                    <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6d6b63]">
                      Framework
                    </div>
                    <div className="mt-1 truncate text-[14px] font-medium text-[#111110]">
                      {project.framework}
                    </div>
                  </div>
                )}
                {project.primaryLanguage && (
                  <div className="rounded-xl border border-[#e8e6df] bg-[#faf9f6] px-3.5 py-2.5">
                    <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#6d6b63]">
                      Language
                    </div>
                    <div className="mt-1 truncate text-[14px] font-medium text-[#111110]">
                      {project.primaryLanguage}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#6d6b63]">
                  Engineering workspace
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    {
                      tab: "__intelligence__",
                      label: "Intelligence",
                      desc: "Scan structure, symbols, routes, and dependencies.",
                      icon: ScanSearch,
                    },
                    {
                      tab: "__changes__",
                      label: "Changes",
                      desc: "Inspect proposed Change Sets, diffs, and conflicts.",
                      icon: Layers,
                    },
                    {
                      tab: "__verification__",
                      label: "Verification",
                      desc: "Run and inspect test, lint, and build checks.",
                      icon: ShieldCheck,
                    },
                    {
                      tab: "__review__",
                      label: "Review",
                      desc: "Read diffs, comments, and readiness reports.",
                      icon: ClipboardCheck,
                    },
                    {
                      tab: "__recovery__",
                      label: "Recovery",
                      desc: "Safely preview and restore file snapshots.",
                      icon: RotateCcw,
                    },
                    {
                      tab: "__history__",
                      label: "History",
                      desc: "Chronological record of applied file operations.",
                      icon: History,
                    },
                    {
                      tab: "__terminal__",
                      label: "Terminal",
                      desc: "Execute allow-listed commands with approval.",
                      icon: Terminal,
                    },
                    {
                      tab: "__preview__",
                      label: "Preview",
                      desc: "Start and inspect the live development server.",
                      icon: Globe,
                    },
                  ].map(({ tab, label, desc, icon: Icon }) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => {
                        setActiveTab(tab);
                        if (tab === "__preview__") {
                          setPreviewViewResetKey((k) => k + 1);
                        }
                        setFileError(null);
                        setLocalReconnect(null);
                      }}
                      className="flex items-start gap-3 rounded-xl border border-[#e8e6df] bg-white px-3.5 py-3 text-left transition-colors hover:border-[#c8c5ba] hover:bg-[#faf9f6]"
                    >
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#4a4942]" />
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-[#111110]">
                          {label}
                        </div>
                        <div className="mt-0.5 text-[12px] leading-snug text-[#5c5b55]">
                          {desc}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {configFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#6d6b63]">
                    Detected configuration files
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {configFiles.map((file) => (
                      <button
                        key={file}
                        type="button"
                        onClick={() => void handleOpenFile(file)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e8e6df] bg-[#faf9f6] px-3 py-1 font-mono text-[12px] text-[#111110] transition-colors hover:border-[#111110] hover:bg-white"
                      >
                        <ExplorerFileIcon name={file} className="h-3.5 w-3.5 shrink-0" />
                        {file}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {languageEntries.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#6d6b63]">
                    Languages detected
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {languageEntries.slice(0, 8).map(([language]) => (
                      <span
                        key={language}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#f3f2ed] px-3 py-1 font-mono text-[12px] text-[#3b3a36]"
                      >
                        <LanguageIcon language={language} className="h-3.5 w-3.5 shrink-0" />
                        {language}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-auto rounded-xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-4 py-3 text-[12.5px] leading-relaxed text-[#5c5b55]">
                {isEditable
                  ? "Select any file in the Explorer to view or edit, or describe a task in PATCH Agent."
                  : "Select any file in the Explorer to inspect, or ask PATCH Agent to explain the codebase."}
              </div>
            </div>
          ) : loadingPath === activeTab ? (
            <EditorContentSkeleton fileName={activeTab} />
          ) : localReconnect?.needed ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <input
                ref={reconnectInputRef}
                type="file"
                multiple
                webkitdirectory=""
                onChange={(e) => void handleReconnectInputChange(e)}
                className="sr-only"
                aria-hidden="true"
                tabIndex={-1}
              />
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f3f2ed] text-[#111110]">
                <FolderOpen className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-[#111110]">
                Reconnect local folder to read files
              </h2>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-[#5c5b55]">
                {localReconnect.hasSavedHandle
                  ? `Grant read-only browser access to "${localReconnect.folderName || project.localFolderName || project.name}" to view ${activeTab}.`
                  : `Select "${project.localFolderName || project.name}" to read ${activeTab} directly in your browser. Files are never uploaded.`}
              </p>
              <button
                type="button"
                onClick={() => void handleReconnectLocalFolder()}
                disabled={reconnecting}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#111110] px-5 py-2.5 text-[13px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624] disabled:opacity-60"
              >
                {reconnecting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Connecting...
                  </>
                ) : (
                  <>
                    <FolderOpen className="h-3.5 w-3.5" />
                    {localReconnect.hasSavedHandle
                      ? "Allow read access"
                      : "Reconnect folder"}
                  </>
                )}
              </button>
              {fileError && (
                <p className="mt-3 max-w-md text-[12px] text-[#8f2d27]">
                  {fileError}
                </p>
              )}
            </div>
          ) : fileError ? (
            <div className="m-6 flex items-start gap-2.5 rounded-2xl border border-[#f2d0cd] bg-[#fbeceb] p-4 text-[13px] text-[#8f2d27]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          ) : activeFile?.isBinary ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[#5c5b55]">
              <p className="text-[14px] font-medium text-[#111110]">
                Binary file preview unavailable
              </p>
              <p className="font-mono text-[12px] text-[#8b8980]">
                {activeFile.path} · {formatBytes(activeFile.size)}
              </p>
            </div>
          ) : activeFile?.truncated ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[#5c5b55]">
              <p className="text-[14px] font-medium text-[#111110]">
                File is too large to preview inline
              </p>
              <p className="font-mono text-[12px] text-[#8b8980]">
                {activeFile.path} · {formatBytes(activeFile.size)} (512 KB limit)
              </p>
            </div>
          ) : activeFile ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between gap-2 border-b border-[#f0eee8] px-4 py-2 font-mono text-[11px] text-[#8b8980]">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{activeFile.path}</span>
                  {isDirty && (
                    <span className="shrink-0 rounded-full bg-[#fcf2dc] px-2 py-0.5 text-[10px] font-medium text-[#8a5d00]">
                      Unsaved
                    </span>
                  )}
                  {savedNotice === activeFile.path && !isDirty && (
                    <span className="shrink-0 rounded-full bg-[#edf5e4] px-2 py-0.5 text-[10px] font-medium text-[#3f6b18]">
                      Saved
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span>{codeLines.length} lines</span>
                  <span>
                    {formatBytes(new TextEncoder().encode(activeContent).length)}
                  </span>
                  {isEditable && (
                    <>
                      <button
                        type="button"
                        onClick={() => handlePreviewDiff(activeFile.path)}
                        disabled={!isDirty}
                        className="inline-flex items-center gap-1 rounded-md border border-[#e8e6df] bg-[#faf9f6] px-2 py-0.5 text-[10.5px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-40"
                      >
                        <FileDiff className="h-3 w-3" />
                        Diff
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveFile(activeFile.path)}
                        disabled={savingPath === activeFile.path || !isDirty}
                        className="inline-flex items-center gap-1 rounded-md bg-[#111110] px-2.5 py-0.5 text-[10.5px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28] disabled:opacity-40"
                      >
                        {savingPath === activeFile.path ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Save className="h-3 w-3" />
                        )}
                        Save
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyContent()}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e8e6df] bg-[#faf9f6] px-2 py-0.5 text-[10.5px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3 w-3 text-[#4f7e21]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              {refreshConflicts[activeFile.path] && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[#edd9a3] bg-[#fcf6e3] px-4 py-2 text-[12px] text-[#6d4b00]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#b45309]" />
                    <span className="leading-snug">
                      {refreshConflicts[activeFile.path].kind === "deleted"
                        ? `"${activeFile.path}" was deleted outside the editor. Your unsaved edits were preserved.`
                        : `"${activeFile.path}" changed outside the editor. Your unsaved edits were preserved.`}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {refreshConflicts[activeFile.path].kind === "deleted" ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveConflict(activeFile.path, "keep_mine")
                          }
                          className="rounded-md border border-[#d4b86a] bg-white px-2.5 py-1 text-[11px] font-medium text-[#6d4b00] transition-colors hover:bg-[#faf3dd]"
                        >
                          Keep editing
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveConflict(activeFile.path, "close_tab")
                          }
                          className="rounded-md bg-[#8f2d27] px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-[#73231e]"
                        >
                          Close tab
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveConflict(activeFile.path, "keep_mine")
                          }
                          className="rounded-md border border-[#d4b86a] bg-white px-2.5 py-1 text-[11px] font-medium text-[#6d4b00] transition-colors hover:bg-[#faf3dd]"
                        >
                          Keep my changes
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleResolveConflict(activeFile.path, "load_latest")
                          }
                          className="rounded-md bg-[#111110] px-2.5 py-1 text-[11px] font-medium text-[#faf9f6] transition-colors hover:bg-[#2a2a28]"
                        >
                          Load latest version
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {pendingDiff && pendingDiff.filePath === activeFile.path ? (
                <div className="patch-scroll min-h-0 flex-1 overflow-auto bg-[#faf9f6] p-4">
                  <FileDiffViewer
                    diff={pendingDiff.diff}
                    title="Review Pending Edit"
                    reason="Inspect exact line-level changes before applying. Version fingerprint will be verified on save."
                    storageLabel={
                      project.source === "LOCAL"
                        ? "Local Browser Handle"
                        : "Database Virtual Store"
                    }
                    applying={savingPath === activeFile.path}
                    error={fileError}
                    onCancel={() => setPendingDiff(null)}
                    onApply={() => void handleSaveFile(activeFile.path)}
                  />
                </div>
              ) : isEditable ? (
                <div className="patch-scroll relative min-h-0 flex-1 overflow-auto bg-[#fcfcfa]/78 font-mono text-[12.5px] leading-[22px]">
                  <div
                    className="flex min-h-full min-w-full w-max items-stretch"
                    style={{ height: `${editorHeight}px` }}
                  >
                    <div
                      aria-hidden="true"
                      className="sticky left-0 z-10 shrink-0 select-none border-r border-[#eceae2]/80 bg-[#f7f6f1]/72 py-4 pl-3 pr-3.5 text-right tabular-nums text-[#8e8b81] backdrop-blur-sm"
                      style={{ minWidth: gutterMinWidth }}
                    >
                      {codeLines.map((_, index) => (
                        <div key={index} className="h-[22px]">
                          {index + 1}
                        </div>
                      ))}
                    </div>
                    <div className="relative min-w-0 flex-1">
                      <pre
                        aria-hidden="true"
                        className="pointer-events-none invisible whitespace-pre px-5 py-4 font-mono text-[12.5px] leading-[22px]"
                        style={{ tabSize: 2 }}
                      >
                        {activeContent}
                        {"\n"}
                      </pre>
                      <textarea
                        value={activeContent}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDrafts((prev) => ({
                            ...prev,
                            [activeFile.path]: val,
                          }));
                        }}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                            e.preventDefault();
                            void handleSaveFile(activeFile.path);
                          }
                        }}
                        wrap="off"
                        spellCheck={false}
                        autoCapitalize="off"
                        autoComplete="off"
                        autoCorrect="off"
                        aria-label={`Edit ${activeFile.path}`}
                        className="absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre bg-transparent px-5 py-4 font-mono text-[12.5px] leading-[22px] text-[#1b1a18] caret-[#111110] focus:outline-none"
                        style={{ tabSize: 2 }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="patch-scroll relative min-h-0 flex-1 overflow-auto bg-[#fcfcfa]/78 font-mono text-[12.5px] leading-[22px]">
                  <div
                    className="flex min-h-full min-w-full w-max items-stretch"
                    style={{ minHeight: `${editorHeight}px` }}
                  >
                    <div
                      aria-hidden="true"
                      className="sticky left-0 z-10 shrink-0 select-none border-r border-[#eceae2]/80 bg-[#f7f6f1]/72 py-4 pl-3 pr-3.5 text-right tabular-nums text-[#8e8b81] backdrop-blur-sm"
                      style={{ minWidth: gutterMinWidth }}
                    >
                      {codeLines.map((_, index) => (
                        <div key={index} className="h-[22px]">
                          {index + 1}
                        </div>
                      ))}
                    </div>
                    <div className="min-w-0 flex-1 py-4 px-5">
                      {codeLines.map((line, index) => (
                        <div
                          key={index}
                          className="h-[22px] whitespace-pre text-[#1b1a18]"
                          style={{ tabSize: 2 }}
                        >
                          {line || " "}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </section>

        {/* Pane 3: AI Agent Panel */}
        <AgentPanel
          project={project}
          entries={entries}
          userName={user.name || user.username}
          userEmail={user.email}
          onOpenFile={(filePath) => void handleOpenFile(filePath)}
          onOpenTerminal={() => setActiveTab("__terminal__")}
          onResolveWorkspaceFile={async (filePath) => {
            const cached = fileCache[filePath];
            if (cached) {
              if (cached.isBinary) {
                return { ok: false, error: `${filePath} is a binary file.` };
              }
              return {
                ok: true,
                file: {
                  path: cached.path,
                  content: cached.content.slice(0, 24 * 1024),
                  truncated: cached.truncated || cached.content.length > 24 * 1024,
                  size: cached.size,
                },
              };
            }

            if (project.source === "LOCAL") {
              const res = await readLocalProjectFile(project.id, filePath);
              if (res.status === "ok") {
                if (res.file.isBinary) {
                  return { ok: false, error: `${filePath} is a binary file.` };
                }
                return {
                  ok: true,
                  file: {
                    path: res.file.path,
                    content: res.file.content.slice(0, 24 * 1024),
                    truncated:
                      res.file.truncated || res.file.content.length > 24 * 1024,
                    size: res.file.size,
                  },
                };
              }
              if (res.status === "needs_reconnect") {
                return {
                  ok: false,
                  error: `Reconnect your local folder to attach ${filePath}.`,
                };
              }
              return { ok: false, error: res.error };
            }

            try {
              const params = new URLSearchParams({ path: filePath });
              const res = await fetch(
                `/api/projects/${project.id}/file?${params.toString()}`,
                { cache: "no-store" }
              );
              const data = (await res.json().catch(() => null)) as {
                file?: LoadedFile;
                error?: string;
              } | null;
              if (!res.ok || !data?.file) {
                return {
                  ok: false,
                  error: data?.error || `Unable to read ${filePath}.`,
                };
              }
              if (data.file.isBinary) {
                return { ok: false, error: `${filePath} is a binary file.` };
              }
              return {
                ok: true,
                file: {
                  path: data.file.path,
                  content: data.file.content.slice(0, 24 * 1024),
                  truncated:
                    data.file.truncated || data.file.content.length > 24 * 1024,
                  size: data.file.size,
                },
              };
            } catch {
              return { ok: false, error: `Network error reading ${filePath}.` };
            }
          }}
          onFileMutated={handleAgentFileMutated}
          onExplorerRefreshNeeded={handleExplorerRefreshNeeded}
        />
      </main>
    </div>
  );
}
