/**
 * Strict, fail-closed safety guard for live staging mutation tests.
 *
 * Never prints secret values, cookies, tokens, or full database URLs.
 */

const DEFAULT_PROTECTED_PRODUCTION_HOSTS = Object.freeze([
  "ep-dawn-lab-bkyk6ela.c-2.ap-southeast-2.aws.neon.tech",
]);

export function parseSafeOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    return new URL(rawUrl).origin;
  } catch {
    return null;
  }
}

export function normalizeDbHost(host) {
  if (!host || typeof host !== "string") return "";
  const lower = host.trim().toLowerCase();
  const parts = lower.split(".");
  if (parts[0]) {
    parts[0] = parts[0].replace(/-pooler$/, "");
  }
  return parts.join(".");
}

export function extractSafeDbMeta(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  try {
    const u = new URL(rawUrl);
    return {
      host: u.hostname,
      normalizedHost: normalizeDbHost(u.hostname),
      database: u.pathname.replace(/^\//, "") || "",
      sslMode: u.searchParams.get("sslmode") || null,
      pooled: u.hostname.includes("-pooler"),
    };
  } catch {
    return null;
  }
}

function isSameDatabaseTarget(metaA, metaB) {
  if (!metaA || !metaB) return false;
  return Boolean(
    metaA.normalizedHost &&
      metaB.normalizedHost &&
      metaA.normalizedHost === metaB.normalizedHost &&
      metaA.database === metaB.database
  );
}

function collectProtectedProductionTargets(env) {
  const targets = [];
  let hasExplicitProductionReference = false;

  for (const key of ["PRODUCTION_DATABASE_URL", "PRODUCTION_DIRECT_URL"]) {
    const meta = extractSafeDbMeta(env[key]?.trim() || "");
    if (meta) {
      hasExplicitProductionReference = true;
      targets.push({ hostOnly: false, meta });
    }
  }

  const rawHosts = (env.PROTECTED_PRODUCTION_HOSTS || "")
    .split(",")
    .map((h) => normalizeDbHost(h))
    .filter(Boolean);

  if (rawHosts.length > 0) {
    hasExplicitProductionReference = true;
    for (const host of rawHosts) {
      targets.push({ hostOnly: true, normalizedHost: host });
    }
  }

  for (const host of DEFAULT_PROTECTED_PRODUCTION_HOSTS) {
    targets.push({ hostOnly: true, normalizedHost: normalizeDbHost(host) });
  }

  return { targets, hasExplicitProductionReference };
}

function matchesProtectedProduction(meta, targets) {
  if (!meta) return false;
  return targets.some((target) =>
    target.hostOnly
      ? meta.normalizedHost === target.normalizedHost
      : isSameDatabaseTarget(meta, target.meta)
  );
}

/**
 * Validates that live mutation tests are strictly targeted at an isolated
 * staging environment. Fails closed if any required signal is missing or ambiguous.
 *
 * When the application runtime sets DATABASE_URL to the staging database, this
 * is allowed only if an explicit protected production reference
 * (PRODUCTION_DATABASE_URL, PRODUCTION_DIRECT_URL, or PROTECTED_PRODUCTION_HOSTS)
 * independently confirms that staging does not target production.
 *
 * @param {NodeJS.ProcessEnv} env
 */
export function evaluateStagingSafety(env = process.env) {
  const reasons = [];

  const mutationsEnabled = env.ALLOW_LIVE_STAGING_MUTATIONS === "1";
  if (!mutationsEnabled) {
    reasons.push("ALLOW_LIVE_STAGING_MUTATIONS must be explicitly set to '1'.");
  }

  const stagingDbUrl = env.STAGING_DATABASE_URL?.trim() || "";
  if (!stagingDbUrl) {
    reasons.push("STAGING_DATABASE_URL is missing.");
  }

  const stagingMeta = extractSafeDbMeta(stagingDbUrl);
  const stagingDirectUrl = env.STAGING_DIRECT_URL?.trim() || "";
  const stagingDirectMeta = stagingDirectUrl ? extractSafeDbMeta(stagingDirectUrl) : null;
  const primaryMeta = extractSafeDbMeta(env.DATABASE_URL?.trim() || "");
  const { targets: protectedTargets, hasExplicitProductionReference } =
    collectProtectedProductionTargets(env);

  if (stagingDbUrl && !stagingMeta) {
    reasons.push("STAGING_DATABASE_URL is not a valid URL.");
  }

  if (stagingDirectUrl && !stagingDirectMeta) {
    reasons.push("STAGING_DIRECT_URL is not a valid URL.");
  }

  const stagingMatchesProtectedProduction = matchesProtectedProduction(
    stagingMeta,
    protectedTargets
  );
  if (stagingMatchesProtectedProduction) {
    reasons.push(
      "STAGING_DATABASE_URL targets the protected production database endpoint; refusing to mutate."
    );
  }

  const stagingDirectMatchesProtectedProduction = matchesProtectedProduction(
    stagingDirectMeta,
    protectedTargets
  );
  if (stagingDirectMatchesProtectedProduction) {
    reasons.push(
      "STAGING_DIRECT_URL targets the protected production database endpoint; refusing to mutate."
    );
  }

  if (stagingDirectMeta && stagingDirectMeta.pooled) {
    reasons.push("STAGING_DIRECT_URL must use a direct (non-pooler) connection host.");
  }

  if (stagingMeta && stagingDirectMeta && !isSameDatabaseTarget(stagingMeta, stagingDirectMeta)) {
    reasons.push(
      "STAGING_DIRECT_URL does not target the same database endpoint as STAGING_DATABASE_URL."
    );
  }

  const stagingMatchesPrimary = isSameDatabaseTarget(stagingMeta, primaryMeta);
  const runtimeDatabaseIsStaging =
    Boolean(stagingMeta) &&
    stagingMatchesPrimary &&
    hasExplicitProductionReference &&
    !stagingMatchesProtectedProduction;

  if (stagingMeta && stagingMatchesPrimary && !stagingMatchesProtectedProduction && !hasExplicitProductionReference) {
    reasons.push(
      "STAGING_DATABASE_URL resolves to the exact same host and database as DATABASE_URL without an independent production reference (set PRODUCTION_DATABASE_URL or PROTECTED_PRODUCTION_HOSTS); refusing to mutate."
    );
  }

  const envName = (env.PATCH_ENV || env.DEPLOY_ENV || "").trim().toLowerCase();
  const dbLooksStaging =
    stagingMeta != null &&
    (stagingMeta.database.toLowerCase().includes("staging") ||
      stagingMeta.database.toLowerCase().includes("stage") ||
      stagingMeta.host.toLowerCase().includes("staging") ||
      stagingMeta.host.toLowerCase().includes("stage"));
  const explicitStagingEnv = envName === "staging" || env.PATCH_STAGING_CONFIRMED === "1";

  if (stagingMeta && !dbLooksStaging && !explicitStagingEnv) {
    reasons.push(
      "Target database is not positively identified as staging (set PATCH_ENV=staging or PATCH_STAGING_CONFIRMED=1, or use a staging-named database)."
    );
  }

  const hasSessionCookie = Boolean(env.PLAYWRIGHT_STAGING_SESSION_COOKIE?.trim());
  const namespace = (env.STAGING_TEST_NAMESPACE || "").trim() || null;

  const baseOrigin = parseSafeOrigin(env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3199");
  const authOrigin = parseSafeOrigin(env.BETTER_AUTH_URL || "");
  if (authOrigin && baseOrigin && authOrigin !== baseOrigin) {
    reasons.push(
      `BETTER_AUTH_URL origin (${authOrigin}) does not match PLAYWRIGHT_BASE_URL origin (${baseOrigin}).`
    );
  }

  const stagingDatabaseDistinctFromProduction =
    Boolean(stagingMeta) &&
    !stagingMatchesProtectedProduction &&
    !stagingDirectMatchesProtectedProduction &&
    (!stagingMatchesPrimary || hasExplicitProductionReference);

  return {
    allowed: reasons.length === 0,
    mutationsEnabled,
    hasStagingDatabaseUrl: Boolean(stagingDbUrl),
    hasStagingDirectUrl: Boolean(stagingDirectUrl),
    stagingDatabaseDistinctFromPrimary: Boolean(stagingMeta) && !stagingMatchesPrimary,
    stagingDatabaseDistinctFromProduction,
    runtimeDatabaseIsStaging,
    stagingDatabaseIdentified: dbLooksStaging || explicitStagingEnv,
    hasSessionCookie,
    namespace,
    baseOrigin,
    authOrigin,
    originsMatch: Boolean(baseOrigin && authOrigin && baseOrigin === authOrigin),
    reasons,
  };
}

export function assertStagingSafe(env = process.env) {
  const result = evaluateStagingSafety(env);
  if (!result.allowed) {
    throw new Error(
      `[staging-guard] Refusing live staging mutations (fail-closed):\n- ${result.reasons.join("\n- ")}`
    );
  }
  return result;
}
