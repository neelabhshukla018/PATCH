import ts from "typescript";
import type {
  ApiRouteInfo,
  ComponentOrHookInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  FileInventoryEntry,
} from "@/lib/codebase/types";

const NEXT_HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

function toNextRoutePath(filePath: string): string {
  const match = filePath.match(/^(?:src\/)?app\/(.+)\/(?:route|page)\.[tj]sx?$/);
  if (!match) return "/";
  const segments = match[1]
    .split("/")
    .filter((s) => !(s.startsWith("(") && s.endsWith(")")));
  return "/" + segments.join("/");
}

function extractNextRouteMethods(content: string | undefined): string[] {
  if (!content) return [];
  const methods: string[] = [];
  for (const method of NEXT_HTTP_METHODS) {
    const regex = new RegExp(
      `export\\s+(?:async\\s+)?(?:function|const|let|var)\\s+${method}\\b`
    );
    if (regex.test(content)) methods.push(method);
  }
  return methods;
}

function extractPrismaModels(content: string | undefined): string[] {
  if (!content) return [];
  const models: string[] = [];
  for (const match of content.matchAll(/^\s*model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/gm)) {
    models.push(match[1]);
  }
  return models;
}

function extractSqlTables(content: string | undefined): string[] {
  if (!content) return [];
  const tables: string[] = [];
  for (const match of content.matchAll(
    /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/gi
  )) {
    if (!tables.includes(match[1])) tables.push(match[1]);
  }
  return tables;
}

function extractComponentsAndHooksFromFile(
  filePath: string,
  content: string
): ComponentOrHookInfo[] {
  const results: ComponentOrHookInfo[] = [];
  const scriptKind = filePath.endsWith(".tsx")
    ? ts.ScriptKind.TSX
    : filePath.endsWith(".jsx")
      ? ts.ScriptKind.JSX
      : filePath.endsWith(".js")
        ? ts.ScriptKind.JS
        : ts.ScriptKind.TS;

  const sf = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    false,
    scriptKind
  );

  const hasExportModifier = (node: ts.Node) =>
    ts.canHaveModifiers(node) &&
    Boolean(
      ts
        .getModifiers(node)
        ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    );

  const isJsxFile = filePath.endsWith(".tsx") || filePath.endsWith(".jsx");

  const registerName = (name: string, exported: boolean) => {
    if (/^use[A-Z][A-Za-z0-9]*$/.test(name)) {
      results.push({ name, path: filePath, kind: "hook", exported });
    } else if (isJsxFile && /^[A-Z][A-Za-z0-9]*$/.test(name)) {
      results.push({ name, path: filePath, kind: "component", exported });
    }
  };

  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      registerName(stmt.name.text, hasExportModifier(stmt));
    } else if (ts.isVariableStatement(stmt)) {
      const exported = hasExportModifier(stmt);
      for (const decl of stmt.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) ||
            ts.isFunctionExpression(decl.initializer))
        ) {
          registerName(decl.name.text, exported);
        }
      }
    }
  }

  return results;
}

export interface EntryPointAnalysisResult {
  entryPoints: EntryPoint[];
  apiRoutes: ApiRouteInfo[];
  databaseSchemas: DatabaseSchemaInfo[];
  componentsAndHooks: ComponentOrHookInfo[];
}

