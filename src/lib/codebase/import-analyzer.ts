import ts from "typescript";
import type {
  FileInventoryEntry,
  FileRelationship,
  ImportGraphSummary,
  ImportResolutionStatus,
  ImportType,
} from "@/lib/codebase/types";

interface TsPathAliases {
  baseUrl: string;
  paths: { pattern: string; targets: string[] }[];
}

const JS_TS_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
]);

const RESOLVE_EXTENSIONS = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  "/index.ts",
  "/index.tsx",
  "/index.mts",
  "/index.cts",
  "/index.js",
  "/index.jsx",
  "/index.mjs",
  "/index.cjs",
  ".py",
  "/__init__.py",
];

function normalizeVirtualPath(rawPath: string): string {
  return rawPath.replace(/\\/g, "/").replace(/^\.\//, "");
}

export function loadTsPathAliases(
  contents: Map<string, string>
): TsPathAliases | null {
  const candidates = ["tsconfig.json", "jsconfig.json", "tsconfig.app.json"];
  for (const configPath of candidates) {
    const raw = contents.get(configPath);
    if (!raw) continue;
    const parsedResult = ts.parseConfigFileTextToJson(configPath, raw);
    if (parsedResult.error || !parsedResult.config) continue;

    const opts = (
      parsedResult.config as {
        compilerOptions?: {
          baseUrl?: string;
          paths?: Record<string, string[]>;
        };
      }
    ).compilerOptions;
    if (!opts?.paths) continue;
    const baseUrl = (opts.baseUrl ?? ".")
      .replace(/\\/g, "/")
      .replace(/^\.\/+/, "")
      .replace(/\/+$/, "");
    const paths = Object.entries(opts.paths)
      .filter(([, targets]) => Array.isArray(targets) && targets.length > 0)
      .map(([pattern, targets]) => ({ pattern, targets }));

    if (paths.length > 0) return { baseUrl, paths };
  }
  return null;
}

function joinPosix(base: string, rel: string): string {
  const raw = base ? `${base}/${rel}` : rel;
  const parts = raw.replace(/\\/g, "/").split("/");
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (stack.length === 0) return "";
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join("/");
}

function resolveWithExtensions(
  candidateBase: string,
  fileSet: Set<string>
): string | null {
  if (!candidateBase) return null;
  const normalizedBase = normalizeVirtualPath(candidateBase);
  for (const ext of RESOLVE_EXTENSIONS) {
    const candidate = `${normalizedBase}${ext}`;
    if (fileSet.has(candidate)) return candidate;
  }

  // ESM-style extension remapping: "./foo.js" -> "./foo.ts" / "./foo.tsx"
  const jsExtRemap: Array<[string, string[]]> = [
    [".js", [".ts", ".tsx", ".mts", ".cts"]],
    [".jsx", [".tsx", ".ts"]],
    [".mjs", [".mts", ".ts"]],
    [".cjs", [".cts", ".ts"]],
  ];
  for (const [fromExt, toExts] of jsExtRemap) {
    if (normalizedBase.endsWith(fromExt)) {
      const stem = normalizedBase.slice(0, -fromExt.length);
      for (const toExt of toExts) {
        const remapped = `${stem}${toExt}`;
        if (fileSet.has(remapped)) return remapped;
      }
    }
  }

  return null;
}

function matchAlias(
  specifier: string,
  aliases: TsPathAliases | null
): { matched: boolean; candidates: string[] } {
  if (!aliases) return { matched: false, candidates: [] };

  for (const entry of aliases.paths) {
    const starIdx = entry.pattern.indexOf("*");
    if (starIdx === -1) {
      if (specifier === entry.pattern) {
        return {
          matched: true,
          candidates: entry.targets.map((t) =>
            joinPosix(aliases.baseUrl, t.replace(/^\.\/+/, ""))
          ),
        };
      }
      continue;
    }

    const prefix = entry.pattern.slice(0, starIdx);
    const suffix = entry.pattern.slice(starIdx + 1);
    if (specifier.startsWith(prefix) && specifier.endsWith(suffix)) {
      const wildcard = specifier.slice(
        prefix.length,
        suffix.length ? specifier.length - suffix.length : undefined
      );
      return {
        matched: true,
        candidates: entry.targets.map((t) => {
          const replaced = t.replace("*", wildcard).replace(/^\.\/+/, "");
          return joinPosix(aliases.baseUrl, replaced);
        }),
      };
    }
  }

  return { matched: false, candidates: [] };
}

function resolveImportTarget(
  sourceFile: string,
  moduleSpecifier: string,
  fileSet: Set<string>,
  aliases: TsPathAliases | null
): { resolvedTarget: string | null; status: ImportResolutionStatus } {
  const sourceDir = sourceFile.includes("/")
    ? sourceFile.slice(0, sourceFile.lastIndexOf("/"))
    : "";

  // Relative import
  if (moduleSpecifier.startsWith("./") || moduleSpecifier.startsWith("../")) {
    const base = joinPosix(sourceDir, moduleSpecifier);
    const resolved = resolveWithExtensions(base, fileSet);
    return {
      resolvedTarget: resolved,
      status: resolved ? "resolved-local" : "unresolved-local",
    };
  }

  // TypeScript/JS path alias (e.g. @/lib/foo)
  const aliasMatch = matchAlias(moduleSpecifier, aliases);
  if (aliasMatch.matched) {
    for (const candidate of aliasMatch.candidates) {
      const resolved = resolveWithExtensions(candidate, fileSet);
      if (resolved) {
        return { resolvedTarget: resolved, status: "resolved-local" };
      }
    }
    return { resolvedTarget: null, status: "alias-unresolved" };
  }

  return { resolvedTarget: null, status: "external-package" };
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

/**
 * Uses the real TypeScript compiler AST to extract imports, re-exports,
 * dynamic imports, and CommonJS require() calls accurately.
 */
function parseJsTsImports(
  sourceFilePath: string,
  content: string,
  fileSet: Set<string>,
  aliases: TsPathAliases | null
): FileRelationship[] {
  const relationships: FileRelationship[] = [];
  const sourceFile = ts.createSourceFile(
    sourceFilePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(sourceFilePath)
  );

  const pushRel = (
    importedModule: string,
    importType: ImportType,
    specifiers?: string[],
    isTypeOnly?: boolean
  ) => {
    const trimmed = importedModule.trim();
    if (!trimmed) return;
    const { resolvedTarget, status } = resolveImportTarget(
      sourceFilePath,
      trimmed,
      fileSet,
      aliases
    );
    relationships.push({
      sourceFile: sourceFilePath,
      importedModule: trimmed,
      resolvedTarget,
      importType,
      status,
      ...(specifiers && specifiers.length > 0 ? { specifiers } : {}),
      ...(isTypeOnly ? { isTypeOnly: true } : {}),
    });
  };

  const visit = (node: ts.Node) => {
    // ES import declarations
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const moduleName = node.moduleSpecifier.text;
      const clause = node.importClause;
      const isTypeOnly = Boolean(clause?.isTypeOnly);

      if (!clause) {
        pushRel(moduleName, "es-side-effect", undefined, isTypeOnly);
      } else {
        const specifiers: string[] = [];
        let importType: ImportType = "es-default";

        if (clause.name) {
          specifiers.push(clause.name.text);
          importType = "es-default";
        }
        if (clause.namedBindings) {
          if (ts.isNamespaceImport(clause.namedBindings)) {
            specifiers.push(`* as ${clause.namedBindings.name.text}`);
            importType = "es-namespace";
          } else if (ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) {
              specifiers.push(el.name.text);
            }
            importType = "es-named";
          }
        }
        pushRel(moduleName, importType, specifiers, isTypeOnly);
      }
      return;
    }

    // Re-exports: export ... from "..."
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const specifiers: string[] = [];
      if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        for (const el of node.exportClause.elements) {
          specifiers.push(el.name.text);
        }
      }
      pushRel(
        node.moduleSpecifier.text,
        "re-export",
        specifiers,
        node.isTypeOnly
      );
      return;
    }

    // Dynamic import("...") and CommonJS require("...")
    if (ts.isCallExpression(node) && node.arguments.length >= 1) {
      const firstArg = node.arguments[0];
      if (ts.isStringLiteralLike(firstArg)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          pushRel(firstArg.text, "es-dynamic");
        } else if (
          ts.isIdentifier(node.expression) &&
          node.expression.text === "require"
        ) {
          pushRel(firstArg.text, "commonjs-require");
        }
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return relationships;
}

