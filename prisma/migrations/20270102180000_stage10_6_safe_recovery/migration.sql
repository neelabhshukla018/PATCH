-- Stage 10.6: Safe Recovery & Rollback
-- Purely additive, idempotent migration; preserves all existing data.

DO $$ BEGIN
  CREATE TYPE "RecoveryRunStatus" AS ENUM (
    'PENDING',
    'PLANNING',
    'AWAITING_APPROVAL',
    'APPROVED',
    'RUNNING',
    'PARTIALLY_RECOVERED',
    'RECOVERED',
    'CONFLICT',
    'FAILED',
    'CANCELLED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryItemStatus" AS ENUM (
    'PENDING',
    'PLANNED',
    'READY',
    'RUNNING',
    'RECOVERED',
    'SKIPPED',
    'CONFLICT',
    'FAILED',
    'UNCERTAIN'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryOperationType" AS ENUM (
    'CREATE',
    'UPDATE',
    'DELETE',
    'RENAME',
    'CREATE_DIRECTORY',
    'RENAME_DIRECTORY'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryRiskLevel" AS ENUM (
    'LOW',
    'MEDIUM',
    'HIGH',
    'BLOCKED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryApprovalLevel" AS ENUM (
    'NONE',
    'CONFIRM',
    'EXPLICIT_APPROVAL',
    'BLOCKED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryTargetType" AS ENUM (
    'CHANGE_SET',
    'EXECUTION',
    'VERIFICATION_RUN',
    'FILE_OPERATION'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "RecoveryReason" AS ENUM (
    'FAILED_CHANGE_SET',
    'PARTIAL_CHANGE_SET',
    'FAILED_VERIFICATION',
    'FAILED_EXECUTION',
    'INTERRUPTED_EXECUTION',
    'USER_REQUESTED',
    'CONFLICT_RECOVERY',
    'PROCESS_INTERRUPTION'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "recovery_runs" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "source" "ProjectSource" NOT NULL,
  "target_type" "RecoveryTargetType" NOT NULL,
  "target_id" UUID,
  "change_set_id" UUID,
  "execution_id" UUID,
  "verification_run_id" UUID,
  "post_verification_run_id" UUID,
  "reason" "RecoveryReason" NOT NULL DEFAULT 'USER_REQUESTED',
  "title" TEXT NOT NULL DEFAULT 'Safe Recovery',
  "summary_text" TEXT NOT NULL DEFAULT '',
  "status" "RecoveryRunStatus" NOT NULL DEFAULT 'PENDING',
  "risk_level" "RecoveryRiskLevel" NOT NULL DEFAULT 'MEDIUM',
  "approval_level" "RecoveryApprovalLevel" NOT NULL DEFAULT 'CONFIRM',
  "idempotency_key" TEXT,
  "lock_token" TEXT,
  "lock_acquired_at" TIMESTAMPTZ,
  "lock_expires_at" TIMESTAMPTZ,
  "is_global_atomic" BOOLEAN NOT NULL DEFAULT false,
  "plan" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "conflicts" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "risks" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "expected_verification" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "verification_outcome" JSONB,
  "report" JSONB,
  "decision_id" UUID,
  "error_code" TEXT,
  "error_message" TEXT,
  "approved_at" TIMESTAMPTZ,
  "approved_by_user_id" UUID,
  "approval_note" TEXT,
  "started_at" TIMESTAMPTZ,
  "cancelled_at" TIMESTAMPTZ,
  "cancelled_by_user_id" UUID,
  "cancellation_reason" TEXT,
  "completed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "recovery_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recovery_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "recovery_runs_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "recovery_runs_change_set_id_fkey" FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "recovery_runs_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "recovery_runs_verification_run_id_fkey" FOREIGN KEY ("verification_run_id") REFERENCES "verification_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "recovery_runs_idempotency_key_key" ON "recovery_runs"("idempotency_key");
CREATE INDEX IF NOT EXISTS "recovery_runs_user_id_project_id_created_at_idx" ON "recovery_runs"("user_id", "project_id", "created_at");
CREATE INDEX IF NOT EXISTS "recovery_runs_project_id_status_idx" ON "recovery_runs"("project_id", "status");
CREATE INDEX IF NOT EXISTS "recovery_runs_change_set_id_idx" ON "recovery_runs"("change_set_id");
CREATE INDEX IF NOT EXISTS "recovery_runs_execution_id_idx" ON "recovery_runs"("execution_id");
CREATE INDEX IF NOT EXISTS "recovery_runs_verification_run_id_idx" ON "recovery_runs"("verification_run_id");

CREATE TABLE IF NOT EXISTS "recovery_items" (
  "id" UUID NOT NULL,
  "recovery_run_id" UUID NOT NULL,
  "item_key" TEXT NOT NULL,
  "source_item_id" TEXT,
  "file_operation_id" UUID,
  "operation" "RecoveryOperationType" NOT NULL,
  "status" "RecoveryItemStatus" NOT NULL DEFAULT 'PENDING',
  "path" TEXT NOT NULL,
  "new_path" TEXT,
  "recovery_order" INTEGER NOT NULL DEFAULT 0,
  "depends_on" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "original_exists" BOOLEAN NOT NULL DEFAULT false,
  "original_fingerprint" TEXT,
  "expected_current_fp" TEXT,
  "current_fingerprint" TEXT,
  "expected_restore_fp" TEXT,
  "actual_restored_fp" TEXT,
  "snapshot_available" BOOLEAN NOT NULL DEFAULT false,
  "snapshot_truncated" BOOLEAN NOT NULL DEFAULT false,
  "snapshot_content" TEXT,
  "risk_level" "RecoveryRiskLevel" NOT NULL DEFAULT 'MEDIUM',
  "conflicts" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "resolution_action" TEXT,
  "resolution_note" TEXT,
  "resolved_at" TIMESTAMPTZ,
  "resolved_by_user_id" UUID,
  "result_action" TEXT,
  "revert_operation_id" UUID,
  "error_code" TEXT,
  "error_message" TEXT,
  "attempt_count" INTEGER NOT NULL DEFAULT 0,
  "started_at" TIMESTAMPTZ,
  "completed_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "recovery_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recovery_items_recovery_run_id_fkey" FOREIGN KEY ("recovery_run_id") REFERENCES "recovery_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "recovery_items_recovery_run_id_item_key_key" ON "recovery_items"("recovery_run_id", "item_key");
CREATE INDEX IF NOT EXISTS "recovery_items_recovery_run_id_recovery_order_idx" ON "recovery_items"("recovery_run_id", "recovery_order");
CREATE INDEX IF NOT EXISTS "recovery_items_recovery_run_id_status_idx" ON "recovery_items"("recovery_run_id", "status");

CREATE TABLE IF NOT EXISTS "recovery_events" (
  "id" UUID NOT NULL,
  "recovery_run_id" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "type" TEXT NOT NULL,
  "item_key" TEXT,
  "payload" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "recovery_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recovery_events_recovery_run_id_fkey" FOREIGN KEY ("recovery_run_id") REFERENCES "recovery_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "recovery_events_recovery_run_id_seq_key" ON "recovery_events"("recovery_run_id", "seq");
CREATE INDEX IF NOT EXISTS "recovery_events_recovery_run_id_created_at_idx" ON "recovery_events"("recovery_run_id", "created_at");
