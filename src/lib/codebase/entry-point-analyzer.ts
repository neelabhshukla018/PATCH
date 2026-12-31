import ts from "typescript";
import type {
  ApiRouteInfo,
  ComponentOrHookInfo,
  DatabaseSchemaInfo,
  EntryPoint,
  EntryPointClassification,
  EntryPointKind,
  FileInventoryEntry,
  FileRelationship,
} from "@/lib/codebase/types";

const NEXT_HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const EXPRESS_HTTP_METHODS = new Set([
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "options",
  "head",
  "all",
]);

function getEntryPointClassification(kind: EntryPointKind): EntryPointClassification {
  switch (kind) {
    case "config-entry":
      return "configuration";
    case "build-entry":
      return "build";
    case "test-entry":
      return "test";
    case "database-schema":
    case "database-migration":
      return "schema";
    default:
      return "application";
  }
}

function getScriptKind(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function joinRoutePaths(basePath: string, childPath: string): string {
  const normBase = basePath === "/" ? "" : basePath.replace(/\/+$/, "");
  const normChild = childPath.startsWith("/") ? childPath : `/${childPath}`;
  const combined = `${normBase}${normChild}`.replace(/\/{2,}/g, "/");
  return combined.length > 1 && combined.endsWith("/")
    ? combined.slice(0, -1)
    : combined || "/";
}

function extractRoutePathArg(
  expr: ts.Expression
): { path: string; dynamic: boolean; note?: string } {
  if (ts.isStringLiteralLike(expr)) {
    return { path: expr.text || "/", dynamic: false };
  }
  if (ts.isNoSubstitutionTemplateLiteral(expr)) {
    return { path: expr.text || "/", dynamic: false };
  }
  if (ts.isTemplateExpression(expr)) {
    const head = expr.head.text || "/";
    const partial = head.endsWith("/") ? `${head}<dynamic>` : `${head}<dynamic>`;
    return {
      path: partial,
      dynamic: true,
      note: "Dynamic template route path cannot be fully resolved statically.",
    };
  }
  if (ts.isIdentifier(expr)) {
    return {
      path: `<${expr.text}>`,
      dynamic: true,
      note: `Route path is supplied via variable "${expr.text}" and cannot be resolved statically.`,
    };
  }
  return {
    path: "<dynamic>",
    dynamic: true,
    note: "Dynamic route path expression cannot be resolved statically.",
  };
}

interface ExtractedExpressFile {
  hasExpressEvidence: boolean;
  appVars: Set<string>;
  routerVars: Set<string>;
  exportedRouterNames: Set<string>;
  defaultExportRouterName: string | null;
  importedRouters: Map<string, { specifier: string; importedName: string }>;
  rawRoutes: Array<{
    targetVar: string;
    isRouter: boolean;
    method: string;
    routePath: string;
    dynamic: boolean;
    line: number;
    handlerName?: string;
    handlerType: "inline" | "named";
    middleware: string[];
    note?: string;
  }>;
  mounts: Array<{
    parentVar: string;
    mountPath: string;
    mountDynamic: boolean;
    childVar: string;
    line: number;
    note?: string;
  }>;
}

function analyzeExpressFile(filePath: string, content: string): ExtractedExpressFile {
  const result: ExtractedExpressFile = {
    hasExpressEvidence: false,
    appVars: new Set(),
    routerVars: new Set(),
    exportedRouterNames: new Set(),
    defaultExportRouterName: null,
    importedRouters: new Map(),
    rawRoutes: [],
    mounts: [],
  };

  let sf: ts.SourceFile;
  try {
    sf = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      getScriptKind(filePath)
    );
  } catch {
    return result;
  }

  const expressDefaultIds = new Set<string>();
  const routerFactoryIds = new Set<string>();

  // Pass 1: identify Express imports & local imports (potential mounted routers)
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const mod = stmt.moduleSpecifier.text;
      if (mod === "express") {
        result.hasExpressEvidence = true;
        if (stmt.importClause?.name) {
          expressDefaultIds.add(stmt.importClause.name.text);
        }
        if (stmt.importClause?.namedBindings) {
          if (ts.isNamespaceImport(stmt.importClause.namedBindings)) {
            expressDefaultIds.add(stmt.importClause.namedBindings.name.text);
          } else if (ts.isNamedImports(stmt.importClause.namedBindings)) {
            for (const el of stmt.importClause.namedBindings.elements) {
              const imported = (el.propertyName ?? el.name).text;
              if (imported === "Router") {
                routerFactoryIds.add(el.name.text);
              }
            }
          }
        }
      } else if (mod.startsWith("./") || mod.startsWith("../") || mod.startsWith("@/")) {
        if (stmt.importClause?.name) {
          result.importedRouters.set(stmt.importClause.name.text, {
            specifier: mod,
            importedName: "default",
          });
        }
        if (
          stmt.importClause?.namedBindings &&
          ts.isNamedImports(stmt.importClause.namedBindings)
        ) {
          for (const el of stmt.importClause.namedBindings.elements) {
            result.importedRouters.set(el.name.text, {
              specifier: mod,
              importedName: (el.propertyName ?? el.name).text,
            });
          }
        }
      }
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer || !ts.isCallExpression(decl.initializer)) continue;
        const callee = decl.initializer.expression;
        if (
          ts.isIdentifier(callee) &&
          callee.text === "require" &&
          decl.initializer.arguments.length >= 1 &&
          ts.isStringLiteralLike(decl.initializer.arguments[0])
        ) {
          const mod = decl.initializer.arguments[0].text;
          if (mod === "express") {
            result.hasExpressEvidence = true;
            if (ts.isIdentifier(decl.name)) {
              expressDefaultIds.add(decl.name.text);
            } else if (ts.isObjectBindingPattern(decl.name)) {
              for (const el of decl.name.elements) {
                const prop = el.propertyName
                  ? el.propertyName.getText(sf)
                  : ts.isIdentifier(el.name)
                    ? el.name.text
                    : "";
                if (prop === "Router" && ts.isIdentifier(el.name)) {
                  routerFactoryIds.add(el.name.text);
                }
              }
            }
          } else if (mod.startsWith("./") || mod.startsWith("../") || mod.startsWith("@/")) {
            if (ts.isIdentifier(decl.name)) {
              result.importedRouters.set(decl.name.text, {
                specifier: mod,
                importedName: "default",
              });
            }
          }
        }
      }
    }
  }

  if (!result.hasExpressEvidence) return result;

  // Pass 2: identify app and router variables + exports
  for (const stmt of sf.statements) {
    const isExported =
      ts.canHaveModifiers(stmt) &&
      Boolean(
        ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      );

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const name = decl.name.text;
        const init = decl.initializer;
        if (ts.isCallExpression(init)) {
          if (
            ts.isIdentifier(init.expression) &&
            expressDefaultIds.has(init.expression.text)
          ) {
            result.appVars.add(name);
          } else if (
            (ts.isPropertyAccessExpression(init.expression) &&
              ts.isIdentifier(init.expression.expression) &&
              expressDefaultIds.has(init.expression.expression.text) &&
              init.expression.name.text === "Router") ||
            (ts.isIdentifier(init.expression) &&
              routerFactoryIds.has(init.expression.text))
          ) {
            result.routerVars.add(name);
            if (isExported) result.exportedRouterNames.add(name);
          }
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      if (
        ts.isIdentifier(stmt.expression) &&
        result.routerVars.has(stmt.expression.text)
      ) {
        result.defaultExportRouterName = stmt.expression.text;
      }
    } else if (
      ts.isExportDeclaration(stmt) &&
      stmt.exportClause &&
      ts.isNamedExports(stmt.exportClause)
    ) {
      for (const el of stmt.exportClause.elements) {
        const localName = (el.propertyName ?? el.name).text;
        if (result.routerVars.has(localName)) {
          result.exportedRouterNames.add(el.name.text);
        }
      }
    }
  }

  // Pass 3: walk AST for route registrations & router mounts
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression)
    ) {
      const targetVar = node.expression.expression.text;
      const methodName = node.expression.name.text.toLowerCase();
      const isApp = result.appVars.has(targetVar);
      const isRouter = result.routerVars.has(targetVar);

      if ((isApp || isRouter) && node.arguments.length >= 1) {
        const line =
          sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

        if (EXPRESS_HTTP_METHODS.has(methodName) && node.arguments.length >= 2) {
          const pathArg = extractRoutePathArg(node.arguments[0]);
          const handlerArgs = node.arguments.slice(1);
          const middleware: string[] = [];
          for (let i = 0; i < handlerArgs.length - 1; i++) {
            const mw = handlerArgs[i];
            if (ts.isIdentifier(mw)) {
              middleware.push(mw.text);
            } else if (
              ts.isCallExpression(mw) &&
              ts.isIdentifier(mw.expression)
            ) {
              middleware.push(`${mw.expression.text}()`);
            } else {
              middleware.push("<inline-middleware>");
            }
          }
          const finalHandler = handlerArgs[handlerArgs.length - 1];
          let handlerType: "inline" | "named" = "inline";
          let handlerName: string | undefined;
          if (ts.isIdentifier(finalHandler)) {
            handlerType = "named";
            handlerName = finalHandler.text;
          } else if (ts.isPropertyAccessExpression(finalHandler)) {
            handlerType = "named";
            handlerName = finalHandler.getText(sf);
          }

          result.rawRoutes.push({
            targetVar,
            isRouter,
            method: methodName.toUpperCase(),
            routePath: pathArg.path,
            dynamic: pathArg.dynamic,
            line,
            handlerName,
            handlerType,
            middleware,
            ...(pathArg.note ? { note: pathArg.note } : {}),
          });
        } else if (methodName === "use") {
          const firstArg = node.arguments[0];
          const hasPathPrefix =
            ts.isStringLiteralLike(firstArg) ||
            ts.isNoSubstitutionTemplateLiteral(firstArg) ||
            ts.isTemplateExpression(firstArg);

          const pathInfo = hasPathPrefix
            ? extractRoutePathArg(firstArg)
            : { path: "/", dynamic: false };
          const remainingArgs = hasPathPrefix
            ? node.arguments.slice(1)
            : node.arguments;

          for (const arg of remainingArgs) {
            if (
              ts.isIdentifier(arg) &&
              (result.routerVars.has(arg.text) ||
                result.importedRouters.has(arg.text))
            ) {
              result.mounts.push({
                parentVar: targetVar,
                mountPath: pathInfo.path,
                mountDynamic: pathInfo.dynamic,
                childVar: arg.text,
                line,
                ...(pathInfo.note ? { note: pathInfo.note } : {}),
              });
            }
          }
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return result;
}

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
  contents: Map<string, string>,
  relationships: FileRelationship[] = []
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
    entryPoints.push({
      ...entry,
      classification: entry.classification ?? getEntryPointClassification(entry.kind),
    });
  };

  // Index resolved local imports per source file for mounted Express router resolution
  const resolvedImports = new Map<string, Map<string, string>>();
  for (const rel of relationships) {
    if (rel.status === "resolved-local" && rel.resolvedTarget) {
      let map = resolvedImports.get(rel.sourceFile);
      if (!map) {
        map = new Map();
        resolvedImports.set(rel.sourceFile, map);
      }
      map.set(rel.importedModule, rel.resolvedTarget);
    }
  }

  const expressByFile = new Map<string, ExtractedExpressFile>();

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

    // Key build, test, and config entry points (distinguished from application entry points)
    if (
      !p.includes("/") &&
      /^(vitest\.config\.|jest\.config\.|playwright\.config\.|cypress\.config\.|pytest\.ini|conftest\.py)/i.test(
        file.name
      )
    ) {
      addEntry({
        path: p,
        kind: "test-entry",
        classification: "test",
        framework: null,
        description: "Test runner configuration entry point",
      });
    } else if (file.isTest) {
      addEntry({
        path: p,
        kind: "test-entry",
        classification: "test",
        framework: null,
        description: "Test suite entry file",
      });
    } else if (
      !p.includes("/") &&
      /^(next\.config\.|vite\.config\.|webpack\.config\.|astro\.config\.|nuxt\.config\.|svelte\.config\.|turbo\.json|Dockerfile|Makefile)/i.test(
        file.name
      )
    ) {
      addEntry({
        path: p,
        kind: "build-entry",
        classification: "build",
        framework: null,
        description: "Build or deployment configuration entry point",
      });
    } else if (
      !p.includes("/") &&
      /^(tsconfig(\..+)?\.json|jsconfig\.json|package\.json|pyproject\.toml|Cargo\.toml|go\.mod|prisma\.config\.|eslint\.config\.|postcss\.config\.|tailwind\.config\.)/i.test(
        file.name
      )
    ) {
      addEntry({
        path: p,
        kind: "config-entry",
        classification: "configuration",
        framework: null,
        description: "Project configuration entry point",
      });
    }

    // Collect Express AST info for JS/TS files
    if (
      content &&
      !file.isTest &&
      /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(p)
    ) {
      const expr = analyzeExpressFile(p, content);
      if (expr.hasExpressEvidence) {
        expressByFile.set(p, expr);
      }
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

  // Second pass: resolve Express routes and statically mounted routers
  const mountedRouterPrefixes = new Map<
    string,
    Array<{ prefix: string; dynamic: boolean; note?: string; parentFile: string }>
  >();

  for (const [filePath, expr] of expressByFile.entries()) {
    const fileImports = resolvedImports.get(filePath);
    for (const mount of expr.mounts) {
      if (expr.routerVars.has(mount.childVar)) {
        const key = `${filePath}::${mount.childVar}`;
        const list = mountedRouterPrefixes.get(key) ?? [];
        list.push({
          prefix: mount.mountPath,
          dynamic: mount.mountDynamic,
          note: mount.note,
          parentFile: filePath,
        });
        mountedRouterPrefixes.set(key, list);
      } else {
        const imp = expr.importedRouters.get(mount.childVar);
        const targetFile = imp ? fileImports?.get(imp.specifier) : undefined;
        if (imp && targetFile) {
          const targetExpr = expressByFile.get(targetFile);
          const resolvedVarName =
            imp.importedName === "default"
              ? targetExpr?.defaultExportRouterName
              : targetExpr?.exportedRouterNames.has(imp.importedName)
                ? imp.importedName
                : null;
          if (resolvedVarName) {
            const key = `${targetFile}::${resolvedVarName}`;
            const list = mountedRouterPrefixes.get(key) ?? [];
            list.push({
              prefix: mount.mountPath,
              dynamic: mount.mountDynamic,
              note: mount.note,
              parentFile: filePath,
            });
            mountedRouterPrefixes.set(key, list);
          }
        }
      }
    }
  }

  for (const [filePath, expr] of expressByFile.entries()) {
    for (const route of expr.rawRoutes) {
      const mountKey = `${filePath}::${route.targetVar}`;
      const mounts = route.isRouter ? mountedRouterPrefixes.get(mountKey) : undefined;

      if (mounts && mounts.length > 0) {
        for (const m of mounts) {
          const combinedPath = m.dynamic
            ? route.routePath
            : joinRoutePaths(m.prefix, route.routePath);
          const note = m.dynamic
            ? m.note ?? "Router mount path is dynamic; showing relative route path."
            : route.note;
          apiRoutes.push({
            path: filePath,
            routePath: combinedPath,
            framework: "Express",
            methods: [route.method],
            line: route.line,
            handlerType: route.handlerType,
            ...(route.handlerName ? { handlerName: route.handlerName } : {}),
            ...(route.middleware.length > 0 ? { middleware: route.middleware } : {}),
            confidence: route.dynamic || m.dynamic ? "heuristic" : "ast",
            mountPath: m.prefix,
            ...(note ? { note } : {}),
          });
        }
      } else {
        apiRoutes.push({
          path: filePath,
          routePath: route.routePath,
          framework: "Express",
          methods: [route.method],
          line: route.line,
          handlerType: route.handlerType,
          ...(route.handlerName ? { handlerName: route.handlerName } : {}),
          ...(route.middleware.length > 0 ? { middleware: route.middleware } : {}),
          confidence: route.dynamic ? "heuristic" : "ast",
          ...(route.note ? { note: route.note } : {}),
        });
      }
    }
  }

  return {
    entryPoints,
    apiRoutes,
    databaseSchemas,
    componentsAndHooks: componentsAndHooks.slice(0, 300),
  };
}