function parsePythonImports(
  sourceFilePath: string,
  content: string,
  fileSet: Set<string>
): FileRelationship[] {
  const relationships: FileRelationship[] = [];
  const sourceDir = sourceFilePath.includes("/")
    ? sourceFilePath.slice(0, sourceFilePath.lastIndexOf("/"))
    : "";

  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    // from .foo import bar  /  from pkg.mod import baz
    const fromMatch = line.match(
      /^from\s+(\.{1,}[A-Za-z0-9_.]*|[A-Za-z0-9_.]+)\s+import\s+(.+)$/
    );
    if (fromMatch) {
      const mod = fromMatch[1];
      const specifiers = fromMatch[2]
        .split(",")
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);

      if (mod.startsWith(".")) {
        const dotCount = mod.match(/^\.+/)?.[0].length ?? 1;
        const rest = mod.slice(dotCount).replace(/\./g, "/");
        let baseDir = sourceDir;
        for (let i = 1; i < dotCount; i++) {
          baseDir = baseDir.includes("/")
            ? baseDir.slice(0, baseDir.lastIndexOf("/"))
            : "";
        }
        const candidate = joinPosix(baseDir, rest || "__init__");
        const resolved = resolveWithExtensions(candidate, fileSet);
        relationships.push({
          sourceFile: sourceFilePath,
          importedModule: mod,
          resolvedTarget: resolved,
          importType: "python-relative",
          status: resolved ? "resolved-local" : "unresolved-local",
          specifiers,
        });
      } else {
        const modPath = mod.replace(/\./g, "/");
        const resolved = resolveWithExtensions(modPath, fileSet);
        relationships.push({
          sourceFile: sourceFilePath,
          importedModule: mod,
          resolvedTarget: resolved,
          importType: "python-from",
          status: resolved ? "resolved-local" : "external-package",
          specifiers,
        });
      }
      continue;
    }

    // import os, sys
    const importMatch = line.match(/^import\s+([A-Za-z0-9_.,\s]+)$/);
    if (importMatch) {
      const mods = importMatch[1]
        .split(",")
        .map((s) => s.trim().split(/\s+as\s+/)[0].trim())
        .filter(Boolean);
      for (const mod of mods) {
        const modPath = mod.replace(/\./g, "/");
        const resolved = resolveWithExtensions(modPath, fileSet);
        relationships.push({
          sourceFile: sourceFilePath,
          importedModule: mod,
          resolvedTarget: resolved,
          importType: "python-import",
          status: resolved ? "resolved-local" : "external-package",
        });
      }
    }
  }

  return relationships;
}

