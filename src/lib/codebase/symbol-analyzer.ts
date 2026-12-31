import ts from "typescript";
import type {
  CodeSymbolInfo,
  CodeSymbolKind,
  DependencyInfo,
  EnvVariableReference,
  FileInventoryEntry,
  SymbolIndexSummary,
  TestingInfrastructureInfo,
} from "@/lib/codebase/types";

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

const HTTP_HANDLER_NAMES = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const ENV_NAME_PATTERN = /^[A-Z][A-Z0-9_]{1,80}$/;

function getScriptKind(filePath: string): ts.ScriptKind {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

function getLineNumber(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function hasExportModifier(node: ts.Node): boolean {
  return (
    ts.canHaveModifiers(node) &&
    Boolean(
      ts
        .getModifiers(node)
        ?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    )
  );
}

function isRouteFile(filePath: string): boolean {
  return /(^|\/)(api\/.+\/route|pages\/api\/.+)\.[tj]sx?$/i.test(filePath);
}

function isMiddlewareFile(filePath: string): boolean {
  return /(^|\/)(middleware|proxy)\.[tj]sx?$/i.test(filePath);
}

function isJsxFile(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith(".tsx") || lower.endsWith(".jsx");
}

function extractTsSymbols(filePath: string, content: string): {
  symbols: CodeSymbolInfo[];
  envNames: string[];
} {
  const symbols: CodeSymbolInfo[] = [];
  const envNames = new Set<string>();
  const routeFile = isRouteFile(filePath);
  const middlewareFile = isMiddlewareFile(filePath);
  const jsxFile = isJsxFile(filePath);

  const sf = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filePath)
  );

  const pushSymbol = (
    name: string,
    node: ts.Node,
    kind: CodeSymbolKind,
    exported: boolean,
    signature?: string
  ) => {
    if (!name || symbols.length >= 120) return;
    symbols.push({
      name,
      path: filePath,
      line: getLineNumber(sf, node.getStart(sf)),
      kind,
      exported,
      confidence: "ast",
      ...(signature ? { signature: signature.slice(0, 120) } : {}),
    });
  };

  for (const stmt of sf.statements) {
    const exported = hasExportModifier(stmt);

    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      const name = stmt.name.text;
      let kind: CodeSymbolKind = "function";
      if (routeFile && exported && HTTP_HANDLER_NAMES.has(name)) {
        kind = "api-handler";
      } else if (
        middlewareFile &&
        exported &&
        (name === "middleware" || name === "proxy")
      ) {
        kind = "middleware";
      } else if (/^use[A-Z][A-Za-z0-9]*$/.test(name)) {
        kind = "hook";
      } else if (jsxFile && /^[A-Z][A-Za-z0-9]*$/.test(name)) {
        kind = "component";
      }
      const paramCount = stmt.parameters.length;
      pushSymbol(name, stmt, kind, exported, `${name}(${paramCount} param${paramCount === 1 ? "" : "s"})`);
    } else if (ts.isClassDeclaration(stmt) && stmt.name) {
      pushSymbol(stmt.name.text, stmt, "class", exported);
    } else if (ts.isInterfaceDeclaration(stmt)) {
      pushSymbol(stmt.name.text, stmt, "interface", exported);
    } else if (ts.isTypeAliasDeclaration(stmt)) {
      pushSymbol(stmt.name.text, stmt, "type", exported);
    } else if (ts.isEnumDeclaration(stmt)) {
      pushSymbol(stmt.name.text, stmt, "enum", exported);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const name = decl.name.text;
        const init = decl.initializer;

        if (
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          let kind: CodeSymbolKind = "function";
          if (routeFile && exported && HTTP_HANDLER_NAMES.has(name)) {
            kind = "api-handler";
          } else if (
            middlewareFile &&
            exported &&
            (name === "middleware" || name === "proxy")
          ) {
            kind = "middleware";
          } else if (/^use[A-Z][A-Za-z0-9]*$/.test(name)) {
            kind = "hook";
          } else if (jsxFile && /^[A-Z][A-Za-z0-9]*$/.test(name)) {
            kind = "component";
          }
          pushSymbol(name, decl, kind, exported);
        } else if (exported && /^[A-Z][A-Z0-9_]{2,}$/.test(name)) {
          pushSymbol(name, decl, "constant", true);
        }
      }
    }
  }

  // Detect env variable NAMES only (never values) and database operation patterns
  const dbOpsSeen = new Set<string>();
  const visit = (node: ts.Node) => {
    // process.env.FOO_BAR or process.env["FOO_BAR"]
    if (ts.isPropertyAccessExpression(node)) {
      const exprText = node.expression.getText(sf);
      if (exprText === "process.env" || exprText === "import.meta.env") {
        const varName = node.name.text;
        if (ENV_NAME_PATTERN.test(varName)) envNames.add(varName);
      } else if (
        /^(prisma|db|tx)\.[a-z][A-Za-z0-9]*$/.test(exprText) &&
        /^(findMany|findFirst|findUnique|create|createMany|update|updateMany|upsert|delete|deleteMany|count|aggregate|groupBy|\$transaction|\$queryRaw|\$executeRaw)$/.test(
          node.name.text
        )
      ) {
        const opLabel = `${exprText}.${node.name.text}`;
        if (!dbOpsSeen.has(opLabel) && dbOpsSeen.size < 25) {
          dbOpsSeen.add(opLabel);
          pushSymbol(opLabel, node, "db-operation", false);
        }
      }
    } else if (ts.isElementAccessExpression(node)) {
      const exprText = node.expression.getText(sf);
      if (
        (exprText === "process.env" || exprText === "import.meta.env") &&
        ts.isStringLiteralLike(node.argumentExpression)
      ) {
        const varName = node.argumentExpression.text;
        if (ENV_NAME_PATTERN.test(varName)) envNames.add(varName);
      }
    }

    ts.forEachChild(node, visit);
  };
  visit(sf);

  return { symbols, envNames: Array.from(envNames) };
}

