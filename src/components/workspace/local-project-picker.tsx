"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  Info,
  Loader2,
  X,
} from "lucide-react";
import {
  ExplorerFileIcon,
  ExplorerFolderIcon,
} from "@/components/workspace/file-icons";
import { LocalScanSkeleton } from "@/components/skeletons";
import { useAnimatedToast } from "@/components/ui/animated-toast";
import { PATCH_EASE } from "@/lib/motion";
import {
  classifyDirectoryPickerError,
  detectIsBraveBrowser,
  getDirectoryPickerCapability,
  isDirectoryPickerAvailable,
  scanDirectoryHandle,
  scanFileList,
  type DirectoryPickerWindow,
  type FileSystemDirectoryHandleLike,
  type ScannedLocalProject,
  type ScanProgress,
} from "@/lib/local-project-scanner";
import {
  setLocalProjectFiles,
  setLocalProjectHandle,
} from "@/lib/local-file-store";
import type { FileTreeNode, ProjectDTO } from "@/lib/project-types";

interface LocalProjectPickerProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectDTO) => void;
}

interface PreviewTreeNode {
  name: string;
  path: string;
  type: "file" | "dir";
  children: PreviewTreeNode[];
}

function buildPreviewTree(flat: FileTreeNode[]): PreviewTreeNode[] {
  const root: PreviewTreeNode[] = [];
  const dirMap = new Map<string, PreviewTreeNode>();

  const ensureDir = (dirPath: string): PreviewTreeNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;

    const parts = dirPath.split("/");
    const name = parts[parts.length - 1] || dirPath;
    const node: PreviewTreeNode = {
      name,
      path: dirPath,
      type: "dir",
      children: [],
    };
    dirMap.set(dirPath, node);

    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join("/"));
      parent.children.push(node);
    }
    return node;
  };

  for (const entry of flat) {
    if (entry.type === "dir") {
      ensureDir(entry.path);
    } else {
      const parts = entry.path.split("/");
      const name = parts[parts.length - 1] || entry.name;
      const fileNode: PreviewTreeNode = {
        name,
        path: entry.path,
        type: "file",
        children: [],
      };
      if (parts.length === 1) {
        root.push(fileNode);
      } else {
        const parent = ensureDir(parts.slice(0, -1).join("/"));
        parent.children.push(fileNode);
      }
    }
  }

  const sortRecursive = (items: PreviewTreeNode[]) => {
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

const BRAVE_FLAG_URL = "brave://flags/#file-system-access-api";
const noopSubscribe = () => () => {};

export function LocalProjectPicker({
  open,
  onClose,
  onCreated,
}: LocalProjectPickerProps) {
  const apiAvailable = useSyncExternalStore(
    noopSubscribe,
    isDirectoryPickerAvailable,
    () => true
  );
  const isClient = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );

  const [isBrave, setIsBrave] = useState(false);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const { addToast } = useAnimatedToast();
  const [picking, setPicking] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanned, setScanned] = useState<ScannedLocalProject | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());

  const fallbackInputRef = useRef<HTMLInputElement | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);
  const activeHandleRef = useRef<FileSystemDirectoryHandleLike | null>(null);
  const activeFilesRef = useRef<{ files: FileList; folderName: string } | null>(
    null
  );

  useEffect(() => {
    if (!open || apiAvailable) return;
    let cancelled = false;
    void detectIsBraveBrowser().then((detected) => {
      if (!cancelled && detected) {
        setIsBrave(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, apiAvailable]);

  const capability = useMemo(() => {
    if (!isClient) {
      return {
        available: true,
        reason: null,
        isSecureContext: true,
        isInIframe: false,
        isBrave: false,
        origin: null,
      };
    }
    return getDirectoryPickerCapability(isBrave);
  }, [isClient, isBrave]);

  const previewTree = useMemo(
    () => (scanned ? buildPreviewTree(scanned.fileTree) : []),
    [scanned]
  );

  const languageList = useMemo(
    () =>
      scanned
        ? Object.entries(scanned.languages)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6)
            .map(([lang]) => lang)
        : [],
    [scanned]
  );

  const busy = picking || scanning || saving;

  const handleCancelScan = () => {
    scanAbortRef.current?.abort();
    scanAbortRef.current = null;
    setScanning(false);
    setProgress(null);
  };

  const handleClose = () => {
    if (picking || saving) return;
    if (scanning) {
      handleCancelScan();
    }
    setError(null);
    onClose();
  };

  const applyScannedResult = (result: ScannedLocalProject) => {
    setScanned(result);
    const defaultExpanded = new Set<string>();
    for (const entry of result.fileTree) {
      if (
        entry.type === "dir" &&
        !entry.path.includes("/") &&
        (entry.name === "src" || entry.name === "app")
      ) {
        defaultExpanded.add(entry.path);
      }
    }
    setExpandedDirs(defaultExpanded);
  };

  const handlePickFolder = async () => {
    setError(null);

    const win = window as unknown as DirectoryPickerWindow;
    if (
      !window.isSecureContext ||
      typeof win.showDirectoryPicker !== "function"
    ) {
      setError(
        !window.isSecureContext
          ? "The File System Access API requires a secure context (HTTPS, http://localhost, or http://127.0.0.1)."
          : "window.showDirectoryPicker is unavailable in this browser context. You can use the standard folder chooser below."
      );
      return;
    }

    // Invoke showDirectoryPicker directly inside the click handler so user activation is preserved
    setPicking(true);
    let dirHandle;
    try {
      dirHandle = await win.showDirectoryPicker({ mode: "read" });
    } catch (err) {
      const message = classifyDirectoryPickerError(err);
      if (message) setError(message);
      setPicking(false);
      return;
    }

    setPicking(false);
    setScanning(true);
    activeHandleRef.current = dirHandle;
    activeFilesRef.current = null;
    setProgress({ scannedCount: 0, currentPath: dirHandle.name, skippedDirs: [] });

    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    try {
      const result = await scanDirectoryHandle(
        dirHandle,
        (nextProgress) => {
          setProgress(nextProgress);
        },
        controller.signal
      );
      if (controller.signal.aborted) return;
      applyScannedResult(result);
    } catch (err) {
      const message = classifyDirectoryPickerError(err);
      if (message) setError(message);
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      setScanning(false);
      setProgress(null);
    }
  };

  const handleTriggerFallbackPicker = () => {
    setError(null);
    fallbackInputRef.current?.click();
  };

  const handleFallbackInputChange = (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      // User cancelled the dialog
      return;
    }

    setError(null);
    setScanning(true);
    setProgress({ scannedCount: 0, currentPath: "Reading folder...", skippedDirs: [] });

    scanAbortRef.current?.abort();
    const controller = new AbortController();
    scanAbortRef.current = controller;

    try {
      const result = scanFileList(
        files,
        (nextProgress) => {
          setProgress(nextProgress);
        },
        controller.signal
      );
      activeHandleRef.current = null;
      activeFilesRef.current = { files, folderName: result.folderName };
      applyScannedResult(result);
    } catch (err) {
      const message = classifyDirectoryPickerError(err);
      if (message) setError(message);
    } finally {
      if (scanAbortRef.current === controller) {
        scanAbortRef.current = null;
      }
      setScanning(false);
      setProgress(null);
      event.target.value = "";
    }
  };

  const handleCopyBraveFlag = async () => {
    try {
      await navigator.clipboard.writeText(BRAVE_FLAG_URL);
      setCopiedFlag(true);
      addToast({
        title: "Copied to clipboard",
        message: "Paste the flag URL into Brave's address bar.",
        type: "success",
        duration: 2800,
      });
      window.setTimeout(() => setCopiedFlag(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const togglePreviewDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const renderPreviewNodes = (nodes: PreviewTreeNode[], depth = 0) =>
    nodes.map((node) => {
      const paddingLeft = 8 + depth * 14;
      if (node.type === "dir") {
        const isExpanded = expandedDirs.has(node.path);
        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => togglePreviewDir(node.path)}
              style={{ paddingLeft }}
              className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left font-mono text-[11px] text-[#3b3a36] transition-colors hover:bg-[#f3f2ed]"
            >
              {isExpanded ? (
                <ChevronDown className="h-3 w-3 shrink-0 text-[#8b8980]" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0 text-[#8b8980]" />
              )}
              <ExplorerFolderIcon name={node.name} open={isExpanded} className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{node.name}</span>
            </button>
            {isExpanded && node.children.length > 0 && (
              <div>{renderPreviewNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      return (
        <div
          key={node.path}
          style={{ paddingLeft: paddingLeft + 16 }}
          className="flex items-center gap-1.5 rounded-md py-0.5 pr-2 font-mono text-[11px] text-[#3b3a36]"
        >
          <ExplorerFileIcon name={node.name} className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{node.name}</span>
        </div>
      );
    });

  const handleConfirmRegister = async () => {
    if (!scanned) return;
    setSaving(true);
    setError(null);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: "LOCAL",
          name: scanned.folderName,
          localFolderName: scanned.folderName,
          primaryLanguage: scanned.primaryLanguage,
          languages: scanned.languages,
          framework: scanned.framework,
          packageManager: scanned.packageManager,
          configFiles: scanned.configFiles,
          fileTree: scanned.fileTree,
        }),
      });

      const data = (await response.json().catch(() => null)) as {
        project?: ProjectDTO;
        error?: string;
      } | null;

      if (!response.ok || !data?.project) {
        setError(
          data?.error || "Unable to register local project. Please try again."
        );
        setSaving(false);
        return;
      }

      if (activeHandleRef.current) {
        setLocalProjectHandle(data.project.id, activeHandleRef.current);
      } else if (activeFilesRef.current) {
        setLocalProjectFiles(
          data.project.id,
          activeFilesRef.current.files,
          activeFilesRef.current.folderName
        );
      }
      activeHandleRef.current = null;
      activeFilesRef.current = null;
      setScanned(null);
      setSaving(false);
      onCreated(data.project);
    } catch {
      setError("Network error while saving project metadata.");
      setSaving(false);
    }
  };

  const renderUnavailableNotice = () => {
    if (capability.reason === "insecure-context") {
      return (
        <div className="rounded-2xl border border-[#f0d8c0] bg-[#fcf5ee] p-4 text-[13px] leading-relaxed text-[#472108]">
          <div className="flex items-center gap-2 font-semibold">
            <Info className="h-4 w-4 shrink-0" />
            Secure context required
          </div>
          <p className="mt-1.5 text-[#6b4426]">
            The File System Access API (<code>showDirectoryPicker</code>) is only
            exposed on secure origins (<code>https://</code>,{" "}
            <code>http://localhost</code>, or <code>http://127.0.0.1</code>).
            {capability.origin ? (
              <>
                {" "}
                Current origin: <code className="font-mono">{capability.origin}</code>.
              </>
            ) : null}
          </p>
        </div>
      );
    }

    if (capability.reason === "iframe-restricted") {
      return (
        <div className="rounded-2xl border border-[#f0d8c0] bg-[#fcf5ee] p-4 text-[13px] leading-relaxed text-[#472108]">
          <div className="flex items-center gap-2 font-semibold">
            <Info className="h-4 w-4 shrink-0" />
            Folder picker restricted in embedded frame
          </div>
          <p className="mt-1.5 text-[#6b4426]">
            PATCH appears to be running inside an iframe, where browsers restrict
            direct access to <code>showDirectoryPicker</code>. Open PATCH in a
            top-level browser tab to use the native directory picker.
          </p>
        </div>
      );
    }

    if (capability.reason === "brave-flag-disabled") {
      return (
        <div className="rounded-2xl border border-[#f0d8c0] bg-[#fcf5ee] p-4 text-[13px] leading-relaxed text-[#472108]">
          <div className="flex items-center gap-2 font-semibold">
            <Info className="h-4 w-4 shrink-0" />
            File System Access API is disabled in Brave
          </div>
          <p className="mt-1.5 text-[#6b4426]">
            Brave supports <code>showDirectoryPicker</code>, but disables it by
            default for privacy. To enable the native File System Access API:
          </p>
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#e7cbb0] bg-white px-3 py-2 font-mono text-[11.5px] text-[#472108]">
            <span className="truncate">{BRAVE_FLAG_URL}</span>
            <button
              type="button"
              onClick={() => void handleCopyBraveFlag()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#e7cbb0] bg-[#fcf5ee] px-2 py-0.5 text-[10.5px] font-medium hover:bg-[#f5e7d8]"
            >
              {copiedFlag ? (
                <>
                  <Check className="h-3 w-3" />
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
          <p className="mt-2 text-[12px] text-[#6b4426]">
            Set it to <strong>Enabled</strong> and relaunch Brave, or use the
            standard read-only folder chooser below immediately.
          </p>
        </div>
      );
    }

    return (
      <div className="rounded-2xl border border-[#f0d8c0] bg-[#fcf5ee] p-4 text-[13px] leading-relaxed text-[#472108]">
        <div className="flex items-center gap-2 font-semibold">
          <Info className="h-4 w-4 shrink-0" />
          File System Access API unavailable
        </div>
        <p className="mt-1.5 text-[#6b4426]">
          Your current browser does not expose{" "}
          <code>showDirectoryPicker</code> in this context. Compatible desktop
          browsers include Chrome, Edge, Opera, Arc, and Brave (with the File
          System Access API flag enabled).
        </p>
        <p className="mt-2 text-[12px] text-[#6b4426]">
          You can use the standard read-only folder chooser below, connect a
          GitHub repository, or create a new project right now.
        </p>
      </div>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="local-project-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="absolute inset-0 bg-[#111110]/35 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.2, ease: PATCH_EASE }}
            className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[24px] border border-[#e8e6df] bg-white p-6 shadow-[0_28px_80px_-24px_rgba(17,17,16,0.28)] sm:p-7"
          >
            {/* Hidden standard folder picker used only as a genuine fallback when showDirectoryPicker is unavailable */}
            <input
              ref={fallbackInputRef}
              type="file"
              multiple
              webkitdirectory=""
              onChange={handleFallbackInputChange}
              className="sr-only"
              aria-hidden="true"
              tabIndex={-1}
            />

            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#c9bef7] text-[#25194d]">
                  <Folder className="h-4 w-4" />
                </div>
                <h2
                  id="local-project-title"
                  className="font-serif text-[28px] font-normal leading-tight tracking-[-0.02em] text-[#111110]"
                >
                  Open a local project
                </h2>
                <p className="mt-1 text-[13.5px] text-[#5c5b55]">
                  Choose a folder on your computer to inspect its structure in
                  read-only mode.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5c5b55] transition-colors hover:bg-[#f3f2ed] hover:text-[#111110]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {scanning ? (
                <LocalScanSkeleton
                  scannedCount={progress?.scannedCount ?? 0}
                  currentPath={progress?.currentPath}
                  onCancel={handleCancelScan}
                />
              ) : scanned ? (
                <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-[#8b8980]">
                        {scanned.projectType}
                      </div>
                      <div className="mt-0.5 truncate text-[16px] font-semibold text-[#111110]">
                        {scanned.folderName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        capability.available
                          ? void handlePickFolder()
                          : handleTriggerFallbackPicker()
                      }
                      className="shrink-0 rounded-full border border-[#e4e2da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
                    >
                      Change
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 font-mono text-[11px] text-[#5c5b55]">
                    <span className="rounded-full border border-[#e8e6df] bg-white px-2.5 py-1">
                      {scanned.totalFiles} files · {scanned.totalDirs} folders
                    </span>
                    {scanned.framework && (
                      <span className="rounded-full border border-[#e8e6df] bg-white px-2.5 py-1">
                        {scanned.framework}
                      </span>
                    )}
                    {scanned.packageManager && (
                      <span className="rounded-full border border-[#e8e6df] bg-white px-2.5 py-1">
                        {scanned.packageManager}
                      </span>
                    )}
                    {languageList.map((lang) => (
                      <span
                        key={lang}
                        className="rounded-full border border-[#e8e6df] bg-white px-2.5 py-1"
                      >
                        {lang}
                      </span>
                    ))}
                  </div>

                  {scanned.isEmpty ? (
                    <div className="rounded-xl border border-dashed border-[#d8d5cb] bg-white px-3.5 py-3 text-[12.5px] text-[#5c5b55]">
                      This folder is empty. You can still open it in your
                      workspace or choose a different directory.
                    </div>
                  ) : (
                    <div className="patch-scroll max-h-48 overflow-y-auto rounded-xl border border-[#e8e6df] bg-white p-2">
                      {renderPreviewNodes(previewTree)}
                    </div>
                  )}

                  {scanned.configFiles.length > 0 && (
                    <p className="text-[12px] text-[#5c5b55]">
                      Detected configs:{" "}
                      <span className="font-mono text-[#111110]">
                        {scanned.configFiles.join(", ")}
                      </span>
                    </p>
                  )}

                  {(scanned.skippedDirs.length > 0 ||
                    scanned.truncated ||
                    scanned.permissionWarnings > 0) && (
                    <div className="space-y-1 border-t border-[#eae7df] pt-2.5 text-[11.5px] text-[#6f6d65]">
                      {scanned.skippedDirs.length > 0 && (
                        <p>
                          Excluded:{" "}
                          <span className="font-mono">
                            {scanned.skippedDirs.join(", ")}
                          </span>
                        </p>
                      )}
                      {scanned.truncated && (
                        <p>
                          Large project detected — preview capped to the first
                          1,000 entries for fast analysis.
                        </p>
                      )}
                      {scanned.permissionWarnings > 0 && (
                        <p>
                          Skipped {scanned.permissionWarnings} inaccessible
                          subfolder
                          {scanned.permissionWarnings === 1 ? "" : "s"}.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : capability.available ? (
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  disabled={picking}
                  className="flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-6 py-10 text-center transition-colors hover:border-[#111110] hover:bg-[#f3f2ed]/70 disabled:opacity-60"
                >
                  {picking ? (
                    <Loader2 className="h-6 w-6 animate-spin text-[#111110]" />
                  ) : (
                    <FolderOpen className="h-6 w-6 text-[#111110]" />
                  )}
                  <span className="mt-3 text-[14px] font-semibold text-[#111110]">
                    {picking
                      ? "Waiting for folder selection..."
                      : "Choose folder from computer"}
                  </span>
                  <span className="mt-1 text-[12px] text-[#8b8980]">
                    Read-only inspection of structure and project configs — no
                    files are uploaded.
                  </span>
                </button>
              ) : (
                <div className="space-y-3">
                  {renderUnavailableNotice()}
                  <button
                    type="button"
                    onClick={handleTriggerFallbackPicker}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[#d8d5cb] bg-[#faf9f6] px-5 py-4 text-[13.5px] font-semibold text-[#111110] transition-colors hover:border-[#111110] hover:bg-[#f3f2ed]/70"
                  >
                    <FolderOpen className="h-4 w-4 text-[#111110]" />
                    Choose folder using standard browser picker
                  </button>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-[#f2d0cd] bg-[#fbeceb] px-3.5 py-2.5 text-[13px] text-[#8f2d27]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="flex flex-col-reverse gap-2.5 border-t border-[#f0eee8] pt-4 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={busy}
                  className="rounded-full border border-[#e4e2da] bg-white px-5 py-2.5 text-[13px] font-medium text-[#111110] transition-colors hover:bg-[#f3f2ed] disabled:opacity-50"
                >
                  Close
                </button>
                {scanned && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmRegister()}
                    disabled={saving}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[#111110] px-6 py-2.5 text-[13px] font-medium text-[#faf9f6] transition-colors hover:bg-[#262624] disabled:opacity-60"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Adding project...
                      </>
                    ) : (
                      "Open Project"
                    )}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
