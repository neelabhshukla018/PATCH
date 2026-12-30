"use client";

import {
  isSensitiveFileName,
  scanDirectoryHandle,
  type FileSystemDirectoryHandleLike,
  type ScannedLocalProject,
} from "@/lib/local-project-scanner";
import { normalizeExplorerTree } from "@/lib/projects/explorer-sync";
import type { FileTreeNode } from "@/lib/project-types";

export interface LocalFileResult {
  path: string;
  content: string;
  size: number;
  isBinary: boolean;
  truncated: boolean;
}

export type LocalTreeRefreshReason =
  | "missing_handle"
  | "permission_revoked"
  | "static_snapshot";

export type LocalTreeRefreshResponse =
  | {
      status: "ok";
      folderName: string;
      fileTree: FileTreeNode[];
      scanned: ScannedLocalProject;
      truncated: boolean;
      permissionWarnings: number;
    }
  | {
      status: "needs_reconnect";
      hasSavedHandle: boolean;
      folderName?: string;
      reason: LocalTreeRefreshReason;
    }
  | {
      status: "error";
      error: string;
    };

/**
 * Re-scans the real local directory handle via the File System Access API.
 * Never reads from React state, cached project.fileTree, or the database.
 * Respects existing exclusions, sensitive-file filters, and scanning limits.
 */
export async function refreshLocalProjectTree(
  projectId: string,
  options?: { signal?: AbortSignal }
): Promise<LocalTreeRefreshResponse> {
  let source = memoryStore.get(projectId);

  if (!source) {
    const persisted = await loadPersistedHandle(projectId);
    if (!persisted) {
      return {
        status: "needs_reconnect",
        hasSavedHandle: false,
        reason: "missing_handle",
      };
    }

    try {
      const permission = persisted.queryPermission
        ? await persisted.queryPermission({ mode: "read" })
        : "prompt";
      if (permission !== "granted") {
        return {
          status: "needs_reconnect",
          hasSavedHandle: true,
          folderName: persisted.name,
          reason: "permission_revoked",
        };
      }
      source = {
        kind: "handle",
        handle: persisted,
        folderName: persisted.name,
      };
      memoryStore.set(projectId, source);
    } catch {
      return {
        status: "needs_reconnect",
        hasSavedHandle: true,
        folderName: persisted.name,
        reason: "permission_revoked",
      };
    }
  }

  if (source.kind === "files") {
    return {
      status: "needs_reconnect",
      hasSavedHandle: false,
      folderName: source.folderName,
      reason: "static_snapshot",
    };
  }

  try {
    const permission = source.handle.queryPermission
      ? await source.handle.queryPermission({ mode: "read" })
      : "granted";
    if (permission !== "granted") {
      return {
        status: "needs_reconnect",
        hasSavedHandle: true,
        folderName: source.folderName,
        reason: "permission_revoked",
      };
    }

    const scanned = await scanDirectoryHandle(
      source.handle,
      undefined,
      options?.signal
    );
    const normalized = normalizeExplorerTree(scanned.fileTree);

    return {
      status: "ok",
      folderName: source.folderName,
      fileTree: normalized.fileTree,
      scanned: {
        ...scanned,
        fileTree: normalized.fileTree,
      },
      truncated: scanned.truncated || normalized.truncated,
      permissionWarnings: scanned.permissionWarnings,
    };
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === "NotAllowedError" || err.name === "SecurityError")
    ) {
      return {
        status: "needs_reconnect",
        hasSavedHandle: true,
        folderName: source.folderName,
        reason: "permission_revoked",
      };
    }
    if (err instanceof DOMException && err.name === "NotFoundError") {
      return {
        status: "error",
        error: `Folder "${source.folderName}" could not be found or is no longer accessible.`,
      };
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        status: "error",
        error: "Folder refresh was cancelled.",
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error && err.message
          ? `Unable to refresh "${source.folderName}": ${err.message}`
          : `Unable to refresh "${source.folderName}".`,
    };
  }
}