function parseGenericImports(
  sourceFilePath: string,
  ext: string,
  content: string
): FileRelationship[] {
  const rels: FileRelationship[] = [];

  if (ext === "go") {
    const singleMatches = content.matchAll(/^\s*import\s+"([^"]+)"/gm);
    for (const m of singleMatches) {
      rels.push({
        sourceFile: sourceFilePath,
        importedModule: m[1],
        resolvedTarget: null,
        importType: "go-import",
        status: "unsupported",
      });
    }
    const blockMatches = content.matchAll(/import\s*\(([\s\S]*?)\)/g);
    for (const block of blockMatches) {
      const quoted = block[1].matchAll(/"([^"]+)"/g);
      for (const q of quoted) {
        rels.push({
          sourceFile: sourceFilePath,
          importedModule: q[1],
          resolvedTarget: null,
          importType: "go-import",
          status: "unsupported",
        });
      }
    }
  } else if (ext === "rs") {
    const matches = content.matchAll(/^\s*use\s+([^;]+);/gm);
    for (const m of matches) {
      rels.push({
        sourceFile: sourceFilePath,
        importedModule: m[1].trim(),
        resolvedTarget: null,
        importType: "rust-use",
        status: "unsupported",
      });
    }
  } else if (ext === "java" || ext === "kt" || ext === "kts") {
    const matches = content.matchAll(/^\s*import\s+([A-Za-z0-9_.*]+)\s*;?/gm);
    for (const m of matches) {
      rels.push({
        sourceFile: sourceFilePath,
        importedModule: m[1].trim(),
        resolvedTarget: null,
        importType: "java-import",
        status: "unsupported",
      });
    }
  }

  return rels;
}

