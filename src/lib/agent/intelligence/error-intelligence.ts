export type ErrorCategory =
  | "typescript"
  | "eslint"
  | "test"
  | "build"
  | "runtime"
  | "database"
  | "dependency"
  | "api"
  | "permission"
  | "unknown";

export interface DiagnosedError {
  category: ErrorCategory;
  signature: string;
  message: string;
  file: string | null;
  line: number | null;
  column: number | null;
  code: string | null;
  probableCause: string;
  recommendedAction: string;
  affectsSensitiveArea: boolean;
  confidence: "high" | "medium" | "low";
}

export interface RootCauseDiagnosis {
  summary: string;
  errors: DiagnosedError[];
  primaryCategory: ErrorCategory;
  affectedFiles: string[];
  shouldEscalate: boolean;
  escalationReason: string | null;
  failureSignature: string;
}

const SENSITIVE_PATH_PATTERN =
  /(^|\/)(auth|authentication|oauth|session|security|rbac|permissions?|middleware|proxy|prisma\/schema|migrations?|\.env)/i;

function normalizeSignature(category: string, file: string | null, code: string | null, msg: string): string {
  const shortMsg = msg.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 80);
  return `${category}:${file ?? "global"}:${code ?? "none"}:${shortMsg}`;
}

function isSensitive(file: string | null, msg: string): boolean {
  if (file && SENSITIVE_PATH_PATTERN.test(file)) return true;
  if (/(unauthorized|forbidden|csrf|jwt|session token|sql injection|permission denied)/i.test(msg)) {
    return true;
  }
  return false;
}

/**
 * Extracts structured, actionable error diagnoses from TypeScript, ESLint,
 * test runners (node:test, vitest, jest, pytest), build logs, runtime stacks,
 * and database/dependency errors.
 */