export type LocalFileReadResponse =
  | { status: "ok"; file: LocalFileResult }
  | {
      status: "needs_reconnect";
      hasSavedHandle: boolean;
      folderName?: string;
    }
  | { status: "error"; error: string };

interface FileSystemWritableStreamLike {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}

interface FileSystemFileHandleWithWrite {
  getFile(): Promise<File>;
  createWritable?: () => Promise<FileSystemWritableStreamLike>;
}

interface FileSystemDirectoryHandleWithRead extends FileSystemDirectoryHandleLike {
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FileSystemDirectoryHandleWithRead>;
  getFileHandle(
    name: string,
    options?: { create?: boolean }
  ): Promise<FileSystemFileHandleWithWrite>;
  removeEntry?: (
    name: string,
    options?: { recursive?: boolean }
  ) => Promise<void>;
  requestPermission?: (descriptor?: {
    mode?: "read" | "readwrite";
  }) => Promise<PermissionState>;
}

type LocalProjectSource =
  | {
      kind: "handle";
      handle: FileSystemDirectoryHandleWithRead;
      folderName: string;
    }
  | {
      kind: "files";
      files: Map<string, File>;
      folderName: string;
    };

const MAX_PREVIEW_BYTES = 512 * 1024;
const IDB_NAME = "patch-local-handles";
const IDB_STORE = "handles";
const IDB_VERSION = 1;

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "tiff",
  "avif",
  "pdf",
  "zip",
  "tar",
  "gz",
  "bz2",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "wav",
  "ogg",
  "mp4",
  "mov",
  "webm",
  "avi",
  "exe",
  "dll",
  "so",
  "dylib",
  "wasm",
  "bin",
  "db",
  "sqlite",
  "sqlite3",
]);

const memoryStore = new Map<string, LocalProjectSource>();

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function persistHandle(
  projectId: string,
  handle: FileSystemDirectoryHandleWithRead
): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(handle, projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // IndexedDB persistence is optional; ignore failures
  } finally {
    db.close();
  }
}

