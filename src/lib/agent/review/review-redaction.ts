import { redactRecoverySecrets } from "@/lib/agent/recovery/recovery-conflicts";

const EXTRA_SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(mysql:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(mongodb(?:\+srv)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(redis:\/\/[^:\s]*:)[^@\s]+(@)/gi, "$1[REDACTED]$2"],
  [/(xox[baprs]-[A-Za-z0-9-]{10,})/g, "[REDACTED_TOKEN]"],
  [/(AKIA[0-9A-Z]{16})/g, "[REDACTED_AWS_KEY]"],
  [/(npm_[A-Za-z0-9]{20,})/g, "[REDACTED_NPM_TOKEN]"],
  [/(re_[A-Za-z0-9_]{20,})/g, "[REDACTED_API_KEY]"],
  [/(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, "[REDACTED_JWT]"],
  [/(?:^|\n)([A-Z][A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|DATABASE_URL|DIRECT_URL|AUTH_SECRET)\s*=\s*)[^\r\n]*/g, "\n$1[REDACTED]"],
];

export function redactReviewText(input: string): string {
  if (!input) return "";
  let out = redactRecoverySecrets(input);
  for (const [pattern, replacement] of EXTRA_SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out.trimStart();
}

const SENSITIVE_KEY_RE = /^(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|private[_-]?key|database_url|direct_url|env|environment|credentials|authorization|cookie|set-cookie)$/i;

export function redactReviewValue<T>(value: T, depth = 0): T {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === "string") {
    return redactReviewText(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactReviewValue(item, depth + 1)) as T;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactReviewValue(v, depth + 1);
      }
    }
    return out as T;
  }
  return value;
}

export function isSensitiveReviewPath(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, "/").toLowerCase();
  const base = norm.split("/").pop() ?? norm;
  if (
    base === ".env" ||
    (base.startsWith(".env.") && !base.endsWith(".example") && !base.endsWith(".sample")) ||
    base.endsWith(".pem") ||
    base.endsWith(".key") ||
    base.endsWith(".p12") ||
    base.endsWith(".pfx") ||
    base === "id_rsa" ||
    base === "id_ed25519" ||
    base === "credentials.json" ||
    base === "secrets.json"
  ) {
    return true;
  }
  if (
    /(?:^|\/)(?:auth|security|permissions?|rbac|middleware|prisma\/schema\.prisma|prisma\/migrations)(?:\/|$)/.test(
      norm
    )
  ) {
    return true;
  }
  return false;
}
