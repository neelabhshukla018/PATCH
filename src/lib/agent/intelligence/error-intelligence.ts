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
  /(^|\/)(auth|authentication|authorization|oauth|jwt|crypto|cryptography|secrets?|security|rbac|permissions?|middleware|proxy|prisma\/schema|migrations?|\.env)/i;

const TEST_FILE_PATH_PATTERN =
  /(^|\/)(tests?|__tests__|specs?|__specs__)\/|\.(test|spec)\.[cm]?[jt]sx?$/i;

const SENSITIVE_MESSAGE_PATTERN =
  /(unauthorized|forbidden|csrf|jwt|session token|sql injection|permission denied)/i;

export function isTestFilePath(file: string | null | undefined): boolean {
  if (!file) return false;
  return TEST_FILE_PATH_PATTERN.test(file.replace(/\\/g, "/"));
}

export function isSensitiveImplementationPath(file: string | null | undefined): boolean {
  if (!file) return false;
  const normalized = file.replace(/\\/g, "/");
  // Test files (e.g. tests/jwt.test.mjs) are not auth/crypto implementation files.
  if (isTestFilePath(normalized)) return false;
  return SENSITIVE_PATH_PATTERN.test(normalized);
}

function normalizeSignature(category: string, file: string | null, code: string | null, msg: string): string {
  const shortMsg = msg.replace(/\d+/g, "#").replace(/\s+/g, " ").trim().slice(0, 80);
  return `${category}:${file ?? "global"}:${code ?? "none"}:${shortMsg}`;
}

