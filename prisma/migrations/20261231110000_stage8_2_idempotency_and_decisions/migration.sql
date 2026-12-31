-- Stage 8.2: Execution idempotency & rerun tracking + Interactive Chat Decisions

ALTER TABLE "agent_executions"
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "is_rerun" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rerun_of_execution_id" UUID;

CREATE UNIQUE INDEX IF NOT EXISTS "agent_executions_idempotency_key_key"
  ON "agent_executions"("idempotency_key");

CREATE INDEX IF NOT EXISTS "agent_executions_plan_id_created_at_idx"
  ON "agent_executions"("plan_id", "created_at");

DO $$ BEGIN
  CREATE TYPE "AgentDecisionType" AS ENUM ('CHOICE', 'APPROVAL');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "AgentDecisionStatus" AS ENUM ('PENDING', 'SUBMITTED', 'ACCEPTED', 'REJECTED', 'SKIPPED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "agent_decisions" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "conversation_id" UUID NOT NULL,
  "message_id" UUID,
  "execution_id" UUID,
  "execution_approval_id" UUID,
  "plan_id" UUID,
  "decision_type" "AgentDecisionType" NOT NULL,
  "title" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "options" JSONB NOT NULL DEFAULT '[]',
  "affected_files" JSONB NOT NULL DEFAULT '[]',
  "command" TEXT,
  "risks" JSONB NOT NULL DEFAULT '[]',
  "recommended_option_id" TEXT,
  "selected_option_id" TEXT,
  "status" "AgentDecisionStatus" NOT NULL DEFAULT 'PENDING',
  "user_response" TEXT,
  "submission_key" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "submitted_at" TIMESTAMPTZ,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "agent_decisions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "agent_decisions_submission_key_key"
  ON "agent_decisions"("submission_key");
CREATE INDEX IF NOT EXISTS "agent_decisions_conversation_id_created_at_idx"
  ON "agent_decisions"("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "agent_decisions_message_id_idx"
  ON "agent_decisions"("message_id");
CREATE INDEX IF NOT EXISTS "agent_decisions_user_id_project_id_status_idx"
  ON "agent_decisions"("user_id", "project_id", "status");
CREATE INDEX IF NOT EXISTS "agent_decisions_execution_id_idx"
  ON "agent_decisions"("execution_id");
CREATE INDEX IF NOT EXISTS "agent_decisions_execution_approval_id_idx"
  ON "agent_decisions"("execution_approval_id");

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_message_id_fkey"
    FOREIGN KEY ("message_id") REFERENCES "agent_messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_execution_id_fkey"
    FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_execution_approval_id_fkey"
    FOREIGN KEY ("execution_approval_id") REFERENCES "agent_execution_approvals"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "agent_decisions"
    ADD CONSTRAINT "agent_decisions_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
