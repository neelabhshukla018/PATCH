-- Stage 10.7: Engineering Review & Final Reporting
-- Purely additive, idempotent migration; preserves all existing data.

DO $$ BEGIN
  CREATE TYPE "EngineeringReadinessStatus" AS ENUM (
    'READY',
    'READY_WITH_LIMITATIONS',
    'NEEDS_ATTENTION',
    'BLOCKED',
    'INCOMPLETE'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "engineering_reports" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "change_set_id" UUID,
  "execution_id" UUID,
  "plan_id" UUID,
  "verification_run_id" UUID,
  "recovery_run_id" UUID,
  "operation_type" TEXT NOT NULL DEFAULT 'project',
  "scope_key" TEXT NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Engineering Review Report',
  "summary_text" TEXT NOT NULL DEFAULT '',
  "readiness_status" "EngineeringReadinessStatus" NOT NULL DEFAULT 'INCOMPLETE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "is_stale" BOOLEAN NOT NULL DEFAULT false,
  "stale_reason" TEXT,
  "source_fingerprint" TEXT NOT NULL,
  "idempotency_key" TEXT,
  "summary" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "readiness" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "change_summary" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "review_audit" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "verification_audit" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "recovery_audit" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "security_findings" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "evidence" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "limitations" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "generated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "engineering_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "engineering_reports_idempotency_key_key"
  ON "engineering_reports"("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "engineering_reports_project_id_scope_key_version_key"
  ON "engineering_reports"("project_id", "scope_key", "version");
CREATE INDEX IF NOT EXISTS "engineering_reports_user_id_project_id_created_at_idx"
  ON "engineering_reports"("user_id", "project_id", "created_at");
CREATE INDEX IF NOT EXISTS "engineering_reports_project_id_scope_key_created_at_idx"
  ON "engineering_reports"("project_id", "scope_key", "created_at");
CREATE INDEX IF NOT EXISTS "engineering_reports_project_id_readiness_status_idx"
  ON "engineering_reports"("project_id", "readiness_status");
CREATE INDEX IF NOT EXISTS "engineering_reports_change_set_id_idx"
  ON "engineering_reports"("change_set_id");
CREATE INDEX IF NOT EXISTS "engineering_reports_execution_id_idx"
  ON "engineering_reports"("execution_id");
CREATE INDEX IF NOT EXISTS "engineering_reports_plan_id_idx"
  ON "engineering_reports"("plan_id");
CREATE INDEX IF NOT EXISTS "engineering_reports_verification_run_id_idx"
  ON "engineering_reports"("verification_run_id");
CREATE INDEX IF NOT EXISTS "engineering_reports_recovery_run_id_idx"
  ON "engineering_reports"("recovery_run_id");

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_execution_id_fkey"
    FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_verification_run_id_fkey"
    FOREIGN KEY ("verification_run_id") REFERENCES "verification_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "engineering_reports"
    ADD CONSTRAINT "engineering_reports_recovery_run_id_fkey"
    FOREIGN KEY ("recovery_run_id") REFERENCES "recovery_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
