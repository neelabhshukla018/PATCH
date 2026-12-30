"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Folder,
  FolderOpen,
  Info,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import { PATCH_EASE } from "@/lib/motion";
import type { FileTreeNode, ProjectDTO } from "@/lib/project-types";

interface LocalProjectPickerProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectDTO) => void;
}

interface ScannedFolder {
  folderName: string;
  primaryLanguage: string | null;
  framework: string | null;
  packageManager: string | null;
  configFiles: string[];
  fileTree: FileTreeNode[];
}

interface DirectoryPickerHandle {
  name: string;
  values(): AsyncIterable<{ name: string; kind: "file" | "directory" }>;
}

const KNOWN_CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "next.config.ts",
  "next.config.mjs",
  "next.config.js",
  "vite.config.ts",
  "vite.config.js",
  "pyproject.toml",
  "requirements.txt",
  "go.mod",
  "Cargo.toml",
  "Dockerfile",
  "docker-compose.yml",
  ".env.example",
  "README.md",
]);

function hasFileSystemAccessApi(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "showDirectoryPicker" in window &&
    typeof (window as unknown as Record<string, unknown>).showDirectoryPicker ===
      "function"
  );
}

function inferLocalMetadata(entries: { name: string; kind: "file" | "directory" }[]) {
  const names = new Set(entries.map((entry) => entry.name));
  const configFiles = entries
    .filter((entry) => entry.kind === "file" && KNOWN_CONFIG_FILES.has(entry.name))
    .map((entry) => entry.name)
    .sort();

  let packageManager: string | null = null;
  if (names.has("pnpm-lock.yaml")) packageManager = "pnpm";
  else if (names.has("bun.lockb") || names.has("bun.lock")) packageManager = "bun";
  else if (names.has("yarn.lock")) packageManager = "yarn";
  else if (names.has("package-lock.json")) packageManager = "npm";
  else if (names.has("uv.lock")) packageManager = "uv";
  else if (names.has("poetry.lock")) packageManager = "poetry";
  else if (names.has("pyproject.toml") || names.has("requirements.txt")) packageManager = "pip";
  else if (names.has("Cargo.toml")) packageManager = "cargo";
  else if (names.has("go.mod")) packageManager = "go";

  let framework: string | null = null;
  if (names.has("next.config.ts") || names.has("next.config.mjs") || names.has("next.config.js")) {
    framework = "Next.js";
  } else if (names.has("vite.config.ts") || names.has("vite.config.js")) {
    framework = "Vite";
  } else if (names.has("astro.config.mjs")) {
    framework = "Astro";
  } else if (names.has("nuxt.config.ts")) {
    framework = "Nuxt";
  } else if (names.has("manage.py")) {
    framework = "Django";
  }

  let primaryLanguage: string | null = null;
  if (names.has("tsconfig.json")) primaryLanguage = "TypeScript";
  else if (names.has("package.json")) primaryLanguage = "JavaScript";
  else if (names.has("pyproject.toml") || names.has("requirements.txt")) primaryLanguage = "Python";
  else if (names.has("go.mod")) primaryLanguage = "Go";
  else if (names.has("Cargo.toml")) primaryLanguage = "Rust";

  return { configFiles, packageManager, framework, primaryLanguage };
}

const noopSubscribe = () => () => {};