async function loadPersistedHandle(
  projectId: string
): Promise<FileSystemDirectoryHandleWithRead | null> {
  const db = await openHandleDb();
  if (!db) return null;
  try {
    return await new Promise<FileSystemDirectoryHandleWithRead | null>(
      (resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const req = tx.objectStore(IDB_STORE).get(projectId);
        req.onsuccess = () =>
          resolve((req.result as FileSystemDirectoryHandleWithRead) ?? null);
        req.onerror = () => resolve(null);
      }
    );
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export function setLocalProjectHandle(
  projectId: string,
  handle: FileSystemDirectoryHandleLike
): void {
  const readHandle = handle as FileSystemDirectoryHandleWithRead;
  memoryStore.set(projectId, {
    kind: "handle",
    handle: readHandle,
    folderName: handle.name,
  });
  void persistHandle(projectId, readHandle);
}

export function setLocalProjectFiles(
  projectId: string,
  files: FileList,
  folderName: string
): void {
  const fileMap = new Map<string, File>();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const rawRel = file.webkitRelativePath || file.name;
    const segments = rawRel.split("/").filter(Boolean);
    const innerPath =
      segments.length > 1 ? segments.slice(1).join("/") : file.name;
    if (!innerPath) continue;
    const name = segments[segments.length - 1] || file.name;
    if (isSensitiveFileName(name)) continue;
    fileMap.set(innerPath, file);
  }

  memoryStore.set(projectId, {
    kind: "files",
    files: fileMap,
    folderName,
  });
}

export function hasActiveLocalSource(projectId: string): boolean {
  return memoryStore.has(projectId);
}

export function hasActiveLocalHandle(projectId: string): boolean {
  const source = memoryStore.get(projectId);
  return source?.kind === "handle";
}

/**
 * Returns the active in-memory FileSystemDirectoryHandle for a local project
 * (used by browser FileSystemObserver for automatic external change detection).
 */
export function getActiveLocalHandle(
  projectId: string
): FileSystemDirectoryHandleLike | null {
  const source = memoryStore.get(projectId);
  return source?.kind === "handle" ? source.handle : null;
}

export async function writeProjectSnapshotToFolder(
  projectId: string,
  rootHandle: FileSystemDirectoryHandleLike,
  dirs: string[],
  files: { path: string; content: string }[]
): Promise<{ writtenCount: number; folderName: string }> {
  const dirHandle = rootHandle as FileSystemDirectoryHandleWithRead;

  for (const dirPath of dirs) {
    const normalized = normalizeLocalPath(dirPath);
    if (!normalized) continue;
    let current = dirHandle;
    for (const seg of normalized.split("/")) {
      current = await current.getDirectoryHandle(seg, { create: true });
    }
  }

  let writtenCount = 0;
  for (const file of files) {
    const normalized = normalizeLocalPath(file.path);
    if (!normalized) continue;
    const parts = normalized.split("/");
    const fileName = parts[parts.length - 1];
    if (isSensitiveFileName(fileName)) continue;

    let current = dirHandle;
    for (let i = 0; i < parts.length - 1; i++) {
      current = await current.getDirectoryHandle(parts[i], { create: true });
    }

    const fileHandle = await current.getFileHandle(fileName, { create: true });
    if (!fileHandle.createWritable) {
      throw new Error(
        "Your browser does not support writing files via createWritable()."
      );
    }
    const writable = await fileHandle.createWritable();
    await writable.write(file.content);
    await writable.close();
    writtenCount += 1;
  }

  setLocalProjectHandle(projectId, rootHandle);
  return { writtenCount, folderName: rootHandle.name };
}

export async function checkSavedLocalHandle(
  projectId: string
): Promise<{ exists: boolean; folderName?: string; granted: boolean }> {
  const inMemory = memoryStore.get(projectId);
  if (inMemory) {
    if (inMemory.kind === "files") {
      return { exists: true, folderName: inMemory.folderName, granted: true };
    }
    try {
      const state = inMemory.handle.queryPermission
        ? await inMemory.handle.queryPermission({ mode: "read" })
        : "granted";
      return {
        exists: true,
        folderName: inMemory.folderName,
        granted: state === "granted",
      };
    } catch {
      return { exists: true, folderName: inMemory.folderName, granted: false };
    }
  }

  const persisted = await loadPersistedHandle(projectId);
  if (!persisted) return { exists: false, granted: false };

  try {
    const state = persisted.queryPermission
      ? await persisted.queryPermission({ mode: "read" })
      : "prompt";
    if (state === "granted") {
      memoryStore.set(projectId, {
        kind: "handle",
        handle: persisted,
        folderName: persisted.name,
      });
    }
    return {
      exists: true,
      folderName: persisted.name,
      granted: state === "granted",
    };
  } catch {
    return { exists: true, folderName: persisted.name, granted: false };
  }
}

export async function requestSavedLocalHandlePermission(
  projectId: string
): Promise<"granted" | "denied" | "missing"> {
  const inMemory = memoryStore.get(projectId);
  const handle =
    inMemory?.kind === "handle"
      ? inMemory.handle
      : await loadPersistedHandle(projectId);

  if (!handle) return "missing";

  if (!handle.requestPermission) {
    memoryStore.set(projectId, {
      kind: "handle",
      handle,
      folderName: handle.name,
    });
    return "granted";
  }

  try {
    const state = await handle.requestPermission({ mode: "read" });
    if (state === "granted") {
      memoryStore.set(projectId, {
        kind: "handle",
        handle,
        folderName: handle.name,
      });
      return "granted";
    }
    return "denied";
  } catch {
    return "denied";
  }
}

async function readFileObject(
  path: string,
  file: File
): Promise<LocalFileResult> {
  if (file.size > MAX_PREVIEW_BYTES) {
    return {
      path,
      content: "",
      size: file.size,
      isBinary: false,
      truncated: true,
    };
  }

  const fileName = path.split("/").pop() || path;
  const dotIdx = fileName.lastIndexOf(".");
  const ext = dotIdx !== -1 ? fileName.slice(dotIdx + 1).toLowerCase() : "";
  if (BINARY_EXTENSIONS.has(ext)) {
    return {
      path,
      content: "",
      size: file.size,
      isBinary: true,
      truncated: false,
    };
  }

  const slice = file.slice(0, 8192);
  const bytes = new Uint8Array(await slice.arrayBuffer());
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) {
      return {
        path,
        content: "",
        size: file.size,
        isBinary: true,
        truncated: false,
      };
    }
  }

  const content = await file.text();
  return {
    path,
    content,
    size: file.size,
    isBinary: false,
    truncated: false,
  };
}

