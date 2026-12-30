import { KNOWN_CONFIG_FILES } from "@/lib/projects/detection";
import {
  checkScanPathSafety,
  isBinaryExtension,
} from "@/lib/codebase/scanner-security";
import type {
  DirectoryTreeNode,
  FileCategory,
  FileInventoryEntry,
  ScannableFileEntry,
} from "@/lib/codebase/types";

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  js: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  jsx: "JSX",
  ts: "TypeScript",
  mts: "TypeScript",
  cts: "TypeScript",
  tsx: "TSX",
  py: "Python",
  pyw: "Python",
  pyi: "Python",
  java: "Java",
  c: "C",
  h: "C",
  cpp: "C++",
  cc: "C++",
  cxx: "C++",
  hpp: "C++",
  hh: "C++",
  cs: "C#",
  go: "Go",
  rs: "Rust",
  php: "PHP",
  phtml: "PHP",
  rb: "Ruby",
  rake: "Ruby",
  swift: "Swift",
  kt: "Kotlin",
  kts: "Kotlin",
  dart: "Dart",
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  scss: "SCSS",
  sass: "Sass",
  less: "Less",
  sql: "SQL",
  sh: "Shell",
  bash: "Shell",
  zsh: "Shell",
  fish: "Shell",
  ps1: "Shell",
  vue: "Vue",
  svelte: "Svelte",
  astro: "Astro",
  prisma: "Prisma",
  graphql: "GraphQL",
  gql: "GraphQL",
  json: "JSON",
  jsonc: "JSON",
  yaml: "YAML",
  yml: "YAML",
  toml: "TOML",
  xml: "XML",
  md: "Markdown",
  mdx: "Markdown",
};

const MANIFEST_FILENAMES = new Set([
  "package.json",
  "requirements.txt",
  "pyproject.toml",
  "pipfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "cargo.toml",
  "go.mod",
  "composer.json",
  "gemfile",
  "pubspec.yaml",
]);

const DOC_EXTENSIONS = new Set(["md", "mdx", "rst", "txt", "adoc"]);

const ASSET_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "ico",
  "bmp",
  "avif",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "mp4",
  "wav",
  "ogg",
  "webm",
  "mov",
  "pdf",
]);

const SCHEMA_EXTENSIONS = new Set(["prisma", "sql", "graphql", "gql"]);

const CONFIG_FILENAMES = new Set(
  Array.from(KNOWN_CONFIG_FILES).map((name) => name.toLowerCase())
);

const CONFIG_PATTERN =
  /^(\..*rc(\.(js|cjs|mjs|json|ya?ml))?|.*config\.(js|cjs|mjs|ts|mts|cts|json|ya?ml|toml)|dockerfile(\..+)?|makefile|procfile|tsconfig(\..+)?\.json|jsconfig\.json)$/i;

const TEST_PATH_PATTERN =
  /(^|\/)(__tests__|tests?|spec|specs|e2e|cypress|playwright)(\/|$)|\.(test|spec)\.[a-z0-9]+$/i;

const SOURCE_LANGUAGES = new Set([
  "JavaScript",
  "JSX",
  "TypeScript",
  "TSX",
  "Python",
  "Java",
  "C",
  "C++",
  "C#",
  "Go",
  "Rust",
  "PHP",
  "Ruby",
  "Swift",
  "Kotlin",
  "Dart",
  "HTML",
  "CSS",
  "SCSS",
  "Sass",
  "Less",
  "SQL",
  "Shell",
  "Vue",
  "Svelte",
  "Astro",
  "Prisma",
  "GraphQL",
]);

export function getExtension(fileName: string): string | null {
  const lower = fileName.toLowerCase();
  if (lower.startsWith(".") && lower.indexOf(".", 1) === -1) {
    return null;
  }
  const dotIdx = lower.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === lower.length - 1) return null;
  return lower.slice(dotIdx + 1);
}

export function detectLanguageFromFileName(fileName: string): string | null {
  const lower = fileName.toLowerCase();
  if (lower === "dockerfile" || lower.startsWith("dockerfile.")) return "Dockerfile";
  if (lower === "makefile") return "Makefile";
  const ext = getExtension(fileName);
  if (!ext) return null;
  return EXTENSION_TO_LANGUAGE[ext] ?? null;
}

export function classifyFileCategory(
  normalizedPath: string,
  fileName: string,
  ext: string | null,
  language: string | null
): {
  category: FileCategory;
  isConfig: boolean;
  isSource: boolean;
  isTest: boolean;
  isDocumentation: boolean;
  isAsset: boolean;
} {
  const lowerName = fileName.toLowerCase();
  const lowerPath = normalizedPath.toLowerCase();

  const isTest = TEST_PATH_PATTERN.test(lowerPath);
  const isManifest = MANIFEST_FILENAMES.has(lowerName);
  const isSchema =
    (ext !== null && SCHEMA_EXTENSIONS.has(ext)) ||
    lowerPath.includes("migrations/") ||
    lowerName === "schema.prisma";
  const isDoc =
    (ext !== null && DOC_EXTENSIONS.has(ext)) ||
    lowerName.startsWith("readme") ||
    lowerName.startsWith("license") ||
    lowerName.startsWith("changelog") ||
    lowerName === "contributing.md";
  const isAsset =
    (ext !== null && ASSET_EXTENSIONS.has(ext)) ||
    isBinaryExtension(normalizedPath);
  const isConfig =
    isManifest ||
    CONFIG_FILENAMES.has(lowerName) ||
    CONFIG_FILENAMES.has(lowerPath) ||
    CONFIG_PATTERN.test(lowerName);
  const isSource =
    !isAsset &&
    !isDoc &&
    !isManifest &&
    language !== null &&
    SOURCE_LANGUAGES.has(language);

  let category: FileCategory = "other";
  if (isTest) category = "test";
  else if (isManifest) category = "manifest";
  else if (isSchema) category = "schema";
  else if (isDoc) category = "documentation";
  else if (isConfig) category = "config";
  else if (isAsset) category = "asset";
  else if (isSource) category = "source";

  return {
    category,
    isConfig,
    isSource,
    isTest,
    isDocumentation: isDoc,
    isAsset,
  };
}

