import type { FileTreeNode, ProjectTemplateId } from "@/lib/project-types";

export interface ProjectTemplateDefinition {
  id: ProjectTemplateId;
  label: string;
  description: string;
  primaryLanguage: string;
  framework: string | null;
  packageManager: string | null;
  configFiles: string[];
  fileTree: FileTreeNode[];
  overviewSummary: string;
}

export const PROJECT_TEMPLATES: ProjectTemplateDefinition[] = [
  {
    id: "empty",
    label: "Empty Project",
    description: "A clean workspace with just a README and gitignore.",
    primaryLanguage: "Markdown",
    framework: null,
    packageManager: null,
    configFiles: [".gitignore"],
    fileTree: [
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized as an empty PATCH project with a starter README.md and .gitignore structure.",
  },
  {
    id: "nextjs",
    label: "Next.js",
    description: "App Router layout with TypeScript and Tailwind CSS.",
    primaryLanguage: "TypeScript",
    framework: "Next.js",
    packageManager: "npm",
    configFiles: ["package.json", "tsconfig.json", "next.config.ts"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/app", name: "app", type: "dir" },
      { path: "src/app/layout.tsx", name: "layout.tsx", type: "file" },
      { path: "src/app/page.tsx", name: "page.tsx", type: "file" },
      { path: "src/app/globals.css", name: "globals.css", type: "file" },
      { path: "next.config.ts", name: "next.config.ts", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a Next.js App Router + TypeScript starter layout (`src/app/layout.tsx`, `src/app/page.tsx`, `next.config.ts`, `tsconfig.json`).",
  },
  {
    id: "react-vite",
    label: "React + Vite",
    description: "Fast client-side React workspace powered by Vite.",
    primaryLanguage: "TypeScript",
    framework: "React + Vite",
    packageManager: "npm",
    configFiles: ["package.json", "tsconfig.json", "vite.config.ts"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/App.tsx", name: "App.tsx", type: "file" },
      { path: "src/main.tsx", name: "main.tsx", type: "file" },
      { path: "src/index.css", name: "index.css", type: "file" },
      { path: "index.html", name: "index.html", type: "file" },
      { path: "vite.config.ts", name: "vite.config.ts", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a React + Vite TypeScript starter layout (`index.html`, `src/main.tsx`, `src/App.tsx`, `vite.config.ts`).",
  },
  {
    id: "nodejs",
    label: "Node.js",
    description: "Minimal TypeScript ESM service and utility starter.",
    primaryLanguage: "TypeScript",
    framework: "Node.js",
    packageManager: "npm",
    configFiles: ["package.json", "tsconfig.json"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/index.ts", name: "index.ts", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a Node.js TypeScript starter layout (`src/index.ts`, `package.json`, `tsconfig.json`).",
  },
  {
    id: "python",
    label: "Python",
    description: "Modern src-layout Python project with pyproject.toml.",
    primaryLanguage: "Python",
    framework: "Python",
    packageManager: "pip",
    configFiles: ["pyproject.toml", ".gitignore"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/app", name: "app", type: "dir" },
      { path: "src/app/__init__.py", name: "__init__.py", type: "file" },
      { path: "src/app/main.py", name: "main.py", type: "file" },
      { path: "tests", name: "tests", type: "dir" },
      { path: "pyproject.toml", name: "pyproject.toml", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a Python src-layout starter (`src/app/main.py`, `tests/`, `pyproject.toml`).",
  },
];

export function getProjectTemplate(
  id: string
): ProjectTemplateDefinition | undefined {
  return PROJECT_TEMPLATES.find((template) => template.id === id);
}