export async function readLocalProjectFile(
  projectId: string,
  filePath: string
): Promise<LocalFileReadResponse> {
  const fileName = filePath.split("/").pop() || filePath;
  if (isSensitiveFileName(fileName)) {
    return {
      status: "error",
      error: "Reading sensitive files (.env, private keys) is blocked for security.",
    };
  }

  let source = memoryStore.get(projectId);

  if (!source) {
    const persisted = await loadPersistedHandle(projectId);
    if (!persisted) {
      return { status: "needs_reconnect", hasSavedHandle: false };
    }

    try {
      const permission = persisted.queryPermission
        ? await persisted.queryPermission({ mode: "read" })
        : "prompt";
      if (permission !== "granted") {
        return {
          status: "needs_reconnect",
          hasSavedHandle: true,
          folderName: persisted.name,
        };
      }
      source = {
        kind: "handle",
        handle: persisted,
        folderName: persisted.name,
      };
      memoryStore.set(projectId, source);
    } catch {
      return {
        status: "needs_reconnect",
        hasSavedHandle: true,
        folderName: persisted.name,
      };
    }
  }

  if (source.kind === "files") {
    const file = source.files.get(filePath);
    if (!file) {
      return {
        status: "error",
        error: `Could not locate "${filePath}" in the selected folder.`,
      };
    }
    try {
      const result = await readFileObject(filePath, file);
      return { status: "ok", file: result };
    } catch {
      return {
        status: "error",
        error: `Unable to read "${filePath}".`,
      };
    }
  }

  try {
    const parts = filePath.split("/").filter(Boolean);
    let currentDir = source.handle;
    for (let i = 0; i < parts.length - 1; i++) {
      currentDir = await currentDir.getDirectoryHandle(parts[i]);
    }
    const fileHandle = await currentDir.getFileHandle(parts[parts.length - 1]);
    const file = await fileHandle.getFile();
    const result = await readFileObject(filePath, file);
    return { status: "ok", file: result };
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === "NotAllowedError" || err.name === "SecurityError")
    ) {
      return {
        status: "needs_reconnect",
        hasSavedHandle: true,
        folderName: source.folderName,
      };
    }
    if (err instanceof DOMException && err.name === "NotFoundError") {
      return {
        status: "error",
        error: `"${filePath}" was moved, deleted, or is no longer accessible.`,
      };
    }
    return {
      status: "error",
      error: `Unable to read "${filePath}" from your local folder.`,
    };
  }
}

export type LocalWriteResult<T = void> =
  | { status: "ok"; data: T }
  | { status: "needs_reconnect"; hasSavedHandle: boolean; folderName?: string }
  | { status: "error"; error: string };

function normalizeLocalPath(raw: string): string | null {
  const normalized = raw
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/+/g, "/")
    .trim();
  if (!normalized || normalized.length > 500) return null;
  const parts = normalized.split("/");
  for (const part of parts) {
    if (!part || part === "." || part === "..") return null;
  }
  return parts.join("/");
}

