import path from "node:path";
import type { ProjectIntelligence } from "@/lib/codebase/types";
import { createRelationshipGraph } from "@/lib/codebase/relationship-graph";
import { evaluateCommandPolicy } from "@/lib/agent/execution/command-policy";
import { getCommandTimeoutLimits } from "@/lib/agent/execution/execution-types";
import type {
  PlannedVerificationCheck,
  ProjectSourceMode,
  VerificationAdapterCapability,
  VerificationCheckCategory,
  VerificationPlanDTO,
} from "@/lib/agent/verification/verification-types";

export interface VerificationPlanningInput {
  runId: string;
  projectId: string;
  changeSetId?: string | null;
  source: ProjectSourceMode;
  primaryLanguage?: string | null;
  framework?: string | null;
  packageManager?: string | null;
  scripts?: Record<string, string>;
  files?: string[];
  hasTsConfig?: boolean;
  hasPyproject?: boolean;
  hasRequirementsTxt?: boolean;
  hasEslintConfig?: boolean;
  hasNextConfig?: boolean;
  hasPrismaSchema?: boolean;
  changedFiles?: string[];
  changeSetOperations?: Array<{
    path: string;
    operation: "create" | "modify" | "delete" | "rename";
    newPath?: string | null;
  }>;
  intelligence?: ProjectIntelligence | null;
  previousFailureKeys?: string[];
  engineeringPlanRequirements?: string[];
  projectVerificationConfig?: {
    customChecks?: Array<{
      checkKey?: string;
      name: string;
      command: string;
      args?: string[];
      category?: VerificationCheckCategory;
      required?: boolean;
      dependsOn?: string[];
      timeoutMs?: number;
      reason?: string;
    }>;
  } | null;
}

const SENSITIVE_AREA_RE =
  /(^|\/)(auth|authentication|authorization|oauth|jwt|crypto|security|rbac|permissions?|middleware|proxy|prisma\/schema|migrations?|\.env)/i;

const CONFIG_FILE_RE =
  /(^|\/)(package\.json|tsconfig(\.[^/]+)?\.json|next\.config\.|eslint\.config\.|\.eslintrc|pyproject\.toml|requirements\.txt|pytest\.ini|prisma\.config\.|prisma\/schema\.prisma)/i;

