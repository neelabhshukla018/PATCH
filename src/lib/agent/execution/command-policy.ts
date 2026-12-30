import { validateRelativeProjectPath } from "@/lib/agent/tools/security/path-validator";
import { isBlockedSensitivePath } from "@/lib/agent/tools/security/file-security";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_COMMAND_TIMEOUT_MS,
  MIN_COMMAND_TIMEOUT_MS,
  getInstallTimeoutLimits,
  isDependencyInstallCommand,
  type CommandPolicyDecision,
  type CommandRiskLevel,
  type ExecutionCommandSpec,
} from "@/lib/agent/execution/execution-types";

/**
 * Executables that are strictly blocked regardless of arguments.
 * Covers shells, privilege escalation, destructive OS tools, network utilities,
 * credential/env dumpers, and process control commands.
 */
const BLOCKED_EXECUTABLES = new Set([
  // Shells & script hosts (prevent arbitrary chaining / bypass)
  "sh",
  "bash",
  "zsh",
  "fish",
  "csh",
  "ksh",
  "dash",
  "cmd",
  "cmd.exe",
  "powershell",
  "powershell.exe",
  "pwsh",
  "pwsh.exe",
  "wscript",
  "cscript",
  "mshta",
  "rundll32",
  "regsvr32",
  // Privilege escalation
  "sudo",
  "su",
  "doas",
  "runas",
  "pkexec",
  // Destructive filesystem & disk operations
  "rm",
  "rmdir",
  "del",
  "erase",
  "rd",
  "mkfs",
  "fdisk",
  "parted",
  "diskpart",
  "format",
  "dd",
  "shred",
  "wipe",
  // Permissions / ownership
  "chmod",
  "chown",
  "chgrp",
  "icacls",
  "cacls",
  "takeown",
  // Network & remote execution
  "curl",
  "wget",
  "iwr",
  "irm",
  "invoke-webrequest",
  "invoke-restmethod",
  "nc",
  "netcat",
  "ncat",
  "socat",
  "ssh",
  "scp",
  "sftp",
  "rsync",
  "telnet",
  "ftp",
  "ping",
  "nmap",
  // Credential / env / system info extraction
  "env",
  "printenv",
  "set",
  "export",
  "reg",
  "whoami",
  "id",
  "cat",
  "type",
  "more",
  "less",
  "head",
  "tail",
  "findstr",
  "grep",
  // Process / system control
  "kill",
  "killall",
  "pkill",
  "taskkill",
  "shutdown",
  "reboot",
  "halt",
  "poweroff",
  "sc",
  "systemctl",
  "service",
]);

/**
 * Permitted executable names (base names without path).
 * Commands NOT in this set are rejected rather than silently executed.
 */
export const PERMITTED_EXECUTABLES = [
  "node",
  "npm",
  "pnpm",
  "yarn",
  "npx",
  "git",
  "python",
  "python3",
  "pytest",
  "tsc",
  "eslint",
] as const;

const PERMITTED_EXECUTABLE_SET = new Set<string>(PERMITTED_EXECUTABLES);

/**
 * Characters and sequences that could enable shell injection, command chaining,
 * redirection, subshell expansion, or null-byte smuggling.
 */