export interface BuildInventoryResult {
  files: FileInventoryEntry[];
  directoryPaths: string[];
  directoryTree: DirectoryTreeNode[];
  excludedFilesCount: number;
  excludedDirsCount: number;
  totalEntriesSeen: number;
  truncated: boolean;
  warnings: string[];
}

export function buildFileInventory(
  entries: ScannableFileEntry[],
  options: { maxFiles: number }
): BuildInventoryResult {
  const files: FileInventoryEntry[] = [];
  const dirSet = new Set<string>();
  const excludedDirSet = new Set<string>();
  const seenFilePaths = new Set<string>();
  const warnings: string[] = [];

  let excludedFilesCount = 0;
  let truncated = false;
  let blockedUnsafeCount = 0;
  let sensitiveBlockedCount = 0;

  for (const entry of entries) {
    const safety = checkScanPathSafety(entry.path, entry.type);
    if (!safety.normalizedPath) {
      blockedUnsafeCount += 1;
      excludedFilesCount += 1;
      continue;
    }

    if (safety.excluded) {
      if (safety.reason?.startsWith("Excluded directory:")) {
        excludedDirSet.add(safety.reason.replace("Excluded directory: ", ""));
      } else if (safety.reason?.startsWith("Sensitive")) {
        sensitiveBlockedCount += 1;
        excludedFilesCount += 1;
      } else if (entry.type === "file") {
        excludedFilesCount += 1;
      }
      continue;
    }

    const normalizedPath = safety.normalizedPath;
    const segments = normalizedPath.split("/");

    // Track all parent directories implicitly
    for (let i = 1; i < segments.length; i++) {
      dirSet.add(segments.slice(0, i).join("/"));
    }

    if (entry.type === "dir") {
      dirSet.add(normalizedPath);
      continue;
    }

    if (seenFilePaths.has(normalizedPath)) continue;
    if (files.length >= options.maxFiles) {
      truncated = true;
      continue;
    }

    seenFilePaths.add(normalizedPath);
    const name = segments[segments.length - 1];
    const extension = getExtension(name);
    const language = detectLanguageFromFileName(name);
    const classified = classifyFileCategory(
      normalizedPath,
      name,
      extension,
      language
    );

    files.push({
      path: normalizedPath,
      name,
      extension,
      category: classified.category,
      size:
        entry.size !== undefined && Number.isFinite(entry.size) && entry.size >= 0
          ? Math.floor(entry.size)
          : null,
      language,
      isConfig: classified.isConfig,
      isSource: classified.isSource,
      isTest: classified.isTest,
      isDocumentation: classified.isDocumentation,
      isAsset: classified.isAsset,
      excluded: false,
      contentAvailable: false,
      contentAnalyzed: false,
      lineCount: null,
      ...(entry.sha ? { sha: entry.sha } : {}),
    });
  }

  files.sort((a, b) => a.path.localeCompare(b.path));
  const directoryPaths = Array.from(dirSet).sort((a, b) => a.localeCompare(b));

  if (blockedUnsafeCount > 0) {
    warnings.push(
      `Blocked ${blockedUnsafeCount} unsafe path(s) (path traversal, absolute, or drive-letter references).`
    );
  }
  if (sensitiveBlockedCount > 0) {
    warnings.push(
      `Excluded ${sensitiveBlockedCount} sensitive file(s) or credential path(s) from scanning.`
    );
  }
  if (truncated) {
    warnings.push(
      `File inventory reached the limit of ${options.maxFiles} files; remaining files were not indexed.`
    );
  }

  const directoryTree = buildDirectoryTree(files, directoryPaths);

  return {
    files,
    directoryPaths,
    directoryTree,
    excludedFilesCount,
    excludedDirsCount: excludedDirSet.size,
    totalEntriesSeen: entries.length,
    truncated,
    warnings,
  };
}

export function buildDirectoryTree(
  files: FileInventoryEntry[],
  directoryPaths: string[]
): DirectoryTreeNode[] {
  const root: DirectoryTreeNode[] = [];
  const dirMap = new Map<string, DirectoryTreeNode>();

  const ensureDir = (dirPath: string): DirectoryTreeNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;

    const parts = dirPath.split("/");
    const name = parts[parts.length - 1];
    const node: DirectoryTreeNode = {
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
      parent.children!.push(node);
    }
    return node;
  };

  for (const dirPath of directoryPaths) {
    ensureDir(dirPath);
  }

  for (const file of files) {
    const parts = file.path.split("/");
    const fileNode: DirectoryTreeNode = {
      name: file.name,
      path: file.path,
      type: "file",
      category: file.category,
      language: file.language,
    };

    if (parts.length === 1) {
      root.push(fileNode);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join("/"));
      parent.children!.push(fileNode);
    }
  }

  const sortTree = (nodes: DirectoryTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.children) sortTree(node.children);
    }
  };

  sortTree(root);
  return root;
}

export function collectUnsupportedFileTypes(files: FileInventoryEntry[]): string[] {
  const unsupported = new Set<string>();
  for (const file of files) {
    if (file.language === null && file.extension && !file.isAsset) {
      unsupported.add(`.${file.extension}`);
    }
  }
  return Array.from(unsupported).sort();
}