function isSensitive(
  file: string | null,
  msg: string,
  category: ErrorCategory,
  code: string | null,
  context?: {
    modifiedFiles?: string[];
    operationType?: string;
    toolArgs?: Record<string, unknown>;
  }
): boolean {
  // 1. Direct failure inside an actual auth, authorization, crypto, secret, middleware, or schema file.
  if (isSensitiveImplementationPath(file)) {
    return true;
  }

  // 2. Mutation/operation targeting a sensitive implementation file or secret path.
  const targetPathArg =
    typeof context?.toolArgs?.path === "string"
      ? context.toolArgs.path
      : typeof context?.toolArgs?.newPath === "string"
        ? context.toolArgs.newPath
        : typeof context?.toolArgs?.oldPath === "string"
          ? context.toolArgs.oldPath
          : null;
  if (targetPathArg && isSensitiveImplementationPath(targetPathArg)) {
    return true;
  }

  // 3. A test-only assertion failure in a test file (e.g. tests/jwt.test.mjs:58)
  //    is a test verification failure, NOT a security implementation failure,
  //    as long as the change scope did not modify sensitive implementation files.
  const isTestAssertionInTestFile =
    category === "test" &&
    isTestFilePath(file) &&
    (code === "ERR_ASSERTION" || code === "TEST_FAILED" || !code);

  if (isTestAssertionInTestFile) {
    return false;
  }

  // 4. Conservative fallback for unstructured non-test failures without a clear test file.
  if (!file && category !== "test" && SENSITIVE_MESSAGE_PATTERN.test(msg)) {
    return true;
  }

  // 5. Non-test failures inside non-test files with explicit security/permission messages.
  if (file && !isTestFilePath(file) && SENSITIVE_MESSAGE_PATTERN.test(msg)) {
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
  operationType?: string;
  toolArgs?: Record<string, unknown>;
}): RootCauseDiagnosis {
  const combined = [input.stderr ?? "", input.stdout ?? "", input.errorMessage]
    .filter(Boolean)
    .join("\n");
  const lines = combined.split(/\r?\n/);
  const errors: DiagnosedError[] = [];
  const seenSigs = new Set<string>();
  const nodeTestErrorsByName = new Map<string, DiagnosedError>();
  let pendingTestLocation: { file: string; line: number | null; column: number | null } | null = null;
  let failedSummaryCount: number | null = null;

  const pushError = (err: Omit<DiagnosedError, "signature" | "affectsSensitiveArea">) => {
    if (errors.length >= 25) return null;
    const signature = normalizeSignature(err.category, err.file, err.code, err.message);
    if (seenSigs.has(signature)) return null;
    seenSigs.add(signature);
    const full: DiagnosedError = {
      ...err,
      signature,
      affectsSensitiveArea: isSensitive(
        err.file,
        err.message,
        err.category,
        err.code,
        {
          modifiedFiles: input.recentlyModifiedFiles,
          operationType: input.operationType,
          toolArgs: input.toolArgs,
        }
      ),
    };
    errors.push(full);
    return full;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // 0. Node.js node:test location marker: "test at tests/example.test.mjs:58:1"
    const nodeTestAt = line.match(
      /^test at\s+(?:file:\/\/\/)?([A-Za-z0-9_./\\:-]+\.[A-Za-z0-9]+):(\d+):(\d+)$/i
    );
    if (nodeTestAt) {
      pendingTestLocation = {
        file: nodeTestAt[1].replace(/\\/g, "/"),
        line: Number.parseInt(nodeTestAt[2], 10),
        column: Number.parseInt(nodeTestAt[3], 10),
      };
      continue;
    }

    // 0b. Node.js node:test summary line: "ℹ fail 1" or "# fail 1"
    const nodeTestSummaryFail = line.match(/^(?:ℹ|#|i)\s+fail\s+(\d+)\b/i);
    if (nodeTestSummaryFail) {
      const count = Number.parseInt(nodeTestSummaryFail[1], 10);
      if (count > 0) failedSummaryCount = count;
      continue;
    }

    // 0c. Node.js node:test failure line: "✖ Test name (1.23ms)" (skip "✖ failing tests:" header)
    const nodeTestFail = line.match(/^[✖×]\s+(.+)$/);
    if (nodeTestFail) {
      const rawName = nodeTestFail[1].trim();
      if (/^failing tests:$/i.test(rawName)) {
        pendingTestLocation = null;
        continue;
      }

      const testName = rawName.replace(/\s+\(\d+(?:\.\d+)?ms\)$/, "").trim();
      let loc = pendingTestLocation;
      pendingTestLocation = null;

      let assertionMsg: string | null = null;
      let expectedVal: string | null = null;
      let actualVal: string | null = null;
      let errCode = "TEST_FAILED";
      let consumedEnd = i;

      for (let j = i + 1; j < Math.min(lines.length, i + 30); j++) {
        const nextLine = lines[j].trim();
        if (!nextLine) continue;
        if (/^[✖×]\s+/.test(nextLine) || /^test at\s+/i.test(nextLine) || /^(?:ℹ|#)\s+tests\b/i.test(nextLine)) {
          break;
        }
        consumedEnd = j;
        const assertionMatch = nextLine.match(/^(AssertionError(?:\s*\[[^\]]+\])?:\s*.+)$/);
        if (assertionMatch && !assertionMsg) {
          assertionMsg = assertionMatch[1].slice(0, 220);
          errCode = "ERR_ASSERTION";
        }
        const expectedMatch = nextLine.match(/^expected\s*:\s*(.+)$/i);
        if (expectedMatch && !expectedVal) {
          expectedVal = expectedMatch[1].replace(/,$/, "").trim().slice(0, 100);
        }
        const actualMatch = nextLine.match(/^actual\s*:\s*(.+)$/i);
        if (actualMatch && !actualVal) {
          actualVal = actualMatch[1].replace(/,$/, "").trim().slice(0, 100);
        }
        const expectedDiff = nextLine.match(/^-\s+(.+)$/);
        if (expectedDiff && !expectedVal && !/^--\s/.test(nextLine)) {
          expectedVal = expectedDiff[1].trim().slice(0, 100);
        }
        const actualDiff = nextLine.match(/^\+\s+(.+)$/);
        if (actualDiff && !actualVal && !/^\+\+\s/.test(nextLine)) {
          actualVal = actualDiff[1].trim().slice(0, 100);
        }
        if (!loc) {
          const stackLoc = nextLine.match(
            /at\s+.*?(?:file:\/\/\/)?([A-Za-z0-9_./\\-]+\.(?:[cm]?[tj]sx?)):(\d+):(\d+)/
          );
          if (stackLoc && !stackLoc[1].includes("node:")) {
            loc = {
              file: stackLoc[1].replace(/\\/g, "/"),
              line: Number.parseInt(stackLoc[2], 10),
              column: Number.parseInt(stackLoc[3], 10),
            };
          }
        }
      }

      const detailsParts: string[] = [rawName];
      if (assertionMsg) detailsParts.push(assertionMsg);
      if (expectedVal !== null || actualVal !== null) {
        detailsParts.push(
          `expected: ${expectedVal ?? "unknown"}, actual: ${actualVal ?? "unknown"}`
        );
      }
      const message = detailsParts.join(" — ").slice(0, 300);

      const existing = nodeTestErrorsByName.get(testName);
      if (existing) {
        // Enrich earlier inline match with `test at` file/line or assertion details from failing summary
        if (!existing.file && loc?.file) {
          existing.file = loc.file;
          existing.line = loc.line;
          existing.column = loc.column;
          existing.affectsSensitiveArea = isSensitive(
            existing.file,
            existing.message,
            existing.category,
            existing.code,
            {
              modifiedFiles: input.recentlyModifiedFiles,
              operationType: input.operationType,
              toolArgs: input.toolArgs,
            }
          );
          existing.signature = normalizeSignature(
            existing.category,
            existing.file,
            existing.code,
            existing.message
          );
          existing.recommendedAction = `Inspect ${existing.file}${existing.line ? `:${existing.line}` : ""} and compare the failing assertion against the recently modified code.`;
        }
        if (assertionMsg && !existing.message.includes("AssertionError")) {
          existing.message = message;
          existing.code = errCode;
          existing.confidence = "high";
        }
        i = consumedEnd;
        continue;
      }

      const pushed = pushError({
        category: "test",
        file: loc?.file ?? null,
        line: loc?.line ?? null,
        column: loc?.column ?? null,
        code: errCode,
        message,
        probableCause: assertionMsg
          ? `Node.js test assertion failed (${assertionMsg.slice(0, 120)}).`
          : "Automated Node.js test assertion failed or threw an unexpected error.",
        recommendedAction: loc?.file
          ? `Inspect ${loc.file}${loc.line ? `:${loc.line}` : ""} and compare the failing assertion against the recently modified code.`
          : "Inspect the failing test output and compare against the recently modified code.",
        confidence: loc?.file || assertionMsg ? "high" : "medium",
      });
      if (pushed) nodeTestErrorsByName.set(testName, pushed);
      i = consumedEnd;
      continue;
    }

    // 0d. Standalone AssertionError (node:test / assert module)
    const standaloneAssertion = line.match(
      /^(AssertionError(?:\s*\[([^\]]+)\])?:\s*.+)$/
    );
    if (standaloneAssertion) {
      let loc = pendingTestLocation;
      pendingTestLocation = null;
      let expectedVal: string | null = null;
      let actualVal: string | null = null;
      let consumedEnd = i;

      for (let j = i + 1; j < Math.min(lines.length, i + 20); j++) {
        const nextLine = lines[j].trim();
        if (!nextLine) continue;
        if (/^[✖×]\s+/.test(nextLine) || /^test at\s+/i.test(nextLine)) break;
        consumedEnd = j;
        const expectedMatch = nextLine.match(/^expected\s*:\s*(.+)$/i);
        if (expectedMatch && !expectedVal) {
          expectedVal = expectedMatch[1].replace(/,$/, "").trim().slice(0, 100);
        }
        const actualMatch = nextLine.match(/^actual\s*:\s*(.+)$/i);
        if (actualMatch && !actualVal) {
          actualVal = actualMatch[1].replace(/,$/, "").trim().slice(0, 100);
        }
        if (!loc) {
          const stackLoc = nextLine.match(
            /at\s+.*?(?:file:\/\/\/)?([A-Za-z0-9_./\\-]+\.(?:[cm]?[tj]sx?)):(\d+):(\d+)/
          );
          if (stackLoc && !stackLoc[1].includes("node:")) {
            loc = {
              file: stackLoc[1].replace(/\\/g, "/"),
              line: Number.parseInt(stackLoc[2], 10),
              column: Number.parseInt(stackLoc[3], 10),
            };
          }
        }
      }

      const detail =
        expectedVal !== null || actualVal !== null
          ? `${standaloneAssertion[1]} (expected: ${expectedVal ?? "unknown"}, actual: ${actualVal ?? "unknown"})`
          : standaloneAssertion[1];

      pushError({
        category: "test",
        file: loc?.file ?? null,
        line: loc?.line ?? null,
        column: loc?.column ?? null,
        code: standaloneAssertion[2] || "ERR_ASSERTION",
        message: detail.slice(0, 300),
        probableCause: "Node.js test assertion failed.",
        recommendedAction: loc?.file
          ? `Inspect ${loc.file}${loc.line ? `:${loc.line}` : ""} and check the expected vs actual assertion values.`
          : "Inspect the failing assertion and compare expected vs actual values.",
        confidence: "high",
      });
      i = consumedEnd;
      continue;
    }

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

  // Fallback for Node.js node:test summary when no individual failure line matched
  if (errors.length === 0 && failedSummaryCount && failedSummaryCount > 0) {
    pushError({
      category: "test",
      file: pendingTestLocation?.file ?? null,
      line: pendingTestLocation?.line ?? null,
      column: pendingTestLocation?.column ?? null,
      code: "TEST_FAILED",
      message: `${failedSummaryCount} test(s) failed in Node.js test runner summary.`,
      probableCause: "Automated test suite reported failing tests.",
      recommendedAction: "Inspect the failing test output and compare against the recently modified code.",
      confidence: "medium",
    });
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

  const sensitiveModifiedFiles = (input.recentlyModifiedFiles ?? []).filter((f) =>
    isSensitiveImplementationPath(f)
  );
  const sensitiveArgPath =
    typeof input.toolArgs?.path === "string" &&
    isSensitiveImplementationPath(input.toolArgs.path)
      ? input.toolArgs.path
      : null;

  if (sensitiveModifiedFiles.length > 0) {
    shouldEscalate = true;
    escalationReason = `Change scope modifies security-sensitive implementation file(s): ${sensitiveModifiedFiles.slice(0, 5).join(", ")}.`;
  } else if (sensitiveArgPath) {
    shouldEscalate = true;
    escalationReason = `Operation targets security-sensitive file: ${sensitiveArgPath}.`;
  } else if (errors.some((e) => e.affectsSensitiveArea)) {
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