async function resolveWritableHandle(
  projectId: string
): Promise<LocalWriteResult<FileSystemDirectoryHandleWithRead>> {
  let source = memoryStore.get(projectId);

  if (!source) {
    const persisted = await loadPersistedHandle(projectId);
    if (!persisted) {
      return { status: "needs_reconnect", hasSavedHandle: false };
    }
    source = {
      kind: "handle",
      handle: persisted,
      folderName: persisted.name,
    };
    memoryStore.set(projectId, source);
  }

  if (source.kind === "files") {
    return {
      status: "error",
      error:
        "Editing local files requires the File System Access API (showDirectoryPicker). Enable brave://flags/#file-system-access-api in Brave or use Chrome/Edge/Arc, then reconnect the folder.",
    };
  }

  try {
    const currentPermission = source.handle.queryPermission
      ? await source.handle.queryPermission({ mode: "readwrite" })
      : "prompt";

    if (currentPermission !== "granted") {
      if (!source.handle.requestPermission) {
        return {
          status: "error",
          error: "Browser does not support write permission requests for this folder.",
        };
      }
      const nextPermission = await source.handle.requestPermission({
        mode: "readwrite",
      });
      if (nextPermission !== "granted") {
        return {
          status: "error",
          error:
            "Write permission was denied. Allow edit access when prompted to save changes to disk.",
        };
      }
    }

    return { status: "ok", data: source.handle };
  } catch {
    return {
      status: "needs_reconnect",
      hasSavedHandle: true,
      folderName: source.folderName,
    };
  }
}