export function analyzeEntryPoints(
  files: FileInventoryEntry[],
  contents: Map<string, string>
): EntryPointAnalysisResult {
  const entryPoints: EntryPoint[] = [];
  const apiRoutes: ApiRouteInfo[] = [];
  const databaseSchemas: DatabaseSchemaInfo[] = [];
  const componentsAndHooks: ComponentOrHookInfo[] = [];
  const seenEntries = new Set<string>();

  const addEntry = (entry: EntryPoint) => {
    const key = `${entry.kind}:${entry.path}`;
    if (seenEntries.has(key)) return;
    seenEntries.add(key);
    entryPoints.push(entry);
  };

  for (const file of files) {
    const p = file.path;
    const lower = p.toLowerCase();
    const content = contents.get(p);

    // Next.js App Router
    if (/^(src\/)?app\/layout\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "app-layout",
        framework: "Next.js",
        description: "Root Next.js App Router layout",
      });
    } else if (/^(src\/)?app\/(.*\/)?layout\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "app-layout",
        framework: "Next.js",
        description: "Nested Next.js App Router layout",
      });
    }

    if (/^(src\/)?app\/page\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "frontend-entry",
        framework: "Next.js",
        routePath: "/",
        description: "Next.js root page",
      });
    } else if (/^(src\/)?app\/.+\/page\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "page-route",
        framework: "Next.js",
        routePath: toNextRoutePath(p),
        description: "Next.js App Router page",
      });
    }

    if (/^(src\/)?app\/api\/.+\/route\.[tj]sx?$/.test(p)) {
      const routePath = toNextRoutePath(p);
      const methods = extractNextRouteMethods(content);
      addEntry({
        path: p,
        kind: "api-route",
        framework: "Next.js",
        routePath,
        ...(methods.length > 0 ? { httpMethods: methods } : {}),
        description: "Next.js API route handler",
      });
      apiRoutes.push({
        path: p,
        routePath,
        framework: "Next.js",
        methods,
      });
    } else if (/^(src\/)?pages\/api\/.+\.[tj]sx?$/.test(p)) {
      const routePath = "/" + p.replace(/^(src\/)?pages\//, "").replace(/\.[tj]sx?$/, "");
      addEntry({
        path: p,
        kind: "api-route",
        framework: "Next.js",
        routePath,
        description: "Next.js Pages Router API route",
      });
      apiRoutes.push({
        path: p,
        routePath,
        framework: "Next.js",
        methods: [],
      });
    }

    // React / Vite
    if (/^(src\/)?main\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "frontend-entry",
        framework: "React / Vite",
        description: "Frontend application bootstrap entry",
      });
    }
    if (/^(src\/)?App\.[tj]sx?$/.test(p)) {
      addEntry({
        path: p,
        kind: "frontend-entry",
        framework: "React",
        description: "Root React App component",
      });
    }

    // Node.js backend entries
    if (/^(src\/)?(index|server|app)\.(ts|js|mjs|cjs)$/.test(p)) {
      addEntry({
        path: p,
        kind: "backend-entry",
        framework: "Node.js",
        description: "Node.js application entry point",
      });
    }

    // Python entries
    if (/^(src\/)?(main|app|wsgi|asgi)\.py$/.test(p)) {
      addEntry({
        path: p,
        kind: "backend-entry",
        framework: "Python",
        description: "Python application entry point",
      });
    } else if (/^manage\.py$/.test(p)) {
      addEntry({
        path: p,
        kind: "cli-entry",
        framework: "Django",
        description: "Django management CLI entry point",
      });
    }

    // Go / Rust entries
    if (/^(cmd\/[^/]+\/)?main\.go$/.test(p)) {
      addEntry({
        path: p,
        kind: "backend-entry",
        framework: "Go",
        description: "Go main package entry point",
      });
    }
    if (/^src\/main\.rs$/.test(p)) {
      addEntry({
        path: p,
        kind: "backend-entry",
        framework: "Rust",
        description: "Rust binary crate entry point",
      });
    }

    // Java main application class
    if (
      p.endsWith(".java") &&
      (p.endsWith("Application.java") ||
        (content && /public\s+static\s+void\s+main\s*\(/.test(content)))
    ) {
      addEntry({
        path: p,
        kind: "main-class",
        framework: "Java",
        description: "Java main application class",
      });
    }

    // Route definitions
    if (/(^|\/)(routes|router)\.(ts|js|py|rb)$/.test(lower)) {
      addEntry({
        path: p,
        kind: "route-definition",
        framework: null,
        description: "Route definition module",
      });
    }

    // Database schemas & migrations
    if (file.name.toLowerCase() === "schema.prisma") {
      addEntry({
        path: p,
        kind: "database-schema",
        framework: "Prisma",
        description: "Prisma database schema",
      });
      databaseSchemas.push({
        path: p,
        kind: "prisma",
        models: extractPrismaModels(content),
      });
    } else if (lower.includes("migrations/") && p.endsWith(".sql")) {
      addEntry({
        path: p,
        kind: "database-migration",
        framework: "SQL",
        description: "Database migration script",
      });
      databaseSchemas.push({
        path: p,
        kind: "migration",
        models: extractSqlTables(content),
      });
    } else if (p.endsWith(".sql")) {
      addEntry({
        path: p,
        kind: "database-schema",
        framework: "SQL",
        description: "SQL schema or query file",
      });
      databaseSchemas.push({
        path: p,
        kind: "sql",
        models: extractSqlTables(content),
      });
    }

    // Key config entry points
    if (
      !p.includes("/") &&
      /^(next\.config\.|vite\.config\.|tsconfig\.json|package\.json|pyproject\.toml|Cargo\.toml|go\.mod|prisma\.config\.)/.test(
        file.name
      )
    ) {
      addEntry({
        path: p,
        kind: "config-entry",
        framework: null,
        description: "Project configuration entry point",
      });
    }

    // React components and hooks (AST-extracted when content is available)
    if (
      content &&
      !file.isTest &&
      (p.endsWith(".tsx") ||
        p.endsWith(".jsx") ||
        p.endsWith(".ts") ||
        p.endsWith(".js"))
    ) {
      componentsAndHooks.push(...extractComponentsAndHooksFromFile(p, content));
    }
  }

  return {
    entryPoints,
    apiRoutes,
    databaseSchemas,
    componentsAndHooks: componentsAndHooks.slice(0, 300),
  };
}
