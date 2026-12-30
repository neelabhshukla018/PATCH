import type { FileTreeNode } from "@/lib/project-types";

/**
 * Shared, pure project detection utilities.
 * Detects languages, frameworks, and package managers strictly from real
 * repository/folder files and manifest contents — never from project names.
 */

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
  "angular.json",
  "astro.config.mjs",
  "astro.config.ts",
  "nuxt.config.ts",
  "nuxt.config.js",
  "svelte.config.js",
  "svelte.config.ts",
  "tailwind.config.ts",
  "tailwind.config.js",
  "postcss.config.mjs",
  "postcss.config.js",
  "eslint.config.mjs",
  "eslint.config.js",
  ".eslintrc.json",
  "prettier.config.js",
  "turbo.json",
  "pnpm-workspace.yaml",
  "requirements.txt",
  "pyproject.toml",
  "Pipfile",
  "setup.py",
  "manage.py",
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
  "prisma/schema.prisma",
  ".gitignore",
  ".env.example",
  "README.md",
]);

export const EXTENSION_LANGUAGE_MAP: Record<string, string> = {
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
  hpp: "C++",
  c: "C",
  h: "C",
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

export interface DetectionResult {
  primaryLanguage: string | null;
  languages: Record<string, number>;
  framework: string | null;
  frameworks: string[];
  packageManager: string | null;
  configFiles: string[];
  projectType: string;
}

function getFileName(filePath: string): string {
  const parts = filePath.split("/");
  return parts[parts.length - 1] || filePath;
}

export function detectPackageManagerFromPaths(
  paths: Iterable<string>
): string | null {
  const rootNames = new Set<string>();
  const allNames = new Set<string>();

  for (const rawPath of paths) {
    const fileName = getFileName(rawPath);
    allNames.add(fileName);
    if (!rawPath.includes("/")) {
      rootNames.add(fileName);
    }
  }

  const has = (name: string) => rootNames.has(name) || allNames.has(name);

  if (has("pnpm-lock.yaml")) return "pnpm";
  if (has("bun.lockb") || has("bun.lock")) return "bun";
  if (has("yarn.lock")) return "yarn";
  if (has("package-lock.json")) return "npm";
  if (has("uv.lock")) return "uv";
  if (has("poetry.lock")) return "poetry";
  if (has("Pipfile.lock") || has("Pipfile")) return "pipenv";
  if (has("pyproject.toml") || has("requirements.txt")) return "pip";
  if (has("Cargo.lock") || has("Cargo.toml")) return "cargo";
  if (has("go.sum") || has("go.mod")) return "go";
  if (has("pom.xml")) return "maven";
  if (has("build.gradle") || has("build.gradle.kts")) return "gradle";
  if (has("composer.lock") || has("composer.json")) return "composer";
  if (has("Gemfile.lock") || has("Gemfile")) return "bundler";

  return null;
}

export function detectFrameworksFromFiles(
  paths: Iterable<string>,
  deps: Record<string, string> = {}
): string[] {
  const rootNames = new Set<string>();
  const allNames = new Set<string>();
  const exactPaths = new Set<string>();

  for (const rawPath of paths) {
    exactPaths.add(rawPath);
    const fileName = getFileName(rawPath);
    allNames.add(fileName);
    if (!rawPath.includes("/")) {
      rootNames.add(fileName);
    }
  }

  const has = (name: string) =>
    rootNames.has(name) || allNames.has(name) || exactPaths.has(name);

  const detected: string[] = [];
  const add = (label: string) => {
    if (!detected.includes(label)) {
      detected.push(label);
    }
  };

  // Dependency-backed detection (highest precision when package.json is read)
  if (deps.next) add("Next.js");
  if (deps.nuxt) add("Nuxt");
  if (deps.astro) add("Astro");
  if (deps["@sveltejs/kit"]) add("SvelteKit");
  else if (deps.svelte) add("Svelte");
  if (deps["@remix-run/react"] || deps["react-router"]) {
    add("Remix / React Router");
  }
  if (deps.vite && deps.react) add("React + Vite");
  else if (deps.vite) add("Vite");
  else if (deps.react) add("React");
  if (deps.vue) add("Vue");
  if (deps["@angular/core"]) add("Angular");
  if (deps.express) add("Express");
  if (deps.fastify) add("Fastify");
  if (deps.hono) add("Hono");
  if (deps["@nestjs/core"]) add("NestJS");
  if (deps.tailwindcss) add("Tailwind CSS");
  if (deps.prisma || deps["@prisma/client"]) add("Prisma");

  // File-backed detection (works even without reading file contents)
  if (
    has("next.config.ts") ||
    has("next.config.mjs") ||
    has("next.config.js")
  ) {
    add("Next.js");
  }
  if (
    has("vite.config.ts") ||
    has("vite.config.js") ||
    has("vite.config.mjs")
  ) {
    if (!detected.includes("React + Vite")) add("Vite");
  }
  if (has("angular.json")) add("Angular");
  if (has("astro.config.mjs") || has("astro.config.ts")) add("Astro");
  if (has("nuxt.config.ts") || has("nuxt.config.js")) add("Nuxt");
  if (has("svelte.config.js") || has("svelte.config.ts")) add("SvelteKit");
  if (has("manage.py")) add("Django");
  if (has("pom.xml")) add("Java / Maven");
  if (has("build.gradle") || has("build.gradle.kts")) add("Java / Gradle");
  if (has("composer.json")) add("PHP / Composer");
  if (has("Cargo.toml")) add("Rust / Cargo");
  if (has("go.mod")) add("Go Modules");
  if (has("tailwind.config.ts") || has("tailwind.config.js")) {
    add("Tailwind CSS");
  }
  if (has("schema.prisma") || has("prisma.config.ts")) add("Prisma");

  return detected;
}

export function detectLanguagesFromTree(
  fileTree: FileTreeNode[]
): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const node of fileTree) {
    if (node.type !== "file") continue;
    const dotIndex = node.name.lastIndexOf(".");
    if (dotIndex === -1) continue;
    const ext = node.name.slice(dotIndex + 1).toLowerCase();
    const lang = EXTENSION_LANGUAGE_MAP[ext];
    if (lang) {
      counts[lang] = (counts[lang] ?? 0) + 1;
    }
  }

  const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(sorted.slice(0, 12));
}

