/**
 * Pure, deterministic, XSS-safe syntax highlighter for the diff viewer.
 * Produces typed token spans that React renders as plain text nodes — never
 * emits raw HTML strings or uses dangerouslySetInnerHTML.
 */

export type SyntaxTokenKind =
  | "plain"
  | "keyword"
  | "string"
  | "comment"
  | "number"
  | "type"
  | "punctuation";

export interface SyntaxToken {
  kind: SyntaxTokenKind;
  value: string;
}

export type SupportedLanguage =
  | "typescript"
  | "javascript"
  | "json"
  | "python"
  | "css"
  | "html"
  | "markdown"
  | "sql"
  | "shell"
  | "yaml"
  | "prisma"
  | "go"
  | "rust"
  | "text";

const EXT_TO_LANG: Record<string, SupportedLanguage> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  py: "python",
  css: "css",
  scss: "css",
  sass: "css",
  html: "html",
  htm: "html",
  xml: "html",
  svg: "html",
  md: "markdown",
  mdx: "markdown",
  sql: "sql",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  ps1: "shell",
  yml: "yaml",
  yaml: "yaml",
  prisma: "prisma",
  go: "go",
  rs: "rust",
};

const KEYWORDS_BY_LANG: Record<SupportedLanguage, ReadonlySet<string>> = {
  typescript: new Set([
    "import", "export", "from", "default", "const", "let", "var", "function",
    "return", "async", "await", "if", "else", "for", "while", "do", "switch",
    "case", "break", "continue", "try", "catch", "finally", "throw", "new",
    "class", "extends", "implements", "interface", "type", "enum", "readonly",
    "public", "private", "protected", "static", "abstract", "as", "is", "in",
    "of", "typeof", "keyof", "void", "null", "undefined", "true", "false",
  ]),
  javascript: new Set([
    "import", "export", "from", "default", "const", "let", "var", "function",
    "return", "async", "await", "if", "else", "for", "while", "do", "switch",
    "case", "break", "continue", "try", "catch", "finally", "throw", "new",
    "class", "extends", "static", "in", "of", "typeof", "void", "null",
    "undefined", "true", "false",
  ]),
  json: new Set(["true", "false", "null"]),
  python: new Set([
    "def", "class", "import", "from", "as", "return", "async", "await", "if",
    "elif", "else", "for", "while", "break", "continue", "pass", "try",
    "except", "finally", "raise", "with", "yield", "lambda", "and", "or",
    "not", "in", "is", "None", "True", "False",
  ]),
  css: new Set([
    "important", "from", "to", "and", "not", "only", "screen", "print",
  ]),
  html: new Set(["DOCTYPE", "html", "head", "body", "script", "style"]),
  markdown: new Set(),
  sql: new Set([
    "SELECT", "FROM", "WHERE", "INSERT", "INTO", "VALUES", "UPDATE", "SET",
    "DELETE", "CREATE", "TABLE", "ALTER", "DROP", "INDEX", "PRIMARY", "KEY",
    "FOREIGN", "REFERENCES", "JOIN", "LEFT", "RIGHT", "INNER", "ON", "AND",
    "OR", "NOT", "NULL", "DEFAULT", "UNIQUE", "AS", "ORDER", "BY", "GROUP",
    "LIMIT", "CASCADE", "IF", "EXISTS", "ENUM", "TYPE", "BEGIN", "END",
  ]),
  shell: new Set([
    "if", "then", "else", "elif", "fi", "for", "do", "done", "while", "case",
    "esac", "in", "function", "return", "export", "local", "echo", "exit",
    "true", "false",
  ]),
  yaml: new Set(["true", "false", "null", "yes", "no"]),
  prisma: new Set([
    "model", "enum", "generator", "datasource", "provider", "url", "output",
    "String", "Int", "Float", "Boolean", "DateTime", "Json", "BigInt", "Bytes",
  ]),
  go: new Set([
    "package", "import", "func", "return", "var", "const", "type", "struct",
    "interface", "map", "chan", "if", "else", "for", "range", "switch", "case",
    "default", "defer", "go", "select", "break", "continue", "nil", "true", "false",
  ]),
  rust: new Set([
    "fn", "let", "mut", "const", "struct", "enum", "impl", "trait", "pub",
    "use", "mod", "crate", "match", "if", "else", "for", "while", "loop",
    "return", "async", "await", "where", "true", "false", "Some", "None", "Ok", "Err",
  ]),
  text: new Set(),
};