export function diagnoseExecutionErrors(input: {
  errorMessage: string;
  stdout?: string;
  stderr?: string;
  recentlyModifiedFiles?: string[];
  previousFailureSignatures?: string[];
}): RootCauseDiagnosis {
  const combined = [input.stderr ?? "", input.stdout ?? "", input.errorMessage]
    .filter(Boolean)
    .join("\n");
  const lines = combined.split(/\r?\n/);
  const errors: DiagnosedError[] = [];
  const seenSigs = new Set<string>();

  const pushError = (err: Omit<DiagnosedError, "signature" | "affectsSensitiveArea">) => {
    if (errors.length >= 25) return;
    const signature = normalizeSignature(err.category, err.file, err.code, err.message);
    if (seenSigs.has(signature)) return;
    seenSigs.add(signature);
    errors.push({
      ...err,
      signature,
      affectsSensitiveArea: isSensitive(err.file, err.message),
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // 1. TypeScript compiler errors: src/foo.ts(12,5): error TS2322: ...
    const tscParen = line.match(
      /^([A-Za-z0-9_./\\-]+\.[tj]sx?)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s+(.+)$/
    );
    if (tscParen) {
      const file = tscParen[1].replace(/\\/g, "/");
      pushError({
        category: "typescript",
        file,
        line: Number.parseInt(tscParen[2], 10),
        column: Number.parseInt(tscParen[3], 10),
        code: tscParen[4],
        message: tscParen[5],
        probableCause: `TypeScript ${tscParen[4]} type or syntax mismatch in ${file}.`,
        recommendedAction: `Inspect ${file}:${tscParen[2]} and align types/imports with its callers and definitions.`,
        confidence: "high",
      });
      continue;
    }

    // 2. TypeScript colon format: src/foo.ts:12:5 - error TS2322: ...
    const tscColon = line.match(
      /^([A-Za-z0-9_./\\-]+\.[tj]sx?):(\d+):(\d+)\s*-\s*error\s+(TS\d+):\s+(.+)$/
    );
    if (tscColon) {
      const file = tscColon[1].replace(/\\/g, "/");
      pushError({
        category: "typescript",
        file,
        line: Number.parseInt(tscColon[2], 10),
        column: Number.parseInt(tscColon[3], 10),
        code: tscColon[4],
        message: tscColon[5],
        probableCause: `TypeScript ${tscColon[4]} error in ${file}.`,
        recommendedAction: `Inspect ${file}:${tscColon[2]} and fix the reported type error minimally.`,
        confidence: "high",
      });
      continue;
    }

    // 3. ESLint error line: 12:5  error  'foo' is defined but never used  @typescript-eslint/no-unused-vars
    const eslintMatch = line.match(/^(\d+):(\d+)\s+error\s+(.+?)\s{2,}([a-z0-9@/_-]+)$/i);
    if (eslintMatch) {
      let file: string | null = null;
      for (let j = i - 1; j >= Math.max(0, i - 25); j--) {
        const candidate = lines[j].trim();
        if (/^[A-Za-z0-9_./\\-]+\.[tj]sx?$/.test(candidate)) {
          file = candidate.replace(/\\/g, "/");
          break;
        }
      }
      pushError({
        category: "eslint",
        file,
        line: Number.parseInt(eslintMatch[1], 10),
        column: Number.parseInt(eslintMatch[2], 10),
        code: eslintMatch[4],
        message: eslintMatch[3],
        probableCause: `Lint rule violation (${eslintMatch[4]}).`,
        recommendedAction: file
          ? `Fix rule ${eslintMatch[4]} at ${file}:${eslintMatch[1]}.`
          : `Fix lint rule ${eslintMatch[4]}.`,
        confidence: "high",
      });
      continue;
    }

    // 4. Module not found / dependency error
    const modNotFound = line.match(
      /(?:Module not found:\s*Can't resolve|Cannot find module)\s*['"]([^'"]+)['"]/i
    );
    if (modNotFound) {
      pushError({
        category: "dependency",
        file: null,
        line: null,
        column: null,
        code: "MODULE_NOT_FOUND",
        message: line,
        probableCause: `Import target "${modNotFound[1]}" could not be resolved (missing file, wrong path alias, or uninstalled package).`,
        recommendedAction: `Verify the import path "${modNotFound[1]}" or check whether the package is listed in package.json.`,
        confidence: "high",
      });
      continue;
    }

    // 5. Prisma / database errors
    const prismaErr = line.match(/(PrismaClient\w*Error|P[1234]\d{3}|ECONNREFUSED)/);
    if (prismaErr) {
      pushError({
        category: "database",
        file: null,
        line: null,
        column: null,
        code: prismaErr[1],
        message: line.slice(0, 300),
        probableCause: `Database/Prisma error (${prismaErr[1]}).`,
        recommendedAction: "Inspect the schema, migration state, or query arguments without resetting data.",
        confidence: "medium",
      });
      continue;
    }

    // 6. Test failures (node:test, jest, vitest, pytest)
    const testFail = line.match(/^(?:FAIL|FAILED|not ok \d+)\s+(.+)$/);
    if (testFail) {
      pushError({
        category: "test",
        file: null,
        line: null,
        column: null,
        code: "TEST_FAILED",
        message: testFail[1].slice(0, 300),
        probableCause: "Automated test assertion failed or threw an unexpected error.",
        recommendedAction: "Inspect the failing test output and compare against the recently modified code.",
        confidence: "medium",
      });
      continue;
    }

    // 7. Build errors
    if (/^(?:Build error occurred|Failed to compile|ERROR in )/i.test(line)) {
      pushError({
        category: "build",
        file: null,
        line: null,
        column: null,
        code: "BUILD_FAILED",
        message: line.slice(0, 300),
        probableCause: "Production build failed to compile or bundle.",
        recommendedAction: "Inspect the compiler error immediately following this line.",
        confidence: "medium",
      });
    }
  }

  // Fallback generic diagnosis when no structured pattern matched
  if (errors.length === 0) {
    const stackFileMatch = combined.match(
      /at\s+.*?\(?([A-Za-z0-9_./\\-]+\.[a-z]+):(\d+):(\d+)\)?/
    );
    const file = stackFileMatch ? stackFileMatch[1].replace(/\\/g, "/") : null;
    pushError({
      category: /permission|eacces|eperm|unauthorized|403/i.test(combined)
        ? "permission"
        : /fetch|500|404|status code/i.test(combined)
          ? "api"
          : /error|exception|throw/i.test(combined)
            ? "runtime"
            : "unknown",
      file,
      line: stackFileMatch ? Number.parseInt(stackFileMatch[2], 10) : null,
      column: stackFileMatch ? Number.parseInt(stackFileMatch[3], 10) : null,
      code: null,
      message: (input.errorMessage || lines[0] || "Unknown error").slice(0, 300),
      probableCause: "Unstructured failure output; manual inspection may be required.",
      recommendedAction: file
        ? `Inspect ${file}:${stackFileMatch?.[2] ?? 1} and the full error log.`
        : "Review the full command/task error log before retrying.",
      confidence: "low",
    });
  }

  const affectedFilesSet = new Set<string>();
  for (const err of errors) {
    if (err.file) affectedFilesSet.add(err.file);
  }
  for (const mod of input.recentlyModifiedFiles ?? []) {
    if (affectedFilesSet.size < 12) affectedFilesSet.add(mod);
  }

  const primaryCategory = errors[0]?.category ?? "unknown";
  const failureSignature = errors
    .slice(0, 3)
    .map((e) => e.signature)
    .join("|");

  // Escalation rules
  let shouldEscalate = false;
  let escalationReason: string | null = null;

  if (errors.some((e) => e.affectsSensitiveArea)) {
    shouldEscalate = true;
    escalationReason =
      "Failure affects authentication, authorization, security, middleware, or database schema files.";
  } else if (primaryCategory === "permission") {
    shouldEscalate = true;
    escalationReason =
      "Failure involves permissions or access control and requires user review.";
  } else if (
    input.previousFailureSignatures &&
    input.previousFailureSignatures.includes(failureSignature)
  ) {
    shouldEscalate = true;
    escalationReason =
      "The exact same failure signature repeated after a previous recovery attempt.";
  }

  const summary =
    errors.length === 1
      ? `${primaryCategory}: ${errors[0].message}`
      : `Detected ${errors.length} ${primaryCategory} error(s)${affectedFilesSet.size > 0 ? ` across ${affectedFilesSet.size} file(s)` : ""}.`;

  return {
    summary,
    errors,
    primaryCategory,
    affectedFiles: Array.from(affectedFilesSet).slice(0, 15),
    shouldEscalate,
    escalationReason,
    failureSignature,
  };
}

/**
 * Formats a RootCauseDiagnosis into a concise prompt for bounded self-fixing.
 */
export function formatDiagnosisForRecovery(
  diagnosis: RootCauseDiagnosis
): string {
  const lines: string[] = [
    `[ROOT-CAUSE DIAGNOSIS — category=${diagnosis.primaryCategory}]`,
    `Summary: ${diagnosis.summary}`,
  ];
  if (diagnosis.affectedFiles.length > 0) {
    lines.push(`Affected Files: ${diagnosis.affectedFiles.slice(0, 8).join(", ")}`);
  }
  for (const err of diagnosis.errors.slice(0, 5)) {
    const loc = err.file
      ? `${err.file}${err.line ? `:${err.line}` : ""}`
      : "unknown location";
    lines.push(
      `- [${err.category}${err.code ? ` ${err.code}` : ""}] at ${loc}: ${err.message}\n  Cause: ${err.probableCause}\n  Action: ${err.recommendedAction}`
    );
  }
  if (diagnosis.shouldEscalate && diagnosis.escalationReason) {
    lines.push(`ESCALATION FLAG: ${diagnosis.escalationReason}`);
  }
  return lines.join("\n");
}