function detectCircularDependencies(
  adjacency: Map<string, string[]>
): string[][] {
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  const cycleKeys = new Set<string>();

  const dfs = (node: string) => {
    if (cycles.length >= 25) return;
    visited.add(node);
    inStack.add(node);
    stack.push(node);

    const neighbors = adjacency.get(node) ?? [];
    for (const next of neighbors) {
      if (cycles.length >= 25) return;
      if (!visited.has(next)) {
        dfs(next);
      } else if (inStack.has(next)) {
        const startIdx = stack.indexOf(next);
        if (startIdx !== -1) {
          const cycle = [...stack.slice(startIdx), next];
          const normalizedKey = [...cycle.slice(0, -1)].sort().join("->");
          if (!cycleKeys.has(normalizedKey)) {
            cycleKeys.add(normalizedKey);
            cycles.push(cycle);
          }
        }
      }
    }

    stack.pop();
    inStack.delete(node);
  };

  for (const node of adjacency.keys()) {
    if (!visited.has(node)) dfs(node);
  }

  return cycles;
}

export interface ImportAnalysisResult {
  relationships: FileRelationship[];
  importGraph: ImportGraphSummary;
}

export function analyzeImports(
  files: FileInventoryEntry[],
  contents: Map<string, string>
): ImportAnalysisResult {
  const fileSet = new Set(files.map((f) => normalizeVirtualPath(f.path)));
  const aliases = loadTsPathAliases(contents);
  const relationships: FileRelationship[] = [];

  for (const file of files) {
    const content = contents.get(file.path);
    if (content === undefined || !file.extension) continue;

    if (JS_TS_EXTENSIONS.has(file.extension)) {
      relationships.push(
        ...parseJsTsImports(file.path, content, fileSet, aliases)
      );
    } else if (file.extension === "py") {
      relationships.push(...parsePythonImports(file.path, content, fileSet));
    } else if (
      file.extension === "go" ||
      file.extension === "rs" ||
      file.extension === "java" ||
      file.extension === "kt" ||
      file.extension === "kts"
    ) {
      relationships.push(
        ...parseGenericImports(file.path, file.extension, content)
      );
    }
  }

  const incomingCounts = new Map<string, number>();
  const outgoingCounts = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  const unresolvedLocalImports: ImportGraphSummary["unresolvedLocalImports"] = [];

  let resolvedLocalCount = 0;
  let externalPackageCount = 0;
  let unresolvedLocalCount = 0;
  let aliasUnresolvedCount = 0;

  for (const rel of relationships) {
    if (rel.status === "resolved-local" && rel.resolvedTarget) {
      resolvedLocalCount += 1;
      incomingCounts.set(
        rel.resolvedTarget,
        (incomingCounts.get(rel.resolvedTarget) ?? 0) + 1
      );
      outgoingCounts.set(
        rel.sourceFile,
        (outgoingCounts.get(rel.sourceFile) ?? 0) + 1
      );
      let list = adjacency.get(rel.sourceFile);
      if (!list) {
        list = [];
        adjacency.set(rel.sourceFile, list);
      }
      if (!list.includes(rel.resolvedTarget)) {
        list.push(rel.resolvedTarget);
      }
    } else if (rel.status === "external-package") {
      externalPackageCount += 1;
    } else if (rel.status === "unresolved-local") {
      unresolvedLocalCount += 1;
      unresolvedLocalImports.push({
        sourceFile: rel.sourceFile,
        importedModule: rel.importedModule,
        status: rel.status,
      });
    } else if (rel.status === "alias-unresolved") {
      aliasUnresolvedCount += 1;
      unresolvedLocalImports.push({
        sourceFile: rel.sourceFile,
        importedModule: rel.importedModule,
        status: rel.status,
      });
    }
  }

  const highlyImportedFiles = Array.from(incomingCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path, importedByCount]) => ({ path, importedByCount }));

  const highDependencyFiles = Array.from(outgoingCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([path, dependencyCount]) => ({ path, dependencyCount }));

  const circularDependencies = detectCircularDependencies(adjacency);

  const hasUnanalyzedSourceFiles = files.some(
    (f) => f.isSource && !contents.has(f.path)
  );

  return {
    relationships,
    importGraph: {
      totalRelationships: relationships.length,
      resolvedLocalCount,
      externalPackageCount,
      unresolvedLocalCount,
      aliasUnresolvedCount,
      resolutionComplete:
        !hasUnanalyzedSourceFiles &&
        unresolvedLocalCount === 0 &&
        aliasUnresolvedCount === 0,
      highlyImportedFiles,
      highDependencyFiles,
      unresolvedLocalImports: unresolvedLocalImports.slice(0, 50),
      circularDependencies,
    },
  };
}