export function detectLanguageFromPath(filePath: string): SupportedLanguage {
  const lower = filePath.toLowerCase();
  if (lower.endsWith("dockerfile") || lower.endsWith(".env.example")) {
    return "shell";
  }
  const lastDot = lower.lastIndexOf(".");
  if (lastDot === -1) return "text";
  const ext = lower.slice(lastDot + 1);
  return EXT_TO_LANG[ext] ?? "text";
}

/**
 * Tokenizes a single line of source code into safe syntax spans.
 * Falls back cleanly to a single `plain` token for plain text or huge lines.
 */
export function tokenizeCodeLine(
  line: string,
  language: SupportedLanguage
): SyntaxToken[] {
  if (!line || language === "text" || line.length > 600) {
    return [{ kind: "plain", value: line }];
  }

  const keywords = KEYWORDS_BY_LANG[language];
  const tokens: SyntaxToken[] = [];
  const hashComment = language === "python" || language === "shell" || language === "yaml";
  const dashComment = language === "sql";
  const slashComment =
    language === "typescript" ||
    language === "javascript" ||
    language === "css" ||
    language === "prisma" ||
    language === "go" ||
    language === "rust";

  let i = 0;
  const n = line.length;

  const pushPlain = (text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.kind === "plain") {
      prev.value += text;
    } else {
      tokens.push({ kind: "plain", value: text });
    }
  };

  while (i < n) {
    const ch = line[i];
    const next = line[i + 1];

    // Comments
    if (
      (slashComment && ch === "/" && next === "/") ||
      (dashComment && ch === "-" && next === "-") ||
      (hashComment && ch === "#")
    ) {
      tokens.push({ kind: "comment", value: line.slice(i) });
      break;
    }

    // String literals
    if (ch === '"' || ch === "'" || ch === "`") {
      let end = i + 1;
      while (end < n) {
        if (line[end] === "\\") {
          end += 2;
          continue;
        }
        if (line[end] === ch) {
          end += 1;
          break;
        }
        end += 1;
      }
      tokens.push({ kind: "string", value: line.slice(i, end) });
      i = end;
      continue;
    }

    // Numbers
    if (ch >= "0" && ch <= "9") {
      let end = i + 1;
      while (end < n && /[0-9._xXa-fA-F]/.test(line[end])) {
        end += 1;
      }
      tokens.push({ kind: "number", value: line.slice(i, end) });
      i = end;
      continue;
    }

    // Identifiers / keywords / PascalCase types
    if (/[A-Za-z_$@]/.test(ch)) {
      let end = i + 1;
      while (end < n && /[A-Za-z0-9_$]/.test(line[end])) {
        end += 1;
      }
      const word = line.slice(i, end);
      if (
        keywords.has(word) ||
        (language === "sql" && keywords.has(word.toUpperCase()))
      ) {
        tokens.push({ kind: "keyword", value: word });
      } else if (
        (language === "typescript" || language === "javascript" || language === "prisma") &&
        /^[A-Z][A-Za-z0-9]*$/.test(word) &&
        word.length > 1
      ) {
        tokens.push({ kind: "type", value: word });
      } else {
        pushPlain(word);
      }
      i = end;
      continue;
    }

    // Punctuation
    if (/[{}()[\];:,.=<>!+\-*/&|?]/.test(ch)) {
      tokens.push({ kind: "punctuation", value: ch });
      i += 1;
      continue;
    }

    pushPlain(ch);
    i += 1;
  }

  return tokens;
}

export const SYNTAX_TOKEN_CLASS: Record<SyntaxTokenKind, string> = {
  plain: "",
  keyword: "text-[#6c3bb8] font-medium",
  string: "text-[#2c6e2f]",
  comment: "text-[#7a786e] italic",
  number: "text-[#b35c00]",
  type: "text-[#1e5799]",
  punctuation: "text-[#6b6961]",
};
