import type { FileTreeNode } from "@/lib/project-types";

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

export const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  ".turbo",
  ".vercel",
  ".cache",
  "out",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
  ".idea",
  ".parcel-cache",
  ".svelte-kit",
  ".nuxt",
]);

const SENSITIVE_FILE_ALLOWLIST = new Set([
  ".env.example",
  ".env.sample",
  ".env.template",
]);

const PRIVATE_KEY_FILENAMES = new Set([
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "id_ecdsa_sk",
  "id_ed25519_sk",
]);

const PRIVATE_KEY_EXTENSIONS = new Set([
  "pem",
  "key",
  "p12",
  "pfx",
  "jks",
  "keystore",
]);

export const KNOWN_CONFIG_FILES = new Set([
  "package.json",
  "tsconfig.json",
  "jsconfig.json",
  "next.config.js",
  "next.config.ts",
  "next.config.mjs",
  "vite.config.ts",
  "vite.config.js",
  "vite.config.mjs",
  "astro.config.mjs",
  "astro.config.ts",
  "nuxt.config.ts",
  "svelte.config.js",
  "tailwind.config.ts",
  "tailwind.config.js",
  "postcss.config.mjs",
  "postcss.config.js",
  "eslint.config.mjs",
  "eslint.config.js",
  "requirements.txt",
  "pyproject.toml",
  "Pipfile",
  "setup.py",
  "Cargo.toml",
  "go.mod",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "composer.json",
  "Gemfile",
  "Dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "prisma.config.ts",
  "schema.prisma",
  ".gitignore",
  ".env.example",
  "README.md",
]);

const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
  ts: "TypeScript",
  tsx: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  py: "Python",
  rs: "Rust",
  go: "Go",
  java: "Java",
  kt: "Kotlin",
  kts: "Kotlin",
  php: "PHP",
  rb: "Ruby",
  cs: "C#",
  cpp: "C++",
  cc: "C++",
  cxx: "C++",
  c: "C",
  h: "C",
  hpp: "C++",
  swift: "Swift",
  dart: "Dart",
  vue: "Vue",
  svelte: "Svelte",
  astro: "Astro",
  html: "HTML",
  css: "CSS",
  scss: "SCSS",
  sass: "Sass",
  sql: "SQL",
  prisma: "Prisma",
  sh: "Shell",
};

export function isSensitiveFileName(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (SENSITIVE_FILE_ALLOWLIST.has(lower)) return false;
  if (lower === ".env" || lower.startsWith(".env.")) return true;
  if (PRIVATE_KEY_FILENAMES.has(lower)) return true;
  const dotIndex = lower.lastIndexOf(".");
  if (dotIndex !== -1) {
    const ext = lower.slice(dotIndex + 1);
    if (PRIVATE_KEY_EXTENSIONS.has(ext)) return true;
  }
  return false;
}

