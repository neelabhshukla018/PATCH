import type { FileTreeNode } from "@/lib/project-types";
import {
  EXCLUDED_DIRECTORIES,
  isExcludedDirectory,
  isSensitiveFileName,
} from "@/lib/projects/security";
import {
  KNOWN_CONFIG_FILES,
  detectProjectMetadataFromTree,
} from "@/lib/projects/detection";
import {
  createEmptyCapabilities,
  type ProjectCapabilities,
} from "@/lib/projects/types";

export {
  EXCLUDED_DIRECTORIES,
  KNOWN_CONFIG_FILES,
  isExcludedDirectory,
  isSensitiveFileName,
};

/**
 * Computes honest browser-side capabilities for a local folder selected in the
 * browser. Never claims command execution, tests, code search, or git access.
 */
export function getLocalBrowserCapabilities(options: {
  scanMode: "fs-access" | "webkitdirectory";
  hasActiveHandle: boolean;
}): ProjectCapabilities {
  if (!options.hasActiveHandle) {
    return createEmptyCapabilities();
  }
  const canWrite = options.scanMode === "fs-access";
  return {
    ...createEmptyCapabilities(),
    readFiles: true,
    writeFiles: canWrite,
    createFiles: canWrite,
    deleteFiles: canWrite,
  };
}

export interface FileSystemHandleBase {
  kind: "file" | "directory";
  name: string;
}

export interface FileSystemFileHandleLike extends FileSystemHandleBase {
  kind: "file";
}

export interface FileSystemDirectoryHandleLike extends FileSystemHandleBase {
  kind: "directory";
  values(): AsyncIterable<FileSystemHandleBase>;
  queryPermission?: (descriptor?: {
    mode?: "read" | "readwrite";
  }) => Promise<PermissionState>;
}

export interface DirectoryPickerWindow {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
    startIn?: string;
  }) => Promise<FileSystemDirectoryHandleLike>;
}

export interface BraveNavigator {
  brave?: {
    isBrave?: () => Promise<boolean>;
  };
}

export type DirectoryPickerUnavailableReason =
  | "insecure-context"
  | "iframe-restricted"
  | "brave-flag-disabled"
  | "unsupported-browser";

export interface DirectoryPickerCapability {
  available: boolean;
  reason: DirectoryPickerUnavailableReason | null;
  isSecureContext: boolean;
  isInIframe: boolean;
  isBrave: boolean;
  origin: string | null;
}

export interface ScanProgress {
  scannedCount: number;
  currentPath: string;
  skippedDirs: string[];
}

export interface ScannedLocalProject {
  folderName: string;
  projectType: string;
  primaryLanguage: string | null;
  languages: Record<string, number>;
  framework: string | null;
  frameworks: string[];
  packageManager: string | null;
  configFiles: string[];
  fileTree: FileTreeNode[];
  totalFiles: number;
  totalDirs: number;
  skippedDirs: string[];
  isEmpty: boolean;
  truncated: boolean;
  permissionWarnings: number;
  scanMode: "fs-access" | "webkitdirectory";
}

export const MAX_SCAN_ENTRIES = 1000;
export const MAX_SCAN_DEPTH = 6;

function isInsideIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isDirectoryPickerAvailable(): boolean {
  if (typeof window === "undefined") return false;
  const win = window as unknown as DirectoryPickerWindow;
  return Boolean(
    window.isSecureContext && typeof win.showDirectoryPicker === "function"
  );
}

export function getDirectoryPickerCapability(
  isBraveOverride = false
): DirectoryPickerCapability {
  if (typeof window === "undefined") {
    return {
      available: false,
      reason: "unsupported-browser",
      isSecureContext: true,
      isInIframe: false,
      isBrave: false,
      origin: null,
    };
  }

  const secure = Boolean(window.isSecureContext);
  const inIframe = isInsideIframe();
  const win = window as unknown as DirectoryPickerWindow;
  const hasApi = typeof win.showDirectoryPicker === "function";
  const hasBraveApi = Boolean(
    (navigator as unknown as BraveNavigator).brave?.isBrave
  );
  const isBrave = isBraveOverride || hasBraveApi;
  const origin = window.location?.origin ?? null;

  // Always grant access strictly based on actual API availability + secure context.
  // Never reject Brave or any other browser by name or user-agent.
  if (secure && hasApi) {
    return {
      available: true,
      reason: null,
      isSecureContext: secure,
      isInIframe: inIframe,
      isBrave,
      origin,
    };
  }

  let reason: DirectoryPickerUnavailableReason;
  if (!secure) {
    reason = "insecure-context";
  } else if (inIframe) {
    reason = "iframe-restricted";
  } else if (isBrave) {
    reason = "brave-flag-disabled";
  } else {
    reason = "unsupported-browser";
  }

  return {
    available: false,
    reason,
    isSecureContext: secure,
    isInIframe: inIframe,
    isBrave,
    origin,
  };
}