export function detectProjectType(params: {
  framework: string | null;
  primaryLanguage: string | null;
  paths: Set<string>;
  deps?: Record<string, string>;
  isEmpty?: boolean;
}): string {
  const { framework, primaryLanguage, paths, deps = {}, isEmpty = false } = params;

  if (isEmpty) return "Empty folder";
  if (paths.has("turbo.json") || paths.has("pnpm-workspace.yaml")) {
    return "Monorepo";
  }

  if (framework) {
    if (
      framework === "Next.js" ||
      framework === "Nuxt" ||
      framework === "SvelteKit" ||
      framework === "Remix / React Router"
    ) {
      return primaryLanguage
        ? `${framework} (${primaryLanguage})`
        : "Full-stack Web App";
    }
    if (primaryLanguage && !framework.includes(primaryLanguage)) {
      return `${framework} (${primaryLanguage})`;
    }
    return framework;
  }

  if (paths.has("pyproject.toml") || paths.has("requirements.txt")) {
    return "Python project";
  }
  if (paths.has("Cargo.toml")) return "Rust project";
  if (paths.has("go.mod")) return "Go project";
  if (paths.has("pom.xml") || paths.has("build.gradle") || paths.has("build.gradle.kts")) {
    return "Java project";
  }
  if (paths.has("composer.json")) return "PHP project";
  if (deps.typescript) return "TypeScript project";
  if (primaryLanguage) return `${primaryLanguage} project`;
  if (paths.has("package.json")) return "Node.js project";
  return "Project";
}

export function detectProjectMetadataFromTree(
  fileTree: FileTreeNode[],
  deps: Record<string, string> = {}
): DetectionResult {
  const filePaths: string[] = [];
  const fileNameSet = new Set<string>();
  const configFileSet = new Set<string>();

  for (const node of fileTree) {
    if (node.type !== "file") continue;
    filePaths.push(node.path);
    fileNameSet.add(node.name);
    const isRoot = !node.path.includes("/");
    if (
      KNOWN_CONFIG_FILES.has(node.path) ||
      (KNOWN_CONFIG_FILES.has(node.name) && (isRoot || node.name === "schema.prisma"))
    ) {
      configFileSet.add(isRoot ? node.name : node.path);
    }
  }

  const languages = detectLanguagesFromTree(fileTree);
  const sortedLanguages = Object.entries(languages).sort((a, b) => b[1] - a[1]);
  const frameworks = detectFrameworksFromFiles(filePaths, deps);
  const packageManager = detectPackageManagerFromPaths(filePaths);

  let primaryLanguage: string | null = sortedLanguages[0]?.[0] ?? null;
  if (!primaryLanguage) {
    if (fileNameSet.has("tsconfig.json")) primaryLanguage = "TypeScript";
    else if (fileNameSet.has("package.json")) primaryLanguage = "JavaScript";
    else if (
      fileNameSet.has("pyproject.toml") ||
      fileNameSet.has("requirements.txt")
    ) {
      primaryLanguage = "Python";
    } else if (fileNameSet.has("Cargo.toml")) primaryLanguage = "Rust";
    else if (fileNameSet.has("go.mod")) primaryLanguage = "Go";
    else if (
      fileNameSet.has("pom.xml") ||
      fileNameSet.has("build.gradle") ||
      fileNameSet.has("build.gradle.kts")
    ) {
      primaryLanguage = "Java";
    } else if (fileNameSet.has("composer.json")) primaryLanguage = "PHP";
    else if (fileNameSet.has("Gemfile")) primaryLanguage = "Ruby";
  }

  const framework = frameworks[0] ?? null;
  const projectType = detectProjectType({
    framework,
    primaryLanguage,
    paths: fileNameSet,
    deps,
    isEmpty: fileTree.length === 0,
  });

  return {
    primaryLanguage,
    languages,
    framework,
    frameworks,
    packageManager,
    configFiles: Array.from(configFileSet).sort(),
    projectType,
  };
}
