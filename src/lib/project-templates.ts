import type { FileTreeNode, ProjectTemplateId } from "@/lib/project-types";

export interface ProjectTemplateDefinition {
  id: ProjectTemplateId;
  templateVersion: string;
  label: string;
  description: string;
  primaryLanguage: string;
  framework: string | null;
  packageManager: string | null;
  testRunner?: string | null;
  configFiles: string[];
  fileTree: FileTreeNode[];
  overviewSummary: string;
}

export const PROJECT_TEMPLATES: ProjectTemplateDefinition[] = [
  {
    id: "empty",
    templateVersion: "2.0.0",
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
    templateVersion: "2.1.0",
    label: "Next.js",
    description: "App Router layout with TypeScript, ESLint, Tailwind CSS, and Vitest.",
    primaryLanguage: "TypeScript",
    framework: "Next.js",
    packageManager: "npm",
    testRunner: "Vitest",
    configFiles: [
      "package.json",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
      "eslint.config.mjs",
      "vitest.config.ts",
      ".gitignore",
    ],
    fileTree: [
      { path: "public", name: "public", type: "dir" },
      { path: "src", name: "src", type: "dir" },
      { path: "src/app", name: "app", type: "dir" },
      { path: "src/app/layout.tsx", name: "layout.tsx", type: "file" },
      { path: "src/app/page.tsx", name: "page.tsx", type: "file" },
      { path: "src/app/page.test.ts", name: "page.test.ts", type: "file" },
      { path: "src/app/globals.css", name: "globals.css", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "eslint.config.mjs", name: "eslint.config.mjs", type: "file" },
      { path: "next-env.d.ts", name: "next-env.d.ts", type: "file" },
      { path: "next.config.ts", name: "next.config.ts", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "postcss.config.mjs", name: "postcss.config.mjs", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: "vitest.config.ts", name: "vitest.config.ts", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a complete Next.js App Router + TypeScript + Tailwind CSS v4 + ESLint + Vitest starter (`package.json`, `tsconfig.json`, `next.config.ts`, `next-env.d.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `vitest.config.ts`, `src/app/`).",
  },
  {
    id: "react-vite",
    templateVersion: "2.1.0",
    label: "React + Vite",
    description: "Fast client-side React workspace powered by Vite and Vitest.",
    primaryLanguage: "TypeScript",
    framework: "React + Vite",
    packageManager: "npm",
    testRunner: "Vitest + React Testing Library",
    configFiles: [
      "package.json",
      "tsconfig.json",
      "vite.config.ts",
      "vitest.config.ts",
      ".gitignore",
    ],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/test", name: "test", type: "dir" },
      { path: "src/test/setup.ts", name: "setup.ts", type: "file" },
      { path: "src/App.tsx", name: "App.tsx", type: "file" },
      { path: "src/App.test.tsx", name: "App.test.tsx", type: "file" },
      { path: "src/main.tsx", name: "main.tsx", type: "file" },
      { path: "src/index.css", name: "index.css", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "index.html", name: "index.html", type: "file" },
      { path: "vite.config.ts", name: "vite.config.ts", type: "file" },
      { path: "vitest.config.ts", name: "vitest.config.ts", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a React + Vite TypeScript starter layout with Vitest and React Testing Library (`index.html`, `src/main.tsx`, `src/App.tsx`, `src/App.test.tsx`, `src/test/setup.ts`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`).",
  },
  {
    id: "nodejs",
    templateVersion: "2.1.0",
    label: "Node.js",
    description: "Minimal TypeScript ESM service with Node.js built-in test runner.",
    primaryLanguage: "TypeScript",
    framework: "Node.js",
    packageManager: "npm",
    testRunner: "node --test",
    configFiles: ["package.json", "tsconfig.json", ".gitignore"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/index.ts", name: "index.ts", type: "file" },
      { path: "tests", name: "tests", type: "dir" },
      { path: "tests/index.test.mjs", name: "index.test.mjs", type: "file" },
      { path: "package.json", name: "package.json", type: "file" },
      { path: "tsconfig.json", name: "tsconfig.json", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a Node.js TypeScript starter layout and built-in test runner (`src/index.ts`, `tests/index.test.mjs`, `package.json`, `tsconfig.json`, `.gitignore`).",
  },
  {
    id: "python",
    templateVersion: "2.1.0",
    label: "Python",
    description: "Modern src-layout Python project with pyproject.toml and pytest.",
    primaryLanguage: "Python",
    framework: "Python",
    packageManager: "pip",
    testRunner: "pytest",
    configFiles: ["pyproject.toml", ".gitignore"],
    fileTree: [
      { path: "src", name: "src", type: "dir" },
      { path: "src/app", name: "app", type: "dir" },
      { path: "src/app/__init__.py", name: "__init__.py", type: "file" },
      { path: "src/app/main.py", name: "main.py", type: "file" },
      { path: "tests", name: "tests", type: "dir" },
      { path: "tests/test_main.py", name: "test_main.py", type: "file" },
      { path: "pyproject.toml", name: "pyproject.toml", type: "file" },
      { path: ".gitignore", name: ".gitignore", type: "file" },
      { path: "README.md", name: "README.md", type: "file" },
    ],
    overviewSummary:
      "Initialized with a Python src-layout starter configured for pytest (`src/app/main.py`, `tests/test_main.py`, `pyproject.toml`).",
  },
];

export function getProjectTemplate(
  id: string
): ProjectTemplateDefinition | undefined {
  return PROJECT_TEMPLATES.find((template) => template.id === id);
}

function toPackageSlug(projectName: string): string {
  const slug = projectName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "patch-project";
}

function escapeJsonString(value: string): string {
  return JSON.stringify(value).slice(1, -1);
}

function escapeTsxText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("{", "&#123;")
    .replaceAll("}", "&#125;");
}

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function getTemplateFileContent(
  templateId: string | null | undefined,
  filePath: string,
  projectName: string
): string | null {
  const slug = toPackageSlug(projectName);
  const safeName = projectName.trim() || "PATCH Project";
  const jsonName = escapeJsonString(safeName);
  const tsxName = escapeTsxText(safeName);
  const htmlName = escapeHtmlText(safeName);

  const shared: Record<string, string> = {
    ".gitignore": `node_modules
.next
out
dist
build
coverage
.env
.env.*
!.env.example
.DS_Store
*.tsbuildinfo
next-env.d.ts
`,
    "README.md": `# ${safeName}

Starter project created in **PATCH**.
`,
  };

  const nextPackageJson = {
    name: slug,
    version: "0.1.0",
    private: true,
    scripts: {
      dev: "next dev",
      build: "next build",
      start: "next start",
      lint: "eslint",
      typecheck: "tsc --noEmit",
      test: "vitest run",
      "test:watch": "vitest",
    },
    dependencies: {
      next: "^16.1.0",
      react: "^19.0.0",
      "react-dom": "^19.0.0",
    },
    devDependencies: {
      "@tailwindcss/postcss": "^4",
      "@types/node": "^22",
      "@types/react": "^19",
      "@types/react-dom": "^19",
      eslint: "^9",
      "eslint-config-next": "^16.1.0",
      tailwindcss: "^4",
      typescript: "^5",
      vitest: "^3.2.4",
    },
  };

  const reactVitePackageJson = {
    name: slug,
    version: "0.1.0",
    private: true,
    type: "module",
    scripts: {
      dev: "vite",
      build: "tsc -b && vite build",
      preview: "vite preview",
      typecheck: "tsc --noEmit",
      test: "vitest run",
      "test:watch": "vitest",
    },
    dependencies: {
      react: "^19.0.0",
      "react-dom": "^19.0.0",
    },
    devDependencies: {
      "@testing-library/jest-dom": "^6.6.3",
      "@testing-library/react": "^16.3.0",
      "@types/react": "^19",
      "@types/react-dom": "^19",
      "@vitejs/plugin-react": "^4",
      jsdom: "^26.1.0",
      typescript: "^5",
      vite: "^6",
      vitest: "^3.2.4",
    },
  };

  const nodejsPackageJson = {
    name: slug,
    version: "0.1.0",
    private: true,
    type: "module",
    scripts: {
      dev: "tsx watch src/index.ts",
      build: "tsc",
      start: "node dist/index.js",
      typecheck: "tsc --noEmit",
      test: "node --test",
    },
    devDependencies: {
      "@types/node": "^22",
      tsx: "^4",
      typescript: "^5",
    },
  };

  const templates: Record<string, Record<string, string>> = {
    empty: {
      ".gitignore": shared[".gitignore"],
      "README.md": shared["README.md"],
    },
    nextjs: {
      ".gitignore": shared[".gitignore"],
      "next.config.ts": `import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
};

export default nextConfig;
`,
      "next-env.d.ts": `/// <reference types="next" />
/// <reference types="next/image-types/global" />

// NOTE: This file should not be edited
// see https://nextjs.org/docs/app/api-reference/config/typescript for more information.
`,
      "postcss.config.mjs": `const config = {
  plugins: {
    "@tailwindcss/postcss": {},
  },
};

export default config;
`,
      "eslint.config.mjs": `import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
`,
      "package.json": `${JSON.stringify(nextPackageJson, null, 2)}\n`,
      "tsconfig.json": `${JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            lib: ["dom", "dom.iterable", "esnext"],
            allowJs: true,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            esModuleInterop: true,
            module: "esnext",
            moduleResolution: "bundler",
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: "react-jsx",
            incremental: true,
            plugins: [{ name: "next" }],
            paths: {
              "@/*": ["./src/*"],
            },
          },
          include: [
            "next-env.d.ts",
            "**/*.ts",
            "**/*.tsx",
            ".next/types/**/*.ts",
          ],
          exclude: [
            "node_modules",
            "vitest.config.ts",
            "**/*.test.ts",
            "**/*.test.tsx",
          ],
        },
        null,
        2
      )}\n`,
      "vitest.config.ts": `import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
`,
      "src/app/page.test.ts": `import { describe, expect, it } from "vitest";
import HomePage from "./page";

describe("HomePage", () => {
  it("renders the starter heading", () => {
    const tree = HomePage();
    expect(tree).toBeTruthy();
    expect(tree.type).toBe("main");
  });
});
`,
      "src/app/layout.tsx": `import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "${jsonName}",
  description: "Built with Next.js and PATCH.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
`,
      "src/app/page.tsx": `export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">${tsxName}</h1>
      <p className="mt-3 text-base text-neutral-600">
        Your Next.js App Router starter is ready.
      </p>
    </main>
  );
}
`,
      "src/app/globals.css": `@import "tailwindcss";

:root {
  color-scheme: light;
}

body {
  background: #ffffff;
  color: #111110;
  font-family: ui-sans-serif, system-ui, sans-serif;
}
`,
      "README.md": `# ${safeName}

Created with the **Next.js** starter template (v2.1.0) in PATCH.

## Scripts

- \`npm run dev\` — Start development server
- \`npm run build\` — Build for production
- \`npm run start\` — Start production server
- \`npm run lint\` — Run ESLint
- \`npm run typecheck\` — Run TypeScript type checks
- \`npm test\` — Run Vitest unit tests
- \`npm run test:watch\` — Run Vitest in watch mode
`,
    },
    "react-vite": {
      ".gitignore": shared[".gitignore"],
      "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${htmlName}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
      "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
});
`,
      "vitest.config.ts": `import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
`,
      "src/test/setup.ts": `import "@testing-library/jest-dom/vitest";
`,
      "src/App.test.tsx": `import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renders the starter heading and description", () => {
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "${jsonName}"
    );
    expect(
      screen.getByText(/React \+ Vite starter is ready/i)
    ).toBeInTheDocument();
  });
});
`,
      "package.json": `${JSON.stringify(reactVitePackageJson, null, 2)}\n`,
      "tsconfig.json": `${JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            useDefineForClassFields: true,
            lib: ["ES2022", "DOM", "DOM.Iterable"],
            module: "ESNext",
            skipLibCheck: true,
            moduleResolution: "bundler",
            isolatedModules: true,
            moduleDetection: "force",
            noEmit: true,
            jsx: "react-jsx",
            strict: true,
          },
          include: ["src"],
          exclude: ["src/test", "src/**/*.test.ts", "src/**/*.test.tsx"],
        },
        null,
        2
      )}\n`,
      "src/main.tsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
      "src/App.tsx": `export function App() {
  return (
    <main>
      <h1>${tsxName}</h1>
      <p>Your React + Vite starter is ready.</p>
    </main>
  );
}
`,
      "src/index.css": `body {
  margin: 0;
  font-family: ui-sans-serif, system-ui, sans-serif;
  background: #ffffff;
  color: #111110;
}
`,
      "README.md": `# ${safeName}

