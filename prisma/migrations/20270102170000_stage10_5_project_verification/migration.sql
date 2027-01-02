-- Stage 10.5: Project-Wide Verification
-- Purely additive, idempotent migration; preserves all existing data.

DO $$ BEGIN
  CREATE TYPE "VerificationRunStatus" AS ENUM (
    'PENDING',
    'PLANNING',
    'READY',
    'RUNNING',
    'PARTIALLY_PASSED',
    'PASSED',
    'FAILED',
    'CANCELLED',
    'TIMED_OUT',
    'BLOCKED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "VerificationCheckCategory" AS ENUM (
    'TYPECHECK',
    'LINT',
    'UNIT_TEST',
    'INTEGRATION_TEST',
    'BUILD',
    'SECURITY',
    'DEPENDENCY',
    'CONFIG',
    'CUSTOM'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "VerificationCheckStatus" AS ENUM (
    'PENDING',
    'READY',
    'RUNNING',
    'PASSED',
    'FAILED',
    'SKIPPED',
    'CANCELLED',
    'TIMED_OUT',
    'NOT_AVAILABLE',
    'BLOCKED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "verification_runs" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "change_set_id" UUID,
  "source" "ProjectSource" NOT NULL,
  "title" TEXT NOT NULL DEFAULT 'Project Verification',
  "status" "VerificationRunStatus" NOT NULL DEFAULT 'PENDING',
  "idempotency_key" TEXT,
  "max_concurrency" INTEGER NOT NULL DEFAULT 2,
  "affected_files" JSONB NOT NULL DEFAULT '[]',
  "affected_modules" JSONB NOT NULL DEFAULT '[]',
  "baseline_run_id" UUID,
  "baseline_status" TEXT NOT NULL DEFAULT 'missing',
  "baseline_source" TEXT,
  "baseline_recorded_at" TIMESTAMPTZ,
  "plan" JSONB NOT NULL DEFAULT '{}',
  "summary" JSONB,
  "report" JSONB,
  "error_code" TEXT,
  "error_message" TEXT,
  "duration_ms" INTEGER,
  "started_at" TIMESTAMPTZ,
  "cancelled_at" TIMESTAMPTZ,
  "cancelled_by_user_id" UUID,
  "completed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "verification_runs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "verification_runs_idempotency_key_key"
  ON "verification_runs"("idempotency_key");
CREATE INDEX IF NOT EXISTS "verification_runs_user_id_project_id_created_at_idx"
  ON "verification_runs"("user_id", "project_id", "created_at");
CREATE INDEX IF NOT EXISTS "verification_runs_project_id_status_idx"
  ON "verification_runs"("project_id", "status");
CREATE INDEX IF NOT EXISTS "verification_runs_change_set_id_created_at_idx"
  ON "verification_runs"("change_set_id", "created_at");
CREATE INDEX IF NOT EXISTS "verification_runs_baseline_run_id_idx"
  ON "verification_runs"("baseline_run_id");

DO $$ BEGIN
  ALTER TABLE "verification_runs"
    ADD CONSTRAINT "verification_runs_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "verification_runs"
    ADD CONSTRAINT "verification_runs_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "verification_runs"
    ADD CONSTRAINT "verification_runs_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "verification_check_results" (
  "id" UUID NOT NULL,
  "run_id" UUID NOT NULL,
  "check_key" TEXT NOT NULL,
  "command_execution_id" UUID,
  "category" "VerificationCheckCategory" NOT NULL,
  "name" TEXT NOT NULL,
  "command" TEXT NOT NULL,
  "args" JSONB NOT NULL DEFAULT '[]',
  "display_command" TEXT NOT NULL,
  "working_directory" TEXT NOT NULL DEFAULT '.',
  "required" BOOLEAN NOT NULL DEFAULT true,
  "execution_order" INTEGER NOT NULL DEFAULT 0,
  "parallel_group" INTEGER NOT NULL DEFAULT 0,
  "depends_on" JSONB NOT NULL DEFAULT '[]',
  "selection_reason" TEXT NOT NULL,
  "expected_output" TEXT NOT NULL DEFAULT '',
  "timeout_ms" INTEGER NOT NULL,
  "status" "VerificationCheckStatus" NOT NULL DEFAULT 'PENDING',
  "exit_code" INTEGER,
  "stdout" TEXT NOT NULL DEFAULT '',
  "stderr" TEXT NOT NULL DEFAULT '',
  "stdout_truncated" BOOLEAN NOT NULL DEFAULT false,
  "stderr_truncated" BOOLEAN NOT NULL DEFAULT false,
  "duration_ms" INTEGER,
  "timed_out" BOOLEAN NOT NULL DEFAULT false,
  "cancelled" BOOLEAN NOT NULL DEFAULT false,
  "failure_analysis" JSONB,
  "summary" TEXT,
  "error_message" TEXT,
  "started_at" TIMESTAMPTZ,
  "completed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "verification_check_results_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "verification_check_results_run_id_check_key_key"
  ON "verification_check_results"("run_id", "check_key");
CREATE INDEX IF NOT EXISTS "verification_check_results_run_id_execution_order_idx"
  ON "verification_check_results"("run_id", "execution_order");
CREATE INDEX IF NOT EXISTS "verification_check_results_run_id_status_idx"
  ON "verification_check_results"("run_id", "status");
CREATE INDEX IF NOT EXISTS "verification_check_results_command_execution_id_idx"
  ON "verification_check_results"("command_execution_id");

DO $$ BEGIN
  ALTER TABLE "verification_check_results"
    ADD CONSTRAINT "verification_check_results_run_id_fkey"
    FOREIGN KEY ("run_id") REFERENCES "verification_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