export function LocalProjectPicker({
  open,
  onClose,
  onCreated,
}: LocalProjectPickerProps) {
  const supported = useSyncExternalStore(
    noopSubscribe,
    hasFileSystemAccessApi,
    () => true
  );
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scanned, setScanned] = useState<ScannedFolder | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    if (picking || saving) return;
    setError(null);
    onClose();
  };

  const handlePickFolder = async () => {
    setError(null);
    setPicking(true);
    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (options?: {
            mode?: "read" | "readwrite";
          }) => Promise<DirectoryPickerHandle>;
        }
      ).showDirectoryPicker;

      const dirHandle = await picker({ mode: "read" });
      const entries: { name: string; kind: "file" | "directory" }[] = [];

      for await (const entry of dirHandle.values()) {
        if (entries.length >= 150) break;
        entries.push({ name: entry.name, kind: entry.kind });
      }

      entries.sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
        return a.name.localeCompare(b.name);
      });

      const meta = inferLocalMetadata(entries);
      const fileTree: FileTreeNode[] = entries.map((entry) => ({
        path: entry.name,
        name: entry.name,
        type: entry.kind === "directory" ? "dir" : "file",
      }));

      setScanned({
        folderName: dirHandle.name,
        primaryLanguage: meta.primaryLanguage,
        framework: meta.framework,
        packageManager: meta.packageManager,
        configFiles: meta.configFiles,
        fileTree,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User cancelled the folder picker — no error needed
      } else if (err instanceof DOMException && err.name === "SecurityError") {
        setError(
          "Folder access was blocked by the browser. Please allow read access to the selected folder."
        );
      } else {
        setError(
          "Could not read the selected folder. Please try again with a different directory."
        );
      }
    } finally {
      setPicking(false);
    }
  };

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

      setScanned(null);
      setSaving(false);
      onCreated(data.project);
    } catch {
      setError("Network error while saving project metadata.");
      setSaving(false);
    }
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
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-3.5 text-[12.5px] leading-relaxed text-[#5c5b55]">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#111110]" />
                <div>
                  You explicitly choose which folder to share. Browsers only
                  grant temporary read-only access to that folder — continuous
                  syncing and editing will be handled by the upcoming PATCH
                  local agent.
                </div>
              </div>

              {!supported ? (
                <div className="rounded-2xl border border-[#f0d8c0] bg-[#fcf5ee] p-4 text-[13px] leading-relaxed text-[#472108]">
                  <div className="flex items-center gap-2 font-semibold">
                    <Info className="h-4 w-4 shrink-0" />
                    Browser folder picker unavailable
                  </div>
                  <p className="mt-1.5 text-[#6b4426]">
                    Your current browser does not support the File System Access
                    API (`showDirectoryPicker`). Local folder browsing requires
                    a Chromium-based desktop browser (Chrome, Edge, Arc, Brave)
                    or the future PATCH local agent.
                  </p>
                  <p className="mt-2 text-[12px] text-[#6b4426]">
                    You can still connect a GitHub repository or create a new
                    project right now.
                  </p>
                </div>
              ) : !scanned ? (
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
                    {picking ? "Waiting for folder selection..." : "Choose folder from computer"}
                  </span>
                  <span className="mt-1 text-[12px] text-[#8b8980]">
                    Only top-level metadata is scanned — no files are uploaded.
                  </span>
                </button>
              ) : (
                <div className="space-y-3 rounded-2xl border border-[#e8e6df] bg-[#faf9f6] p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-[#8b8980]">
                        Selected folder
                      </div>
                      <div className="mt-0.5 truncate text-[16px] font-semibold text-[#111110]">
                        {scanned.folderName}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handlePickFolder()}
                      className="shrink-0 rounded-full border border-[#e4e2da] bg-white px-3 py-1.5 text-[12px] font-medium text-[#111110] hover:bg-[#f3f2ed]"
                    >
                      Change
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[#5c5b55]">
                    <span className="rounded-full bg-white px-2.5 py-1 border border-[#e8e6df]">
                      {scanned.fileTree.length} top-level entries
                    </span>
                    {scanned.primaryLanguage && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#e8e6df]">
                        {scanned.primaryLanguage}
                      </span>
                    )}
                    {scanned.framework && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#e8e6df]">
                        {scanned.framework}
                      </span>
                    )}
                    {scanned.packageManager && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#e8e6df]">
                        {scanned.packageManager}
                      </span>
                    )}
                  </div>

                  {scanned.configFiles.length > 0 && (
                    <p className="text-[12px] text-[#5c5b55]">
                      Detected configs:{" "}
                      <span className="font-mono text-[#111110]">
                        {scanned.configFiles.join(", ")}
                      </span>
                    </p>
                  )}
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
                  disabled={picking || saving}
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
                      "Open in Workspace"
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