export async function detectIsBraveBrowser(): Promise<boolean> {
  if (typeof navigator === "undefined") return false;
  const braveApi = (navigator as unknown as BraveNavigator).brave?.isBrave;
  if (typeof braveApi === "function") {
    try {
      return Boolean(await braveApi());
    } catch {
      return false;
    }
  }
  return false;
}

export function analyzeProjectStructure(
  folderName: string,
  fileTree: FileTreeNode[],
  options: {
    skippedDirs: string[];
    truncated: boolean;
    permissionWarnings: number;
    scanMode: "fs-access" | "webkitdirectory";
  }
): ScannedLocalProject {
  let totalFiles = 0;
  let totalDirs = 0;

  for (const node of fileTree) {
    if (node.type === "dir") {
      totalDirs += 1;
    } else {
      totalFiles += 1;
    }
  }

  const detected = detectProjectMetadataFromTree(fileTree);
  const isEmpty = fileTree.length === 0 && options.skippedDirs.length === 0;

  return {
    folderName,
    projectType: isEmpty ? "Empty folder" : detected.projectType,
    primaryLanguage: detected.primaryLanguage,
    languages: detected.languages,
    framework: detected.framework,
    frameworks: detected.frameworks,
    packageManager: detected.packageManager,
    configFiles: detected.configFiles,
    fileTree,
    totalFiles,
    totalDirs,
    skippedDirs: options.skippedDirs,
    isEmpty,
    truncated: options.truncated,
    permissionWarnings: options.permissionWarnings,
    scanMode: options.scanMode,
  };
}

function sortFileTree(nodes: FileTreeNode[]): FileTreeNode[] {
  return [...nodes].sort((a, b) => {
    const aDepth = a.path.split("/").length;
    const bDepth = b.path.split("/").length;
    if (aDepth === bDepth && a.type !== b.type) {
      return a.type === "dir" ? -1 : 1;
    }
    return a.path.localeCompare(b.path);
  });
}