const TEST_FILE_RE =
  /(^|\/)(tests?|__tests__|specs?|__specs__)\/|\.(test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|\_test\.py$/i;

const DOC_ONLY_RE = /\.(md|mdx|txt|rst)$/i;

export function getAdapterCapability(
  source: ProjectSourceMode
): VerificationAdapterCapability {
  if (source === "CREATED") {
    return {
      source,
      canExecuteServerSide: true,
      requiresLocalBridge: false,
      isReadOnly: false,
      limitations: [],
    };
  }
  if (source === "LOCAL") {
    return {
      source,
      canExecuteServerSide: false,
      requiresLocalBridge: true,
      isReadOnly: false,
      limitations: [
        "LOCAL project files live on your machine; the server cannot execute checks directly against them.",
        "Checks must execute via the browser/local execution bridge with granted folder permissions.",
      ],
    };
  }
  return {
    source,
    canExecuteServerSide: false,
    requiresLocalBridge: false,
    isReadOnly: true,
    limitations: [
      "GITHUB projects are read-only in PATCH.",
      "Remote files are never mutated, and GitHub-hosted CI checks are not executed by PATCH.",
    ],
  };
}

function normalizePackageManager(raw?: string | null): "npm" | "pnpm" | "yarn" | "bun" | "pip" | null {
  const pm = (raw ?? "").trim().toLowerCase();
  if (!pm) return null;
  if (pm.includes("pnpm")) return "pnpm";
  if (pm.includes("yarn")) return "yarn";
  if (pm.includes("bun")) return "bun";
  if (pm.includes("npm")) return "npm";
  if (pm.includes("pip") || pm.includes("poetry") || pm.includes("uv")) return "pip";
  return null;
}

function buildRunScriptCommand(
  pm: "npm" | "pnpm" | "yarn" | "bun",
  scriptName: string
): { command: string; args: string[]; displayCommand: string } {
  if (pm === "bun") {
    if (scriptName === "test") {
      return {
        command: "bun",
        args: ["test"],
        displayCommand: "bun test",
      };
    }
    return {
      command: "bun",
      args: ["run", scriptName],
      displayCommand: `bun run ${scriptName}`,
    };
  }
  if (pm === "pnpm") {
    return {
      command: "pnpm",
      args: ["run", scriptName],
      displayCommand: `pnpm run ${scriptName}`,
    };
  }
  if (pm === "yarn") {
    return {
      command: "yarn",
      args: [scriptName],
      displayCommand: `yarn ${scriptName}`,
    };
  }
  if (scriptName === "test") {
    return {
      command: "npm",
      args: ["test"],
      displayCommand: "npm test",
    };
  }
  return {
    command: "npm",
    args: ["run", scriptName],
    displayCommand: `npm run ${scriptName}`,
  };
}

function isPlaceholderTestScript(scriptValue?: string): boolean {
  if (!scriptValue) return true;
  return /no test specified/i.test(scriptValue) || scriptValue.trim().length === 0;
}

function deriveModulesFromFiles(files: string[]): string[] {
  const modules = new Set<string>();
  for (const raw of files) {
    const clean = raw.replace(/\\/g, "/").replace(/^\.\//, "");
    const parts = clean.split("/").filter(Boolean);
    if (parts.length >= 2) {
      if (parts[0] === "src" && parts.length >= 3) {
        modules.add(`${parts[0]}/${parts[1]}/${parts[2]}`);
      } else {
        modules.add(`${parts[0]}/${parts[1]}`);
      }
    } else if (parts.length === 1) {
      modules.add(parts[0]);
    }
  }
  return Array.from(modules).sort().slice(0, 24);
}

/**
 * Topologically orders planned checks and assigns `parallelGroup` and
 * `executionOrder`. Independent checks share a parallelGroup and can run
 * concurrently up to `maxConcurrency`.
 */
export function assignDependencyLayers(
  checks: Omit<PlannedVerificationCheck, "executionOrder" | "parallelGroup">[]
): PlannedVerificationCheck[] {
  const byKey = new Map(checks.map((c) => [c.checkKey, c]));
  const remaining = new Set(checks.map((c) => c.checkKey));
  const completed = new Set<string>();
  const result: PlannedVerificationCheck[] = [];
  let group = 0;
  let order = 0;

  while (remaining.size > 0) {
    const ready: typeof checks = [];
    for (const key of remaining) {
      const check = byKey.get(key)!;
      const validDeps = check.dependsOn.filter((d) => byKey.has(d));
      if (validDeps.every((d) => completed.has(d))) {
        ready.push(check);
      }
    }

    if (ready.length === 0) {
      // Defensive cycle breaker: emit remaining checks sequentially in declaration order
      for (const key of Array.from(remaining)) {
        const check = byKey.get(key)!;
        const validDeps = check.dependsOn.filter((d) => byKey.has(d) && d !== key);
        result.push({
          ...check,
          dependsOn: validDeps,
          executionOrder: order++,
          parallelGroup: group++,
        });
        completed.add(key);
        remaining.delete(key);
      }
      break;
    }

    for (const check of ready) {
      const validDeps = check.dependsOn.filter((d) => byKey.has(d));
      result.push({
        ...check,
        dependsOn: validDeps,
        executionOrder: order++,
        parallelGroup: group,
      });
      completed.add(check.checkKey);
      remaining.delete(check.checkKey);
    }
    group += 1;
  }

  return result;
}

/**
 * Intelligently builds an explicit, dependency-ordered Verification Plan.
 * Never invents scripts that do not exist in project metadata.
 * Validates every command through Stage 6 command allowlisting policy.
 */
export function buildVerificationPlan(
  input: VerificationPlanningInput
): VerificationPlanDTO {
  const scripts = input.scripts ?? {};
  const allFiles = (input.files ?? []).map((f) => f.replace(/\\/g, "/"));
  const changedSet = new Set<string>();

  for (const f of input.changedFiles ?? []) {
    changedSet.add(f.replace(/\\/g, "/"));
  }
  for (const op of input.changeSetOperations ?? []) {
    changedSet.add(op.path.replace(/\\/g, "/"));
    if (op.newPath) changedSet.add(op.newPath.replace(/\\/g, "/"));
  }
  const changedFiles = Array.from(changedSet).sort();

  const lang = (input.primaryLanguage ?? "").toLowerCase();
  const hasJsTsFiles = allFiles.some((f) => /\.[cm]?[jt]sx?$/i.test(f));
  const hasTsFiles =
    Boolean(input.hasTsConfig) ||
    lang.includes("typescript") ||
    changedFiles.some((f) => /\.tsx?$/i.test(f)) ||
    allFiles.some((f) => /\.tsx?$/i.test(f));
  const hasPython =
    lang === "python" ||
    Boolean(input.hasPyproject) ||
    Boolean(input.hasRequirementsTxt) ||
    allFiles.some((f) => f.endsWith(".py")) ||
    changedFiles.some((f) => f.endsWith(".py"));

  const detectedPm =
    normalizePackageManager(input.packageManager) ??
    (allFiles.some((f) => path.basename(f) === "pnpm-lock.yaml")
      ? "pnpm"
      : allFiles.some((f) => path.basename(f) === "yarn.lock")
        ? "yarn"
        : allFiles.some((f) => path.basename(f) === "bun.lock" || path.basename(f) === "bun.lockb")
          ? "bun"
          : allFiles.some((f) => path.basename(f) === "package-lock.json") ||
              allFiles.some((f) => path.basename(f) === "package.json") ||
              Object.keys(scripts).length > 0
            ? "npm"
            : hasPython
              ? "pip"
              : null);
  const jsPm: "npm" | "pnpm" | "yarn" | "bun" =
    detectedPm === "pnpm" || detectedPm === "yarn" || detectedPm === "bun" ? detectedPm : "npm";

  const hasPackageJson =
    allFiles.includes("package.json") || Object.keys(scripts).length > 0;
  const hasEslint =
    Boolean(input.hasEslintConfig) ||
    Boolean(scripts.lint) ||
    allFiles.some((f) => /eslint\.config\.|\.eslintrc/i.test(f));
  const hasPrisma =
    Boolean(input.hasPrismaSchema) ||
    allFiles.some((f) => f.endsWith("prisma/schema.prisma"));

  const graph = input.intelligence ? createRelationshipGraph(input.intelligence) : null;
  const impact =
    graph && changedFiles.length > 0 ? graph.traceImpact(changedFiles) : null;

  const relatedTestFiles = new Set<string>(impact?.affectedTests ?? []);
  for (const cf of changedFiles) {
    if (TEST_FILE_RE.test(cf)) relatedTestFiles.add(cf);
  }
  const hasAnyTestFiles =
    relatedTestFiles.size > 0 || allFiles.some((f) => TEST_FILE_RE.test(f));

  const touchesSensitive = changedFiles.some((f) => SENSITIVE_AREA_RE.test(f));
  const touchesConfig = changedFiles.some((f) => CONFIG_FILE_RE.test(f));
  const touchesDependencyManifest = changedFiles.some((f) =>
    /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|pyproject\.toml)$/i.test(
      f
    )
  );
  const touchesDocsOnly =
    changedFiles.length > 0 && changedFiles.every((f) => DOC_ONLY_RE.test(f));
  const touchesCode =
    changedFiles.length === 0 ||
    changedFiles.some((f) => !DOC_ONLY_RE.test(f));

  const riskLevel: "low" | "medium" | "high" =
    impact?.riskLevel === "high" ||
    touchesSensitive ||
    touchesDependencyManifest ||
    changedFiles.length > 10
      ? "high"
      : impact?.riskLevel === "medium" || touchesConfig || changedFiles.length > 3
        ? "medium"
        : "low";

  const affectedModules = deriveModulesFromFiles([
    ...changedFiles,
    ...(impact?.directImporters ?? []).slice(0, 12),
  ]);

  const rawChecks: Omit<PlannedVerificationCheck, "executionOrder" | "parallelGroup">[] = [];
  const skippedNotes: string[] = [];
  const addedKeys = new Set<string>();
  const previousFailures = new Set(input.previousFailureKeys ?? []);

  const tryAddCheck = (spec: {
    checkKey: string;
    category: VerificationCheckCategory;
    name: string;
    command: string;
    args: string[];
    displayCommand?: string;
    required: boolean;
    dependsOn?: string[];
    selectionReason: string;
    expectedOutput: string;
    targetFiles?: string[];
    timeoutMs?: number;
  }) => {
    if (addedKeys.has(spec.checkKey)) return;
    const policy = evaluateCommandPolicy({
      command: spec.command,
      args: spec.args,
      workingDirectory: ".",
    });
    if (!policy.allowed) {
      skippedNotes.push(
        `Skipped "${spec.name}" (${spec.command}): blocked by command security policy (${policy.reason ?? "not allowlisted"}).`
      );
      return;
    }

    const limits = getCommandTimeoutLimits(spec.command, spec.args);
    rawChecks.push({
      checkKey: spec.checkKey,
      category: spec.category,
      name: spec.name,
      command: spec.command,
      args: spec.args,
      displayCommand: spec.displayCommand ?? [spec.command, ...spec.args].join(" "),
      workingDirectory: ".",
      required: spec.required,
      dependsOn: spec.dependsOn ?? [],
      selectionReason: spec.selectionReason,
      expectedOutput: spec.expectedOutput,
      timeoutMs: spec.timeoutMs ?? limits.defaultMs,
      requiresApproval: policy.requiresApproval,
      targetFiles: spec.targetFiles ?? [],
    });
    addedKeys.add(spec.checkKey);
  };

  // 1. TypeScript type checking
  if (hasTsFiles && (touchesCode || touchesConfig || previousFailures.has("typecheck"))) {
    if (scripts.typecheck) {
      const cmd = buildRunScriptCommand(jsPm, "typecheck");
      tryAddCheck({
        checkKey: "typecheck",
        category: "typecheck",
        name: "TypeScript Type Check",
        ...cmd,
        required: true,
        selectionReason:
          changedFiles.length > 0
            ? `TypeScript/code files changed (${changedFiles.slice(0, 3).join(", ")}${changedFiles.length > 3 ? ", …" : ""}); using project "typecheck" script.`
            : "TypeScript project detected; using existing \"typecheck\" script.",
        expectedOutput: "Zero TypeScript compiler diagnostics (exit code 0).",
        targetFiles: changedFiles.filter((f) => /\.tsx?$/i.test(f)),
      });
    } else if (input.hasTsConfig) {
      tryAddCheck({
        checkKey: "typecheck",
        category: "typecheck",
        name: "TypeScript Type Check",
        command: "npx",
        args: ["tsc", "--noEmit"],
        displayCommand: "npx tsc --noEmit",
        required: true,
        selectionReason:
          "tsconfig.json detected without an explicit \"typecheck\" script; running tsc --noEmit.",
        expectedOutput: "Zero TypeScript compiler errors (exit code 0).",
        targetFiles: changedFiles.filter((f) => /\.tsx?$/i.test(f)),
      });
    } else {
      skippedNotes.push(
        "TypeScript type check not added: no \"typecheck\" script or tsconfig.json found."
      );
    }
  }

  // 2. ESLint
  if (hasEslint && (touchesCode || touchesConfig || previousFailures.has("lint"))) {
    if (scripts.lint) {
      const cmd = buildRunScriptCommand(jsPm, "lint");
      tryAddCheck({
        checkKey: "lint",
        category: "lint",
        name: "ESLint Static Analysis",
        ...cmd,
        required: true,
        selectionReason:
          changedFiles.length > 0
            ? `Verifying code quality and lint rules for ${changedFiles.length} changed file(s) using project "lint" script.`
            : "Existing \"lint\" script detected in project manifest.",
        expectedOutput: "No ESLint errors reported (exit code 0).",
        targetFiles: changedFiles.filter((f) => /\.[cm]?[jt]sx?$/i.test(f)),
      });
    } else if (hasJsTsFiles) {
      skippedNotes.push(
        "ESLint config detected, but no \"lint\" script exists in package.json; skipped rather than inventing a script."
      );
    }
  }

  // 3. Targeted / Unit Tests (JS/TS)
  const testScript = scripts.test;
  const hasRealTestScript = hasPackageJson && !isPlaceholderTestScript(testScript);

  if (hasRealTestScript && (!touchesDocsOnly || previousFailures.has("unit_test"))) {
    const cmd = buildRunScriptCommand(jsPm, "test");
    const targetList = Array.from(relatedTestFiles).slice(0, 20);
    const deps: string[] = [];
    if (addedKeys.has("typecheck")) deps.push("typecheck");
    tryAddCheck({
      checkKey: "unit_test",
      category: "unit_test",
      name: "Project Test Suite",
      ...cmd,
      required: true,
      dependsOn: deps,
      selectionReason:
        targetList.length > 0
          ? `Found ${targetList.length} related test file(s) for changed modules; running project "test" script.`
          : touchesSensitive
            ? "Sensitive area modified; running full project test suite."
            : "Project defines an executable \"test\" script.",
      expectedOutput: "All tests pass with exit code 0.",
      targetFiles: targetList,
    });
  } else if (scripts["test:unit"] && !touchesDocsOnly) {
    const cmd = buildRunScriptCommand(jsPm, "test:unit");
    tryAddCheck({
      checkKey: "unit_test",
      category: "unit_test",
      name: "Unit Tests",
      ...cmd,
      required: true,
      dependsOn: addedKeys.has("typecheck") ? ["typecheck"] : [],
      selectionReason: "Project defines \"test:unit\" script.",
      expectedOutput: "All unit tests pass (exit code 0).",
      targetFiles: Array.from(relatedTestFiles).slice(0, 20),
    });
  } else if (hasPackageJson && testScript && isPlaceholderTestScript(testScript)) {
    skippedNotes.push(
      "package.json \"test\" script is a placeholder (no test specified); not scheduled."
    );
  }

  // 4. Integration tests (only if explicitly defined in scripts)
  if (
    scripts["test:integration"] &&
    (riskLevel !== "low" ||
      touchesSensitive ||
      changedFiles.some((f) => /route\.|api\/|controller|service/i.test(f)) ||
      previousFailures.has("integration_test"))
  ) {
    const cmd = buildRunScriptCommand(jsPm, "test:integration");
    const deps: string[] = [];
    if (addedKeys.has("unit_test")) deps.push("unit_test");
    else if (addedKeys.has("typecheck")) deps.push("typecheck");
    tryAddCheck({
      checkKey: "integration_test",
      category: "integration_test",
      name: "Integration Tests",
      ...cmd,
      required: touchesSensitive || riskLevel === "high",
      dependsOn: deps,
      selectionReason: touchesSensitive
        ? "Sensitive/auth/API routes changed; running existing \"test:integration\" script."
        : `Change risk is ${riskLevel}; running existing "test:integration" script.`,
      expectedOutput: "All integration tests pass (exit code 0).",
      targetFiles: Array.from(relatedTestFiles).slice(0, 20),
    });
  }

  // 5. Python pytest
  if (hasPython && (!touchesDocsOnly || previousFailures.has("pytest"))) {
    const pyTargets = changedFiles.filter(
      (f) => TEST_FILE_RE.test(f) && f.endsWith(".py")
    );
    const pyArgs = pyTargets.length > 0 ? ["-m", "pytest", ...pyTargets.slice(0, 10)] : ["-m", "pytest"];
    tryAddCheck({
      checkKey: "pytest",
      category: "unit_test",
      name: "Python Test Suite (pytest)",
      command: "python",
      args: pyArgs,
      displayCommand: `python ${pyArgs.join(" ")}`,
      required: hasAnyTestFiles || Boolean(input.hasPyproject),
      selectionReason:
        pyTargets.length > 0
          ? `Python test file(s) changed (${pyTargets.slice(0, 3).join(", ")}); running targeted pytest.`
          : "Python project detected; running pytest suite.",
      expectedOutput: "All pytest tests pass (exit code 0).",
      targetFiles: pyTargets,
    });
  }

  // 6. Config / Schema Validation (Prisma)
  if (
    hasPrisma &&
    (changedFiles.some((f) => /prisma\/|schema\.prisma/i.test(f)) ||
      previousFailures.has("prisma_validate"))
  ) {
    tryAddCheck({
      checkKey: "config_prisma",
      category: "config",
      name: "Prisma Schema Validation",
      command: "npx",
      args: ["prisma", "validate"],
      displayCommand: "npx prisma validate",
      required: true,
      selectionReason:
        "Prisma schema or migration files modified; validating schema syntax and relations.",
      expectedOutput: "The schema is valid (exit code 0).",
      targetFiles: changedFiles.filter((f) => /prisma/i.test(f)),
    });
  }

  // 7. Build check (when script exists and change warrants it)
  const engineeringRequestsBuild = (input.engineeringPlanRequirements ?? []).some((r) =>
    /\bbuild\b/i.test(r)
  );
  if (
    scripts.build &&
    !touchesDocsOnly &&
    (riskLevel === "high" ||
      touchesConfig ||
      touchesDependencyManifest ||
      engineeringRequestsBuild ||
      previousFailures.has("build") ||
      changedFiles.length === 0)
  ) {
    const cmd = buildRunScriptCommand(jsPm, "build");
    const deps: string[] = [];
    if (addedKeys.has("typecheck")) deps.push("typecheck");
    if (addedKeys.has("lint")) deps.push("lint");
    if (addedKeys.has("unit_test")) deps.push("unit_test");
    tryAddCheck({
      checkKey: "build",
      category: "build",
      name: "Production Build",
      ...cmd,
      required: riskLevel === "high" || touchesConfig || touchesDependencyManifest,
      dependsOn: deps,
      selectionReason: engineeringRequestsBuild
        ? "Engineering plan requires production build verification."
        : touchesConfig || touchesDependencyManifest
          ? "Configuration or dependency manifest modified; verifying production build."
          : riskLevel === "high"
            ? "High-risk change detected; verifying production build succeeds."
            : "Full project verification includes existing \"build\" script.",
      expectedOutput: "Production bundle builds cleanly with exit code 0.",
      targetFiles: changedFiles.slice(0, 20),
    });
  }

  // 8. Project-specific custom checks (only if explicitly configured & allowlisted)
  for (const custom of input.projectVerificationConfig?.customChecks ?? []) {
    const key =
      custom.checkKey ??
      `custom_${custom.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
    tryAddCheck({
      checkKey: key || `custom_${rawChecks.length + 1}`,
      category: custom.category ?? "custom",
      name: custom.name,
      command: custom.command,
      args: custom.args ?? [],
      required: custom.required ?? false,
      dependsOn: custom.dependsOn ?? [],
      selectionReason:
        custom.reason ?? `Configured project-specific verification check "${custom.name}".`,
      expectedOutput: "Exit code 0.",
      timeoutMs: custom.timeoutMs,
    });
  }

  // 9. Honest note if docs-only change
  if (touchesDocsOnly && rawChecks.length === 0) {
    skippedNotes.push(
      "Only documentation files changed; no code verification checks are required."
    );
  } else if (rawChecks.length === 0) {
    skippedNotes.push(
      "No supported verification scripts or test runners were detected for this project configuration."
    );
  }

  const orderedChecks = assignDependencyLayers(rawChecks);

  return {
    runId: input.runId,
    projectId: input.projectId,
    changeSetId: input.changeSetId ?? null,
    packageManager: detectedPm,
    language: input.primaryLanguage ?? null,
    framework: input.framework ?? null,
    affectedFiles: changedFiles,
    affectedModules,
    riskLevel,
    checks: orderedChecks,
    skippedDiscoveryNotes: skippedNotes,
    capability: getAdapterCapability(input.source),
    createdAt: new Date().toISOString(),
  };
}