export async function writeLocalProjectFile(
  projectId: string,
  rawPath: string,
  content: string
): Promise<LocalWriteResult<LocalFileResult>> {
  const filePath = normalizeLocalPath(rawPath);
  if (!filePath) {
    return { status: "error", error: "Invalid file path." };
  }

  const fileName = filePath.split("/").pop() || filePath;
  if (isSensitiveFileName(fileName)) {
    return {
      status: "error",
      error: "Writing sensitive files (.env, private keys) is blocked for security.",
    };
  }

  const size = new TextEncoder().encode(content).length;
  if (size > MAX_PREVIEW_BYTES) {
    return {
      status: "error",
      error: "File exceeds the 512 KB inline save limit.",
    };
  }

  const handleResult = await resolveWritableHandle(projectId);
  if (handleResult.status !== "ok") return handleResult;

  try {
    const parts = filePath.split("/");
    let currentDir = handleResult.data;
    for (let i = 0; i < parts.length - 1; i++) {
      currentDir = await currentDir.getDirectoryHandle(parts[i], {
        create: true,
      });
    }

    const fileHandle = await currentDir.getFileHandle(parts[parts.length - 1], {
      create: true,
    });

    if (!fileHandle.createWritable) {
      return {
        status: "error",
        error: "Your browser does not support writing files via createWritable().",
      };
    }

    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();

    return {
      status: "ok",
      data: {
        path: filePath,
        content,
        size,
        isBinary: false,
        truncated: false,
      },
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      return {
        status: "error",
        error: "Write permission was denied for this file.",
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error && err.message
          ? `Unable to save "${filePath}": ${err.message}`
          : `Unable to save "${filePath}" to disk.`,
    };
  }
}

export async function createLocalProjectEntry(
  projectId: string,
  rawPath: string,
  type: "file" | "dir"
): Promise<LocalWriteResult<{ createdPath: string; file?: LocalFileResult }>> {
  const targetPath = normalizeLocalPath(rawPath);
  if (!targetPath) {
    return {
      status: "error",
      error: "Please enter a valid relative file or folder path.",
    };
  }

  const entryName = targetPath.split("/").pop() || targetPath;
  if (type === "file" && isSensitiveFileName(entryName)) {
    return {
      status: "error",
      error: "Creating sensitive files (.env, private keys) is blocked for security.",
    };
  }

  const handleResult = await resolveWritableHandle(projectId);
  if (handleResult.status !== "ok") return handleResult;

  try {
    const parts = targetPath.split("/");
    let currentDir = handleResult.data;

    if (type === "dir") {
      for (const seg of parts) {
        currentDir = await currentDir.getDirectoryHandle(seg, { create: true });
      }
      return { status: "ok", data: { createdPath: targetPath } };
    }

    for (let i = 0; i < parts.length - 1; i++) {
      currentDir = await currentDir.getDirectoryHandle(parts[i], {
        create: true,
      });
    }

    const fileHandle = await currentDir.getFileHandle(parts[parts.length - 1], {
      create: true,
    });
    const existingFile = await fileHandle.getFile();
    const content = await existingFile.text();
    const size = existingFile.size;

    return {
      status: "ok",
      data: {
        createdPath: targetPath,
        file: {
          path: targetPath,
          content,
          size,
          isBinary: false,
          truncated: false,
        },
      },
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      return {
        status: "error",
        error: "Write permission was denied for this folder.",
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error && err.message
          ? `Unable to create "${targetPath}": ${err.message}`
          : `Unable to create "${targetPath}".`,
    };
  }
}

export async function isLocalDirectoryEmpty(
  projectId: string,
  rawPath: string
): Promise<LocalWriteResult<{ exists: boolean; empty: boolean }>> {
  const targetPath = normalizeLocalPath(rawPath);
  if (!targetPath) {
    return { status: "error", error: "Invalid folder path." };
  }

  const handleResult = await resolveWritableHandle(projectId);
  if (handleResult.status !== "ok") return handleResult;

  try {
    const parts = targetPath.split("/");
    let currentDir = handleResult.data;
    for (const seg of parts) {
      currentDir = await currentDir.getDirectoryHandle(seg);
    }

    const iterable = currentDir as FileSystemDirectoryHandleWithRead & {
      entries?: () => AsyncIterableIterator<[string, unknown]>;
    };
    if (typeof iterable.entries === "function") {
      for await (const _entry of iterable.entries()) {
        void _entry;
        return { status: "ok", data: { exists: true, empty: false } };
      }
      return { status: "ok", data: { exists: true, empty: true } };
    }

    return {
      status: "error",
      error: "Browser cannot inspect folder contents safely before removing it.",
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError") {
      return { status: "ok", data: { exists: false, empty: true } };
    }
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      return {
        status: "error",
        error: "Permission was denied while checking folder contents.",
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error && err.message
          ? `Unable to inspect "${targetPath}": ${err.message}`
          : `Unable to inspect "${targetPath}".`,
    };
  }
}

export async function deleteLocalProjectEntry(
  projectId: string,
  rawPath: string,
  type: "file" | "dir",
  options?: { recursive?: boolean }
): Promise<LocalWriteResult<{ deletedPath: string }>> {
  const targetPath = normalizeLocalPath(rawPath);
  if (!targetPath) {
    return { status: "error", error: "Invalid path." };
  }

  const handleResult = await resolveWritableHandle(projectId);
  if (handleResult.status !== "ok") return handleResult;

  try {
    const parts = targetPath.split("/");
    let parentDir = handleResult.data;
    for (let i = 0; i < parts.length - 1; i++) {
      parentDir = await parentDir.getDirectoryHandle(parts[i]);
    }

    if (!parentDir.removeEntry) {
      return {
        status: "error",
        error: "Your browser does not support deleting entries via removeEntry().",
      };
    }

    const recursive = options?.recursive ?? type === "dir";
    await parentDir.removeEntry(parts[parts.length - 1], { recursive });

    return { status: "ok", data: { deletedPath: targetPath } };
  } catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError") {
      return { status: "ok", data: { deletedPath: targetPath } };
    }
    if (err instanceof DOMException && err.name === "NotAllowedError") {
      return {
        status: "error",
        error: "Write permission was denied for this folder.",
      };
    }
    if (err instanceof DOMException && err.name === "InvalidModificationError") {
      return {
        status: "error",
        error: `Cannot remove "${targetPath}" because it is not empty.`,
      };
    }
    return {
      status: "error",
      error:
        err instanceof Error && err.message
          ? `Unable to delete "${targetPath}": ${err.message}`
          : `Unable to delete "${targetPath}".`,
    };
  }
}