const SHELL_META_REGEX = /[;&|`$<>()\r\n\0]/;

/**
 * Sensitive argument patterns that attempt to reference secrets or OS paths.
 */
const SENSITIVE_ARG_PATTERNS: RegExp[] = [
  /(^|[\\/])\.\.([\\/]|$)/, // parent directory traversal
  /^[a-zA-Z]:[\\/]/, // Windows drive absolute path
  /^\\\\/, // UNC path
  /(^|\s)\/(etc|proc|sys|dev|var|usr|root|home|windows|system32)\b/i,
  /(^|[\\/])\.env(\.|$)/i,
  /(^|[\\/])\.ssh([\\/]|$)/i,
  /(^|[\\/])\.aws([\\/]|$)/i,
  /(^|[\\/])id_(rsa|ed25519|ecdsa)/i,
  /\.(pem|key|pfx|p12|crt)$/i,
  /\b(DATABASE_URL|BETTER_AUTH_SECRET|GEMINI_API_KEY|GITHUB_APP_PRIVATE_KEY|GITHUB_CLIENT_SECRET|GOOGLE_CLIENT_SECRET|RESEND_API_KEY)\b/i,
];

const BLOCKED_NODE_FLAGS = new Set([
  "-e",
  "--eval",
  "-p",
  "--print",
  "-r",
  "--require",
  "--import",
  "--loader",
  "--experimental-loader",
  "--inspect",
  "--inspect-brk",
]);

const BLOCKED_PYTHON_FLAGS = new Set(["-c"]);

const ALLOWED_GIT_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "branch",
  "rev-parse",
  "show",
  "ls-files",
]);

const BLOCKED_GIT_SUBCOMMANDS = new Set([
  "push",
  "commit",
  "add",
  "rm",
  "mv",
  "reset",
  "rebase",
  "merge",
  "cherry-pick",
  "revert",
  "checkout",
  "switch",
  "restore",
  "clean",
  "stash",
  "tag",
  "remote",
  "config",
  "fetch",
  "pull",
  "clone",
  "init",
  "submodule",
]);

const SAFE_SCRIPT_NAME_REGEX = /^[a-zA-Z0-9:._-]+$/;

const BLOCKED_SCRIPT_NAMES = new Set([
  "dev",
  "start",
  "serve",
  "watch",
  "preview",
  "deploy",
  "publish",
  "release",
]);

/**
 * Normalizes and validates a relative working directory inside the sandbox.
 */
export function validateExecutionWorkingDirectory(rawDir?: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const trimmed = (rawDir ?? ".").trim();
  if (!trimmed || trimmed === "." || trimmed === "./") {
    return { valid: true, normalized: "." };
  }

  const check = validateRelativeProjectPath(trimmed);
  if (!check.valid || !check.normalizedPath) {
    return {
      valid: false,
      normalized: ".",
      reason: check.error ?? "Working directory must stay inside the project workspace.",
    };
  }

  if (isBlockedSensitivePath(check.normalizedPath)) {
    return {
      valid: false,
      normalized: ".",
      reason: `Working directory "${check.normalizedPath}" is restricted by security policy.`,
    };
  }

  return { valid: true, normalized: check.normalizedPath };
}

/**
 * Formats a safe display string for execution logs without shell evaluation.
 */
export function formatDisplayCommand(command: string, args: string[]): string {
  const safeArgs = args.map((arg) =>
    /[\s"']/.test(arg) ? JSON.stringify(arg) : arg
  );
  return [command, ...safeArgs].join(" ").trim();
}

/**
 * Removes obvious command-injection risk from an executable name.
 * Rejects paths containing slashes or drive letters so callers cannot run arbitrary binaries.
 */
function normalizeExecutable(rawCommand: string): {
  ok: boolean;
  value: string;
  reason?: string;
} {
  const trimmed = rawCommand.trim();
  if (!trimmed) {
    return { ok: false, value: "", reason: "Executable name cannot be empty." };
  }
  if (SHELL_META_REGEX.test(trimmed)) {
    return {
      ok: false,
      value: trimmed,
      reason: "Shell metacharacters and command chaining are not permitted.",
    };
  }
  if (/[\\/]/.test(trimmed) || trimmed.includes(":")) {
    return {
      ok: false,
      value: trimmed,
      reason: "Executable paths are blocked. Specify a permitted command name only.",
    };
  }
  return { ok: true, value: trimmed.toLowerCase() };
}

function validateArgsSafety(args: string[]): {
  ok: boolean;
  reason?: string;
} {
  if (args.length > 20) {
    return { ok: false, reason: "Too many arguments (maximum 20)." };
  }
  for (const arg of args) {
    if (typeof arg !== "string") {
      return { ok: false, reason: "All command arguments must be strings." };
    }
    if (arg.length > 256) {
      return { ok: false, reason: "Argument exceeds maximum length (256 chars)." };
    }
    if (SHELL_META_REGEX.test(arg)) {
      return {
        ok: false,
        reason: `Argument "${arg}" contains disallowed shell metacharacters or control characters.`,
      };
    }
    for (const pattern of SENSITIVE_ARG_PATTERNS) {
      if (pattern.test(arg)) {
        return {
          ok: false,
          reason: `Argument "${arg}" targets a restricted path or sensitive resource.`,
        };
      }
    }
  }
  return { ok: true };
}

function classifyCommand(
  executable: string,
  args: string[]
): {
  allowed: boolean;
  riskLevel: CommandRiskLevel;
  requiresApproval: boolean;
  reason?: string;
} {
  const first = (args[0] ?? "").toLowerCase();
  const second = (args[1] ?? "").toLowerCase();

  if (executable === "node") {
    if (args.some((a) => BLOCKED_NODE_FLAGS.has(a.toLowerCase().split("=")[0]))) {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason: "Inline Node.js code evaluation or loader flags are blocked.",
      };
    }
    if (args.length === 1 && (first === "--version" || first === "-v")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (args.length === 1 && first === "--check") {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason: "Missing target file for node --check.",
      };
    }
    if (first === "--check" && args.length === 2) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      reason: "Only `node --version` and `node --check <file>` are permitted.",
    };
  }

  if (executable === "npm" || executable === "pnpm" || executable === "yarn") {
    if (args.length === 1 && (first === "--version" || first === "-v")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (first === "ls" || first === "list" || first === "outdated") {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (first === "test" || first === "t") {
      return { allowed: true, riskLevel: "mutating", requiresApproval: true };
    }
    if (first === "run" || first === "run-script") {
      if (!second || !SAFE_SCRIPT_NAME_REGEX.test(second)) {
        return {
          allowed: false,
          riskLevel: "dangerous",
          requiresApproval: false,
          reason: "Specify a valid package.json script name.",
        };
      }
      if (BLOCKED_SCRIPT_NAMES.has(second)) {
        return {
          allowed: false,
          riskLevel: "dangerous",
          requiresApproval: false,
          reason: `Long-running or deployment script "${second}" is blocked in isolated command execution.`,
        };
      }
      return { allowed: true, riskLevel: "mutating", requiresApproval: true };
    }
    if (first === "install" || first === "i" || first === "ci") {
      // Allow ONLY bare `npm install` / `npm ci` (no arbitrary package names or flags)
      // strictly for installing declared manifest dependencies with explicit approval.
      // The execution service enforces `--ignore-scripts --no-audit --no-fund`.
      if (executable === "npm" && args.length === 1) {
        return { allowed: true, riskLevel: "mutating", requiresApproval: true };
      }
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason:
          executable === "npm"
            ? "Installing arbitrary packages or custom install flags is blocked. Only bare `npm install` or `npm ci` for declared dependencies is permitted (with approval and --ignore-scripts)."
            : `Package installation via ${executable} is not currently supported. Only bare npm install/ci is permitted.`,
      };
    }
    if (first === "add") {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason:
          "Adding arbitrary packages is disabled inside the isolated workspace.",
      };
    }
    if (first === "exec" || first === "dlx") {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason: "Arbitrary remote package execution (`exec`/`dlx`) is blocked.",
      };
    }
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      reason: `Unsupported ${executable} subcommand "${first || "(none)"}".`,
    };
  }

  if (executable === "npx") {
    if (first === "prisma" && second === "validate") {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (first === "prisma" && second === "generate") {
      return { allowed: true, riskLevel: "mutating", requiresApproval: true };
    }
    if (first === "tsc" && args.includes("--noEmit")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (
      first === "eslint" ||
      first === "vitest" ||
      first === "jest" ||
      first === "tsc"
    ) {
      return { allowed: true, riskLevel: "mutating", requiresApproval: true };
    }
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      reason:
        "Only approved local tools (`prisma validate/generate`, `tsc`, `eslint`, `vitest`, `jest`) are permitted via npx.",
    };
  }

  if (executable === "git") {
    if (args.length === 1 && (first === "--version" || first === "-v")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (BLOCKED_GIT_SUBCOMMANDS.has(first)) {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason: `Git write/remote subcommand "${first}" is blocked. Git access is read-only.`,
      };
    }
    if (ALLOWED_GIT_SUBCOMMANDS.has(first)) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      reason: `Git subcommand "${first || "(none)"}" is not permitted.`,
    };
  }

  if (executable === "python" || executable === "python3") {
    if (args.some((a) => BLOCKED_PYTHON_FLAGS.has(a.toLowerCase()))) {
      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason: "Inline Python evaluation (`-c`) is blocked.",
      };
    }
    if (args.length === 1 && (first === "--version" || first === "-V".toLowerCase())) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    if (first === "-m" && (second === "pytest" || second === "unittest")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    // Allow ONLY tightly scoped manifest-based pip installations into PATCH's isolated venv:
    //   - python -m pip install -e .[dev]
    //   - python -m pip install -e .
    //   - python -m pip install .
    //   - python -m pip install -r requirements.txt
    if (
      first === "-m" &&
      second === "pip" &&
      (args[2] ?? "").toLowerCase() === "install"
    ) {
      const rest = args.slice(3);
      const isEditableWithExtras =
        rest.length === 2 &&
        rest[0] === "-e" &&
        (rest[1] === "." || /^\.\[[a-zA-Z0-9_,-]+\]$/.test(rest[1]));
      const isProjectInstall =
        rest.length === 1 &&
        (rest[0] === "." || /^\.\[[a-zA-Z0-9_,-]+\]$/.test(rest[0]));
      const isRequirementsInstall =
        rest.length === 2 &&
        rest[0] === "-r" &&
        rest[1].toLowerCase() === "requirements.txt";

      if (isEditableWithExtras || isProjectInstall || isRequirementsInstall) {
        return { allowed: true, riskLevel: "mutating", requiresApproval: true };
      }

      return {
        allowed: false,
        riskLevel: "dangerous",
        requiresApproval: false,
        reason:
          'Installing arbitrary Python packages or custom pip flags is blocked. Only `python -m pip install -e ".[dev]"`, `python -m pip install -e .`, `python -m pip install .`, or `python -m pip install -r requirements.txt` are permitted (with approval, inside an isolated venv).',
      };
    }
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      reason:
        'Only `python --version`, `python -m pytest`, `python -m unittest`, and approved manifest installs (`python -m pip install -e ".[dev]"` / `-r requirements.txt`) are permitted.',
    };
  }

  if (executable === "pytest") {
    return { allowed: true, riskLevel: "read_only", requiresApproval: false };
  }

  if (executable === "tsc") {
    if (args.includes("--noEmit")) {
      return { allowed: true, riskLevel: "read_only", requiresApproval: false };
    }
    return { allowed: true, riskLevel: "mutating", requiresApproval: true };
  }

  if (executable === "eslint") {
    if (args.includes("--fix")) {
      return { allowed: true, riskLevel: "mutating", requiresApproval: true };
    }
    return { allowed: true, riskLevel: "read_only", requiresApproval: false };
  }

  return {
    allowed: false,
    riskLevel: "dangerous",
    requiresApproval: false,
    reason: `Executable "${executable}" is not in the permitted command policy.`,
  };
}

/**
 * Centralized server-side command validation policy.
 * Never trusts client-provided `approved: true` flags.
 */
export function evaluateCommandPolicy(
  spec: ExecutionCommandSpec
): CommandPolicyDecision {
  const isInstall = isDependencyInstallCommand(spec.command, spec.args ?? []);
  const installLimits = isInstall ? getInstallTimeoutLimits() : null;
  const defaultTimeout = installLimits
    ? installLimits.defaultMs
    : DEFAULT_COMMAND_TIMEOUT_MS;
  const maxTimeout = installLimits
    ? installLimits.maxMs
    : MAX_COMMAND_TIMEOUT_MS;
  const timeoutMs = Math.min(
    Math.max(spec.timeoutMs ?? defaultTimeout, MIN_COMMAND_TIMEOUT_MS),
    maxTimeout
  );

  const cwdCheck = validateExecutionWorkingDirectory(spec.workingDirectory);
  if (!cwdCheck.valid) {
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      normalizedCommand: spec.command.trim(),
      normalizedArgs: spec.args ?? [],
      displayCommand: formatDisplayCommand(spec.command.trim(), spec.args ?? []),
      normalizedWorkingDirectory: ".",
      timeoutMs,
      code: "INVALID_WORKING_DIRECTORY",
      reason: cwdCheck.reason,
    };
  }

  const exeCheck = normalizeExecutable(spec.command);
  if (!exeCheck.ok) {
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      normalizedCommand: exeCheck.value,
      normalizedArgs: spec.args ?? [],
      displayCommand: formatDisplayCommand(exeCheck.value, spec.args ?? []),
      normalizedWorkingDirectory: cwdCheck.normalized,
      timeoutMs,
      code: "COMMAND_BLOCKED",
      reason: exeCheck.reason,
    };
  }

  const executable = exeCheck.value;
  const rawArgs = (spec.args ?? []).map((a) => a.trim());
  const displayCommand = formatDisplayCommand(executable, rawArgs);

  if (BLOCKED_EXECUTABLES.has(executable)) {
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      normalizedCommand: executable,
      normalizedArgs: rawArgs,
      displayCommand,
      normalizedWorkingDirectory: cwdCheck.normalized,
      timeoutMs,
      code: "COMMAND_BLOCKED",
      reason: `Executable "${executable}" is explicitly blocked by PATCH security policy.`,
    };
  }

  if (!PERMITTED_EXECUTABLE_SET.has(executable)) {
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      normalizedCommand: executable,
      normalizedArgs: rawArgs,
      displayCommand,
      normalizedWorkingDirectory: cwdCheck.normalized,
      timeoutMs,
      code: "COMMAND_BLOCKED",
      reason: `Executable "${executable}" is not allowed. Permitted commands: ${PERMITTED_EXECUTABLES.join(", ")}.`,
    };
  }

  const argsCheck = validateArgsSafety(rawArgs);
  if (!argsCheck.ok) {
    return {
      allowed: false,
      riskLevel: "dangerous",
      requiresApproval: false,
      normalizedCommand: executable,
      normalizedArgs: rawArgs,
      displayCommand,
      normalizedWorkingDirectory: cwdCheck.normalized,
      timeoutMs,
      code: "COMMAND_BLOCKED",
      reason: argsCheck.reason,
    };
  }

  const classification = classifyCommand(executable, rawArgs);
  if (!classification.allowed) {
    return {
      allowed: false,
      riskLevel: classification.riskLevel,
      requiresApproval: false,
      normalizedCommand: executable,
      normalizedArgs: rawArgs,
      displayCommand,
      normalizedWorkingDirectory: cwdCheck.normalized,
      timeoutMs,
      code: "COMMAND_BLOCKED",
      reason: classification.reason,
    };
  }

  return {
    allowed: true,
    riskLevel: classification.riskLevel,
    requiresApproval: classification.requiresApproval,
    normalizedCommand: executable,
    normalizedArgs: rawArgs,
    displayCommand,
    normalizedWorkingDirectory: cwdCheck.normalized,
    timeoutMs,
  };
}

/**
 * Builds a minimal, scrubbed environment for child process execution.
 * NEVER exposes application secrets (DATABASE_URL, BETTER_AUTH_SECRET, API keys, OAuth tokens, etc.).
 */
export function buildSanitizedEnvironment(
  workspaceRoot: string,
  options?: { pythonVenvDir?: string | null; platform?: NodeJS.Platform }
): NodeJS.ProcessEnv {
  const platform = options?.platform ?? process.platform;
  const safeEnv: NodeJS.ProcessEnv = {
    NO_COLOR: "1",
    FORCE_COLOR: "0",
    CI: "true",
    NODE_ENV: "test",
    HOME: workspaceRoot,
    USERPROFILE: workspaceRoot,
    TMP: workspaceRoot,
    TEMP: workspaceRoot,
    PYTHONDONTWRITEBYTECODE: "1",
    PYTHONNOUSERSITE: "1",
    PIP_DISABLE_PIP_VERSION_CHECK: "1",
  };

  if (process.env.PATH) safeEnv.PATH = process.env.PATH;
  if (process.env.Path) safeEnv.Path = process.env.Path;
  if (process.env.PATHEXT) safeEnv.PATHEXT = process.env.PATHEXT;
  if (process.env.SYSTEMROOT) safeEnv.SYSTEMROOT = process.env.SYSTEMROOT;
  if (process.env.SystemRoot) safeEnv.SystemRoot = process.env.SystemRoot;
  if (process.env.COMSPEC) safeEnv.COMSPEC = process.env.COMSPEC;
  if (process.env.LANG) safeEnv.LANG = process.env.LANG;

  if (options?.pythonVenvDir) {
    const venvScripts =
      platform === "win32"
        ? `${options.pythonVenvDir}\\Scripts`
        : `${options.pythonVenvDir}/bin`;
    const separator = platform === "win32" ? ";" : ":";
    safeEnv.VIRTUAL_ENV = options.pythonVenvDir;
    const currentPath = safeEnv.PATH ?? safeEnv.Path ?? "";
    const nextPath = currentPath ? `${venvScripts}${separator}${currentPath}` : venvScripts;
    safeEnv.PATH = nextPath;
    if (platform === "win32") {
      safeEnv.Path = nextPath;
    }
  }

  return safeEnv;
}

const SECRET_ENV_KEYS = [
  "DATABASE_URL",
  "DIRECT_URL",
  "BETTER_AUTH_SECRET",
  "GEMINI_API_KEY",
  "GOOGLE_CLIENT_SECRET",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_WEBHOOK_SECRET",
  "RESEND_API_KEY",
];

/**
 * Redacts known secret values or common secret token patterns from command output
 * before streaming to clients or persisting in the database.
 */
export function scrubSecretsFromOutput(text: string): string {
  if (!text) return text;
  let scrubbed = text;

  for (const key of SECRET_ENV_KEYS) {
    const val = process.env[key];
    if (val && val.length >= 8 && scrubbed.includes(val)) {
      scrubbed = scrubbed.split(val).join(`[REDACTED:${key}]`);
    }
  }

  // Generic credential patterns
  scrubbed = scrubbed.replace(
    /\b(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi,
    "$1[REDACTED]$2"
  );
  scrubbed = scrubbed.replace(
    /\b(ghp|gho|ghu|ghs|ghr|AIza|sk|re)_[A-Za-z0-9_-]{16,}\b/g,
    "[REDACTED_TOKEN]"
  );

  return scrubbed;
}

/**
 * Safe command-line tokenizer for the Workspace Terminal UI.
 * Splits a simple command string into `[executable, ...args]` without shell evaluation.
 * Rejects unclosed quotes and shell metacharacters.
 */
export function parseStructuredCommandInput(input: string): {
  ok: boolean;
  command: string;
  args: string[];
  error?: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, command: "", args: [], error: "Enter a command." };
  }
  if (SHELL_META_REGEX.test(trimmed)) {
    return {
      ok: false,
      command: "",
      args: [],
      error: "Shell chaining, pipes, redirects, and subshells are blocked.",
    };
  }

  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }

  if (quote) {
    return { ok: false, command: "", args: [], error: "Unclosed quote in command." };
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  if (tokens.length === 0) {
    return { ok: false, command: "", args: [], error: "Enter a command." };
  }

  return {
    ok: true,
    command: tokens[0],
    args: tokens.slice(1),
  };
}