Created with the **React + Vite** starter template (v2.1.0) in PATCH.

## Scripts

- \`npm run dev\` — Start Vite dev server
- \`npm run build\` — Type-check and build for production
- \`npm run preview\` — Preview production build
- \`npm run typecheck\` — Run TypeScript type checks
- \`npm test\` — Run Vitest + React Testing Library tests
- \`npm run test:watch\` — Run Vitest in watch mode
`,
    },
    nodejs: {
      "package.json": `${JSON.stringify(nodejsPackageJson, null, 2)}\n`,
      "tsconfig.json": `${JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            outDir: "dist",
            rootDir: "src",
            strict: true,
            esModuleInterop: true,
            skipLibCheck: true,
          },
          include: ["src/**/*.ts"],
        },
        null,
        2
      )}\n`,
      "src/index.ts": `export function getGreeting(): string {
  return "${jsonName} is running.";
}

export function main(): void {
  console.log(getGreeting());
}

main();
`,
      "tests/index.test.mjs": `import assert from "node:assert/strict";
import test from "node:test";

test("node starter runtime executes test suite", () => {
  const message = "${jsonName} is running.";
  assert.ok(message.includes("is running."));
});
`,
      ".gitignore": shared[".gitignore"],
      "README.md": `# ${safeName}

Created with the **Node.js** TypeScript starter template (v2.1.0) in PATCH.

## Scripts

- \`npm run dev\` — Watch and run with tsx
- \`npm run build\` — Compile TypeScript to \`dist/\`
- \`npm run start\` — Run compiled output
- \`npm run typecheck\` — Run TypeScript type checks
- \`npm test\` — Run tests with Node.js built-in test runner
`,
    },
    python: {
      "pyproject.toml": `[project]
name = "${slug}"
version = "0.1.0"
description = "${jsonName} starter project"
requires-python = ">=3.11"
dependencies = []

[project.optional-dependencies]
dev = ["pytest>=8.0"]

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["src"]
addopts = "-q"

[build-system]
requires = ["setuptools>=68"]
build-backend = "setuptools.build_meta"
`,
      "src/app/__init__.py": `"""${jsonName} package."""
`,
      "src/app/main.py": `def main() -> None:
    print("${jsonName} is running.")


if __name__ == "__main__":
    main()
`,
      "tests/test_main.py": `from app.main import main


def test_main_runs(capsys) -> None:
    main()
    captured = capsys.readouterr()
    assert "is running" in captured.out
`,
      ".gitignore": `__pycache__/
*.py[cod]
.venv/
venv/
.env
.env.*
!.env.example
dist/
`,
      "README.md": `# ${safeName}

Created with the **Python** starter template (v2.1.0) in PATCH.

## Dependencies

Install development dependencies (including \`pytest\`) inside PATCH's isolated cached virtual environment:

- \`python -m pip install -e ".[dev]"\` — Requires approval; cached outside the database

## Testing

- \`python -m pytest\` — Run the pytest suite from the isolated virtual environment
`,
    },
  };

  const selected = templateId ? templates[templateId] : undefined;
  if (selected && filePath in selected) {
    return selected[filePath];
  }
  return shared[filePath] ?? null;
}
