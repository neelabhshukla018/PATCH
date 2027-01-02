export interface StagingDbMeta {
  host: string;
  normalizedHost: string;
  database: string;
  sslMode: string | null;
  pooled: boolean;
}

export interface StagingSafetyEvaluation {
  allowed: boolean;
  mutationsEnabled: boolean;
  hasStagingDatabaseUrl: boolean;
  hasStagingDirectUrl: boolean;
  stagingDatabaseDistinctFromPrimary: boolean;
  stagingDatabaseDistinctFromProduction: boolean;
  runtimeDatabaseIsStaging: boolean;
  stagingDatabaseIdentified: boolean;
  hasSessionCookie: boolean;
  namespace: string | null;
  baseOrigin: string | null;
  authOrigin: string | null;
  originsMatch: boolean;
  reasons: string[];
}

export function parseSafeOrigin(rawUrl?: string | null): string | null;
export function normalizeDbHost(host?: string | null): string;
export function extractSafeDbMeta(rawUrl?: string | null): StagingDbMeta | null;
export function evaluateStagingSafety(env?: NodeJS.ProcessEnv): StagingSafetyEvaluation;
export function assertStagingSafe(env?: NodeJS.ProcessEnv): StagingSafetyEvaluation;