export async function scanDirectoryHandle(
  rootHandle: FileSystemDirectoryHandleLike,
  onProgress?: (progress: ScanProgress) => void,
  signal?: AbortSignal
): Promise<ScannedLocalProject> {
  const entries: FileTreeNode[] = [];
  const skippedDirsSet = new Set<string>();
  let truncated = false;
  let permissionWarnings = 0;

  const assertNotAborted = () => {
    if (signal?.aborted) {
      throw new DOMException("Folder scan cancelled.", "AbortError");
    }
  };

  const walk = async (
    handle: FileSystemDirectoryHandleLike,
    prefix: string,
    depth: number
  ): Promise<void> => {
    assertNotAborted();
    if (entries.length >= MAX_SCAN_ENTRIES || depth > MAX_SCAN_DEPTH) {
      truncated = true;
      return;
    }

    const batch: FileSystemHandleBase[] = [];
    try {
      for await (const entry of handle.values()) {
        assertNotAborted();
        batch.push(entry);
        // Prevent runaway iteration inside huge directories
        if (batch.length >= MAX_SCAN_ENTRIES) {
          truncated = true;
          break;
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw err;
      }
      if (
        err instanceof DOMException &&
        (err.name === "NotAllowedError" || err.name === "SecurityError")
      ) {
        permissionWarnings += 1;
        // Re-throw if the root directory itself was revoked/denied
        if (depth === 0) throw err;
        return;
      }
      if (depth === 0) throw err;
      permissionWarnings += 1;
      return;
    }

    // Sort directories first so we inspect structure predictably
    batch.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    for (const entry of batch) {
      assertNotAborted();
      if (entries.length >= MAX_SCAN_ENTRIES) {
        truncated = true;
        return;
      }

      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;

      if (entry.kind === "directory") {
        if (isExcludedDirectory(entry.name)) {
          skippedDirsSet.add(entry.name);
          continue;
        }

        entries.push({
          path: relPath,
          name: entry.name,
          type: "dir",
        });

        onProgress?.({
          scannedCount: entries.length,
          currentPath: relPath,
          skippedDirs: Array.from(skippedDirsSet),
        });

        if (depth < MAX_SCAN_DEPTH) {
          await walk(
            entry as FileSystemDirectoryHandleLike,
            relPath,
            depth + 1
          );
        } else {
          truncated = true;
        }
      } else {
        // Never include or read sensitive files (.env, private keys)
        if (isSensitiveFileName(entry.name)) {
          continue;
        }

        entries.push({
          path: relPath,
          name: entry.name,
          type: "file",
        });

        if (entries.length % 25 === 0) {
          onProgress?.({
            scannedCount: entries.length,
            currentPath: relPath,
            skippedDirs: Array.from(skippedDirsSet),
          });
        }
      }
    }
  };

  await walk(rootHandle, "", 0);

  return analyzeProjectStructure(rootHandle.name, sortFileTree(entries), {
    skippedDirs: Array.from(skippedDirsSet).sort(),
    truncated,
    permissionWarnings,
    scanMode: "fs-access",
  });
}

export function scanFileList(
  files: FileList,
  onProgress?: (progress: ScanProgress) => void,
  signal?: AbortSignal
): ScannedLocalProject {
  if (files.length === 0) {
    return analyzeProjectStructure("Selected folder", [], {
      skippedDirs: [],
      truncated: false,
      permissionWarnings: 0,
      scanMode: "webkitdirectory",
    });
  }

  const firstRel = files[0].webkitRelativePath || files[0].name;
  const folderName = firstRel.split("/")[0] || "Selected folder";

  const entries: FileTreeNode[] = [];
  const seenDirs = new Set<string>();
  const skippedDirsSet = new Set<string>();
  let truncated = false;

  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) {
      throw new DOMException("Folder scan cancelled.", "AbortError");
    }
    const file = files[i];
    const rawRel = file.webkitRelativePath || file.name;
    const segments = rawRel.split("/").filter(Boolean);
    // Strip the leading root folder name
    const innerSegments = segments.length > 1 ? segments.slice(1) : segments;
    if (innerSegments.length === 0) continue;

    // Check if any parent directory is excluded
    let excludedDir: string | null = null;
    for (let s = 0; s < innerSegments.length - 1; s++) {
      if (isExcludedDirectory(innerSegments[s])) {
        excludedDir = innerSegments[s];
        break;
      }
    }
    if (excludedDir) {
      skippedDirsSet.add(excludedDir);
      continue;
    }

    const fileName = innerSegments[innerSegments.length - 1];
    if (isSensitiveFileName(fileName)) continue;

    if (innerSegments.length - 1 > MAX_SCAN_DEPTH) {
      truncated = true;
      continue;
    }

    // Add missing parent directory nodes
    for (let s = 0; s < innerSegments.length - 1; s++) {
      if (entries.length >= MAX_SCAN_ENTRIES) {
        truncated = true;
        break;
      }
      const dirPath = innerSegments.slice(0, s + 1).join("/");
      if (!seenDirs.has(dirPath)) {
        seenDirs.add(dirPath);
        entries.push({
          path: dirPath,
          name: innerSegments[s],
          type: "dir",
        });
      }
    }

    if (entries.length >= MAX_SCAN_ENTRIES) {
      truncated = true;
      break;
    }

    entries.push({
      path: innerSegments.join("/"),
      name: fileName,
      type: "file",
      size: file.size,
    });

    if (entries.length % 50 === 0) {
      onProgress?.({
        scannedCount: entries.length,
        currentPath: innerSegments.join("/"),
        skippedDirs: Array.from(skippedDirsSet),
      });
    }
  }

  return analyzeProjectStructure(folderName, sortFileTree(entries), {
    skippedDirs: Array.from(skippedDirsSet).sort(),
    truncated,
    permissionWarnings: 0,
    scanMode: "webkitdirectory",
  });
}

export function classifyDirectoryPickerError(err: unknown): string | null {
  if (err instanceof DOMException) {
    switch (err.name) {
      case "AbortError":
        // User cancelled the native folder dialog — not an error
        return null;
      case "NotAllowedError":
        return "Permission to read the selected folder was denied or revoked. Click Choose folder again and allow read-only access when prompted.";
      case "SecurityError":
        return "The browser blocked local folder access due to security restrictions. Ensure PATCH is opened via HTTPS, http://localhost, or http://127.0.0.1 and not inside a restricted iframe.";
      case "NotFoundError":
        return "The selected folder could not be found or is no longer accessible. Please choose another directory.";
      case "InvalidStateError":
        return "The folder picker could not be opened right now. Close any open browser dialog and try again.";
      default:
        return err.message
          ? `Could not access the selected folder (${err.name}: ${err.message}).`
          : `Could not access the selected folder (${err.name}).`;
    }
  }

  if (err instanceof TypeError) {
    return "The File System Access API could not be invoked in the current browser context. Please verify your browser settings or try the standard folder chooser.";
  }

  if (err instanceof Error && err.message) {
    return `Could not read the selected folder: ${err.message}`;
  }

  return "Could not read the selected folder. Please try again with a different directory.";
}
