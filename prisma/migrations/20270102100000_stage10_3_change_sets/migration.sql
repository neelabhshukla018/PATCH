-- Stage 10.3: Multi-File Change Management (Change Sets)
-- Purely additive migration; never modifies or destroys existing data.

DO $$ BEGIN
  CREATE TYPE "ChangeSetStatus" AS ENUM (
    'DRAFT',
    'READY',
    'AWAITING_APPROVAL',
    'APPROVED',
    'APPLYING',
    'APPLIED',
    'PARTIALLY_APPLIED',
    'CONFLICT',
    'FAILED',
    'REJECTED',
    'CANCELLED',
    'ROLLED_BACK'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ChangeSetItemOperation" AS ENUM (
    'CREATE',
    'MODIFY',
    'DELETE',
    'RENAME'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ChangeSetItemStatus" AS ENUM (
    'PENDING',
    'VALIDATED',
    'READY',
    'APPLIED',
    'SKIPPED',
    'CONFLICT',
    'FAILED',
    'ROLLED_BACK'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "change_sets" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "plan_id" UUID,
  "conversation_id" UUID,
  "execution_id" UUID,
  "source" "ProjectSource" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "status" "ChangeSetStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "idempotency_key" TEXT,
  "base_snapshot_hash" TEXT,
  "impact_summary" JSONB,
  "conflicts" JSONB NOT NULL DEFAULT '[]',
  "metadata" JSONB,
  "approved_at" TIMESTAMPTZ,
  "approved_by_user_id" UUID,
  "rejected_at" TIMESTAMPTZ,
  "rejection_reason" TEXT,
  "cancelled_at" TIMESTAMPTZ,
  "cancellation_reason" TEXT,
  "applied_at" TIMESTAMPTZ,
  "rolled_back_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "change_sets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "change_sets_idempotency_key_key"
  ON "change_sets"("idempotency_key");
CREATE INDEX IF NOT EXISTS "change_sets_user_id_project_id_updated_at_idx"
  ON "change_sets"("user_id", "project_id", "updated_at");
CREATE INDEX IF NOT EXISTS "change_sets_project_id_status_idx"
  ON "change_sets"("project_id", "status");
CREATE INDEX IF NOT EXISTS "change_sets_plan_id_idx"
  ON "change_sets"("plan_id");
CREATE INDEX IF NOT EXISTS "change_sets_conversation_id_idx"
  ON "change_sets"("conversation_id");
CREATE INDEX IF NOT EXISTS "change_sets_execution_id_idx"
  ON "change_sets"("execution_id");

DO $$ BEGIN
  ALTER TABLE "change_sets"
    ADD CONSTRAINT "change_sets_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_sets"
    ADD CONSTRAINT "change_sets_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_sets"
    ADD CONSTRAINT "change_sets_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_sets"
    ADD CONSTRAINT "change_sets_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_sets"
    ADD CONSTRAINT "change_sets_execution_id_fkey"
    FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "change_set_items" (
  "id" UUID NOT NULL,
  "change_set_id" UUID NOT NULL,
  "item_key" TEXT NOT NULL,
  "operation" "ChangeSetItemOperation" NOT NULL,
  "status" "ChangeSetItemStatus" NOT NULL DEFAULT 'PENDING',
  "path" TEXT NOT NULL,
  "new_path" TEXT,
  "summary" TEXT NOT NULL DEFAULT '',
  "task_key" TEXT,
  "depends_on" JSONB NOT NULL DEFAULT '[]',
  "execution_order" INTEGER NOT NULL DEFAULT 0,
  "original_exists" BOOLEAN NOT NULL DEFAULT false,
  "original_content" TEXT,
  "original_hash" TEXT,
  "original_size" INTEGER,
  "proposed_content" TEXT,
  "proposed_hash" TEXT,
  "proposed_size" INTEGER,
  "applied_hash" TEXT,
  "snapshot_truncated" BOOLEAN NOT NULL DEFAULT false,
  "diff_stats" JSONB,
  "conflict_details" JSONB,
  "file_operation_id" UUID,
  "error_code" TEXT,
  "error_message" TEXT,
  "applied_at" TIMESTAMPTZ,
  "rolled_back_at" TIMESTAMPTZ,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "change_set_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "change_set_items_change_set_id_item_key_key"
  ON "change_set_items"("change_set_id", "item_key");
CREATE INDEX IF NOT EXISTS "change_set_items_change_set_id_execution_order_idx"
  ON "change_set_items"("change_set_id", "execution_order");
CREATE INDEX IF NOT EXISTS "change_set_items_change_set_id_status_idx"
  ON "change_set_items"("change_set_id", "status");
CREATE INDEX IF NOT EXISTS "change_set_items_file_operation_id_idx"
  ON "change_set_items"("file_operation_id");

DO $$ BEGIN
  ALTER TABLE "change_set_items"
    ADD CONSTRAINT "change_set_items_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_items"
    ADD CONSTRAINT "change_set_items_file_operation_id_fkey"
    FOREIGN KEY ("file_operation_id") REFERENCES "file_operation_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "change_set_revisions" (
  "id" UUID NOT NULL,
  "change_set_id" UUID NOT NULL,
  "version" INTEGER NOT NULL,
  "actor_type" "AgentPlanAuditActor" NOT NULL DEFAULT 'USER',
  "actor_user_id" UUID,
  "action" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "change_set_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "change_set_revisions_change_set_id_created_at_idx"
  ON "change_set_revisions"("change_set_id", "created_at");
CREATE INDEX IF NOT EXISTS "change_set_revisions_change_set_id_version_idx"
  ON "change_set_revisions"("change_set_id", "version");

DO $$ BEGIN
  ALTER TABLE "change_set_revisions"
    ADD CONSTRAINT "change_set_revisions_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
