import React from "react";
import { cn } from "@/lib/utils";

type TokenType = "plain" | "keyword" | "string" | "comment" | "type" | "func" | "number" | "punct";

const KEYWORDS = new Set([
  "import",
  "export",
  "from",
  "const",
  "let",
  "var",
  "function",
  "async",
  "await",
  "return",
  "if",
  "else",
  "try",
  "catch",
  "throw",
  "new",
  "type",
  "interface",
  "default",
  "true",
  "false",
  "null",
  "undefined",
  "extends",
  "typeof",
  "as",
  "in",
  "of",
]);

function tokenizeLine(line: string): Array<{ type: TokenType; text: string }> {
  const tokens: Array<{ type: TokenType; text: string }> = [];
  let i = 0;

  while (i < line.length) {
    // Line comment
    if (line[i] === "/" && line[i + 1] === "/") {
      tokens.push({ type: "comment", text: line.slice(i) });
      break;
    }

    // String literals
    if (line[i] === '"' || line[i] === "'" || line[i] === "`") {
      const quote = line[i];
      let j = i + 1;
      while (j < line.length) {
        if (line[j] === "\\") {
          j += 2;
          continue;
        }
        if (line[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ type: "string", text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(line[i]) && (i === 0 || !/[a-zA-Z_$]/.test(line[i - 1]))) {
      let j = i;
      while (j < line.length && /[0-9._]/.test(line[j])) j++;
      tokens.push({ type: "number", text: line.slice(i, j) });
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[a-zA-Z_$]/.test(line[i])) {
      let j = i;
      while (j < line.length && /[a-zA-Z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (KEYWORDS.has(word)) {
        tokens.push({ type: "keyword", text: word });
      } else if (line[j] === "(") {
        tokens.push({ type: "func", text: word });
      } else if (/^[A-Z]/.test(word) && word.length > 1) {
        tokens.push({ type: "type", text: word });
      } else {
        tokens.push({ type: "plain", text: word });
      }
      i = j;
      continue;
    }

    // Punctuation
    if (/[{}()\[\].,:;=<>&|!?+\-*/]/.test(line[i])) {
      tokens.push({ type: "punct", text: line[i] });
      i++;
      continue;
    }

    tokens.push({ type: "plain", text: line[i] });
    i++;
  }

  return tokens;
}

const tokenColor: Record<TokenType, string> = {
  plain: "text-[#e4e4e7]",
  keyword: "text-[#86efac]",
  string: "text-[#d4d4d8]/90",
  comment: "text-[#52525b] italic",
  type: "text-[#cbd5e1]",
  func: "text-[#f4f4f5]",
  number: "text-[#4ade80]",
  punct: "text-[#71717a]",
};

export function SyntaxLine({ line, className }: { line: string; className?: string }) {
  if (!line.length) {
    return <span className={cn("inline-block h-[1em]", className)}> </span>;
  }

  const tokens = tokenizeLine(line);
  return (
    <span className={className}>
      {tokens.map((tok, idx) => (
        <span key={idx} className={tokenColor[tok.type]}>
          {tok.text}
        </span>
      ))}
    </span>
  );
}

interface SyntaxCodeBlockProps {
  code: string;
  highlightLines?: number[];
  startLine?: number;
  className?: string;
}

export function SyntaxCodeBlock({
  code,
  highlightLines = [],
  startLine = 1,
  className,
}: SyntaxCodeBlockProps) {
  const lines = code.split("\n");
  const highlightSet = new Set(highlightLines);

  return (
    <pre
      className={cn(
        "font-mono text-[12px] sm:text-[12.5px] leading-[1.68] overflow-x-auto patch-scroll",
        className
      )}
    >
      <code>
        {lines.map((line, i) => {
          const lineNo = startLine + i;
          const isHighlighted = highlightSet.has(lineNo);
          return (
            <div
              key={lineNo}
              className={cn(
                "flex min-w-max px-4 transition-colors duration-200",
                isHighlighted && "bg-[#22c55e]/[0.07] border-l-2 border-[#22c55e]"
              )}
            >
              <span
                className={cn(
                  "mr-5 w-6 shrink-0 select-none text-right text-[11px] tabular-nums",
                  isHighlighted ? "text-[#4ade80]" : "text-[#3f3f46]"
                )}
              >
                {lineNo}
              </span>
              <span className="whitespace-pre">
                <SyntaxLine line={line} />
              </span>
            </div>
          );
        })}
      </code>
    </pre>
  );
}