function extractPythonSymbols(filePath: string, content: string): {
  symbols: CodeSymbolInfo[];
  envNames: string[];
} {
  const symbols: CodeSymbolInfo[] = [];
  const envNames = new Set<string>();
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const fnMatch = trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (fnMatch && symbols.length < 100) {
      symbols.push({
        name: fnMatch[1],
        path: filePath,
        line: i + 1,
        kind: "function",
        exported: !fnMatch[1].startsWith("_"),
        confidence: "heuristic",
      });
    }

    const classMatch = trimmed.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/);
    if (classMatch && symbols.length < 100) {
      symbols.push({
        name: classMatch[1],
        path: filePath,
        line: i + 1,
        kind: "class",
        exported: !classMatch[1].startsWith("_"),
        confidence: "heuristic",
      });
    }

    // os.environ.get("FOO") / os.getenv("FOO") / os.environ["FOO"]
    for (const m of trimmed.matchAll(
      /os\.(?:getenv|environ\.get)\(\s*["']([A-Z][A-Z0-9_]{1,80})["']/g
    )) {
      envNames.add(m[1]);
    }
    for (const m of trimmed.matchAll(
      /os\.environ\[\s*["']([A-Z][A-Z0-9_]{1,80})["']\s*\]/g
    )) {
      envNames.add(m[1]);
    }
  }

  return { symbols, envNames: Array.from(envNames) };
}

/**
 * Extracts code symbols (AST for TS/JS, heuristic for Python) and environment
 * variable NAMES (never values) from analyzed source files.
 */
export function analyzeSymbolsAndEnv(
  files: FileInventoryEntry[],
  contents: Map<string, string>,
  options?: { maxSymbols?: number }
): {
  symbolIndex: SymbolIndexSummary;
  envVariableNames: EnvVariableReference[];
} {
  const maxSymbols = options?.maxSymbols ?? 1200;
  const allSymbols: CodeSymbolInfo[] = [];
  const envMap = new Map<string, { files: Set<string>; count: number }>();
  const byKind: Partial<Record<CodeSymbolKind, number>> = {};
  let astParsedFiles = 0;
  let heuristicParsedFiles = 0;

  for (const file of files) {
    if (file.excluded) continue;
    const content = contents.get(file.path);
    if (content === undefined || !file.extension) continue;

    let result: { symbols: CodeSymbolInfo[]; envNames: string[] } | null = null;
    if (JS_TS_EXTENSIONS.has(file.extension)) {
      result = extractTsSymbols(file.path, content);
      astParsedFiles += 1;
    } else if (file.extension === "py") {
      result = extractPythonSymbols(file.path, content);
      heuristicParsedFiles += 1;
    }

    if (!result) continue;

    for (const sym of result.symbols) {
      byKind[sym.kind] = (byKind[sym.kind] ?? 0) + 1;
      if (allSymbols.length < maxSymbols) {
        allSymbols.push(sym);
      }
    }

    for (const envName of result.envNames) {
      let entry = envMap.get(envName);
      if (!entry) {
        entry = { files: new Set<string>(), count: 0 };
        envMap.set(envName, entry);
      }
      entry.files.add(file.path);
      entry.count += 1;
    }
  }

  const totalSymbols = Object.values(byKind).reduce((sum, n) => sum + (n ?? 0), 0);

  const envVariableNames: EnvVariableReference[] = Array.from(envMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(0, 120)
    .map(([name, entry]) => ({
      name,
      files: Array.from(entry.files).sort().slice(0, 20),
      count: entry.count,
    }));

  return {
    symbolIndex: {
      totalSymbols,
      astParsedFiles,
      heuristicParsedFiles,
      byKind,
      symbols: allSymbols,
    },
    envVariableNames,
  };
}

/**
 * Discovers real testing infrastructure from dependencies, scripts, config files,
 * and indexed test files. Never invents test commands that do not exist.
 */
export function analyzeTestingInfrastructure(
  files: FileInventoryEntry[],
  dependencies: DependencyInfo
): TestingInfrastructureInfo {
  const allDepNames = new Set(
    dependencies.manifests.flatMap((m) =>
      m.dependencies.map((d) => d.name.toLowerCase())
    )
  );

  const frameworks = new Set<string>();
  const frameworkChecks: Array<[string, string[]]> = [
    ["Vitest", ["vitest"]],
    ["Jest", ["jest", "@jest/core"]],
    ["Playwright", ["@playwright/test", "playwright"]],
    ["Cypress", ["cypress"]],
    ["Testing Library", ["@testing-library/react", "@testing-library/jest-dom"]],
    ["Mocha", ["mocha"]],
    ["pytest", ["pytest"]],
    ["unittest", ["unittest"]],
  ];

  for (const [label, candidates] of frameworkChecks) {
    if (candidates.some((c) => allDepNames.has(c))) {
      frameworks.add(label);
    }
  }

  const testFiles = files
    .filter((f) => !f.excluded && f.isTest)
    .map((f) => f.path)
    .sort();

  // Detect Node built-in test runner from scripts or test files
  const testScripts: Record<string, string> = {};
  for (const [name, meta] of Object.entries(dependencies.availableScripts)) {
    if (
      /^(test|e2e|check|verify|typecheck|lint)/i.test(name) ||
      /vitest|jest|playwright|cypress|mocha|pytest|node\s+--test/i.test(meta.command)
    ) {
      testScripts[name] = meta.command;
      if (/node\s+--test/i.test(meta.command)) {
        frameworks.add("Node.js test runner");
      }
      if (/vitest/i.test(meta.command)) frameworks.add("Vitest");
      if (/jest/i.test(meta.command)) frameworks.add("Jest");
      if (/pytest/i.test(meta.command)) frameworks.add("pytest");
    }
  }

  const configFiles = files
    .filter(
      (f) =>
        !f.excluded &&
        /^(vitest|jest|playwright|cypress)\.config\.[a-z]+$|^pytest\.ini$|^conftest\.py$/i.test(
          f.name
        )
    )
    .map((f) => f.path)
    .sort();

  const hasE2ETests =
    testFiles.some((p) => /(^|\/)(e2e|cypress|playwright)(\/|$|\.spec)/i.test(p)) ||
    frameworks.has("Playwright") ||
    frameworks.has("Cypress");
  const hasIntegrationTests = testFiles.some((p) =>
    /integration|api.*\.test|route.*\.test/i.test(p)
  );
  const hasUnitTests =
    testFiles.length > 0 &&
    testFiles.some(
      (p) => !/(^|\/)(e2e|cypress|playwright)(\/|$)/i.test(p)
    );

  return {
    frameworks: Array.from(frameworks).sort(),
    testFiles: testFiles.slice(0, 200),
    testScripts,
    configFiles,
    hasUnitTests,
    hasIntegrationTests,
    hasE2ETests,
  };
}