export function isExcludedDirectory(dirName: string): boolean {
  return EXCLUDED_DIRECTORIES.has(dirName);
}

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
  const rootFileNames = new Set<string>();
  const allFileNames = new Set<string>();
  const configFileSet = new Set<string>();
  const languageCounts: Record<string, number> = {};

  let totalFiles = 0;
  let totalDirs = 0;

  for (const node of fileTree) {
    if (node.type === "dir") {
      totalDirs += 1;
      continue;
    }

    totalFiles += 1;
    allFileNames.add(node.name);
    const isRoot = !node.path.includes("/");
    if (isRoot) {
      rootFileNames.add(node.name);
    }

    if (KNOWN_CONFIG_FILES.has(node.name) && (isRoot || node.name === "schema.prisma")) {
      configFileSet.add(node.name);
    }

    const dotIndex = node.name.lastIndexOf(".");
    if (dotIndex !== -1) {
      const ext = node.name.slice(dotIndex + 1).toLowerCase();
      const lang = EXTENSION_LANGUAGE_MAP[ext];
      if (lang) {
        languageCounts[lang] = (languageCounts[lang] ?? 0) + 1;
      }
    }
  }

  // Prefer root-level names, falling back to anywhere in the tree for monorepos/subfolders
  const has = (fileName: string) =>
    rootFileNames.has(fileName) || allFileNames.has(fileName);

  let packageManager: string | null = null;
  if (has("pnpm-lock.yaml")) packageManager = "pnpm";
  else if (has("bun.lockb") || has("bun.lock")) packageManager = "bun";
  else if (has("yarn.lock")) packageManager = "yarn";
  else if (has("package-lock.json")) packageManager = "npm";
  else if (has("uv.lock")) packageManager = "uv";
  else if (has("poetry.lock")) packageManager = "poetry";
  else if (has("Pipfile.lock") || has("Pipfile")) packageManager = "pipenv";
  else if (has("pyproject.toml") || has("requirements.txt")) packageManager = "pip";
  else if (has("Cargo.lock") || has("Cargo.toml")) packageManager = "cargo";
  else if (has("go.sum") || has("go.mod")) packageManager = "go";
  else if (has("pom.xml")) packageManager = "maven";
  else if (has("build.gradle") || has("build.gradle.kts")) packageManager = "gradle";
  else if (has("composer.lock") || has("composer.json")) packageManager = "composer";
  else if (has("Gemfile.lock") || has("Gemfile")) packageManager = "bundler";

  const frameworks: string[] = [];
  if (
    has("next.config.ts") ||
    has("next.config.mjs") ||
    has("next.config.js")
  ) {
    frameworks.push("Next.js");
  }
  if (
    has("vite.config.ts") ||
    has("vite.config.js") ||
    has("vite.config.mjs")
  ) {
    frameworks.push("Vite");
  }
  if (has("astro.config.mjs") || has("astro.config.ts")) {
    frameworks.push("Astro");
  }
  if (has("nuxt.config.ts")) {
    frameworks.push("Nuxt");
  }
  if (has("svelte.config.js")) {
    frameworks.push("SvelteKit");
  }
  if (has("manage.py")) {
    frameworks.push("Django");
  }
  if (has("pom.xml")) {
    frameworks.push("Java / Maven");
  }
  if (has("composer.json")) {
    frameworks.push("PHP / Composer");
  }
  if (has("Cargo.toml")) {
    frameworks.push("Rust / Cargo");
  }
  if (has("go.mod")) {
    frameworks.push("Go Modules");
  }
  if (has("tailwind.config.ts") || has("tailwind.config.js")) {
    frameworks.push("Tailwind CSS");
  }
  if (has("schema.prisma") || has("prisma.config.ts")) {
    frameworks.push("Prisma");
  }

  const framework = frameworks[0] ?? null;

  // Sort languages by file count descending
  const sortedLanguages = Object.entries(languageCounts).sort(
    (a, b) => b[1] - a[1]
  );

  let primaryLanguage: string | null = sortedLanguages[0]?.[0] ?? null;
  if (!primaryLanguage) {
    if (has("tsconfig.json")) primaryLanguage = "TypeScript";
    else if (has("package.json")) primaryLanguage = "JavaScript";
    else if (has("pyproject.toml") || has("requirements.txt"))
      primaryLanguage = "Python";
    else if (has("Cargo.toml")) primaryLanguage = "Rust";
    else if (has("go.mod")) primaryLanguage = "Go";
    else if (has("pom.xml")) primaryLanguage = "Java";
    else if (has("composer.json")) primaryLanguage = "PHP";
    else if (has("Gemfile")) primaryLanguage = "Ruby";
  }

  const isEmpty = fileTree.length === 0 && options.skippedDirs.length === 0;

  let projectType = "Local project";
  if (isEmpty) {
    projectType = "Empty folder";
  } else if (framework && primaryLanguage && !framework.includes(primaryLanguage)) {
    projectType = `${framework} (${primaryLanguage})`;
  } else if (framework) {
    projectType = framework;
  } else if (primaryLanguage) {
    projectType = `${primaryLanguage} project`;
  } else if (has("package.json")) {
    projectType = "Node.js project";
  }

  const configFiles = Array.from(configFileSet).sort();

  return {
    folderName,
    projectType,
    primaryLanguage,
    languages: Object.fromEntries(sortedLanguages.slice(0, 12)),
    framework,
    frameworks,
    packageManager,
    configFiles,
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
