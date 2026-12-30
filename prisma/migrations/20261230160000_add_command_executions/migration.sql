-- CreateEnum
CREATE TYPE "CommandExecutionStatus" AS ENUM ('QUEUED', 'VALIDATING', 'AWAITING_APPROVAL', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT', 'BLOCKED');

-- CreateEnum
CREATE TYPE "CommandRiskLevel" AS ENUM ('READ_ONLY', 'MUTATING', 'DANGEROUS');

-- CreateTable
CREATE TABLE "command_executions" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "conversation_id" UUID,
    "plan_id" UUID,
    "task_id" UUID,
    "provider" TEXT NOT NULL,
    "source" "ProjectSource" NOT NULL,
    "command" TEXT NOT NULL,
    "arguments" JSONB NOT NULL DEFAULT '[]',
    "display_command" TEXT NOT NULL,
    "working_directory" TEXT NOT NULL DEFAULT '.',
    "risk_level" "CommandRiskLevel" NOT NULL DEFAULT 'MUTATING',
    "status" "CommandExecutionStatus" NOT NULL DEFAULT 'QUEUED',
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "approved_at" TIMESTAMPTZ,
    "approved_by_user_id" UUID,
    "cancelled_at" TIMESTAMPTZ,
    "cancelled_by_user_id" UUID,
    "exit_code" INTEGER,
    "signal" TEXT,
    "stdout" TEXT NOT NULL DEFAULT '',
    "stderr" TEXT NOT NULL DEFAULT '',
    "stdout_truncated" BOOLEAN NOT NULL DEFAULT false,
    "stderr_truncated" BOOLEAN NOT NULL DEFAULT false,
    "duration_ms" INTEGER,
    "timeout_ms" INTEGER NOT NULL,
    "error_code" TEXT,
    "error_message" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "command_executions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "command_executions_project_id_created_at_idx" ON "command_executions"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "command_executions_user_id_project_id_created_at_idx" ON "command_executions"("user_id", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "command_executions_project_id_status_idx" ON "command_executions"("project_id", "status");

-- CreateIndex
CREATE INDEX "command_executions_conversation_id_idx" ON "command_executions"("conversation_id");

-- CreateIndex
CREATE INDEX "command_executions_plan_id_idx" ON "command_executions"("plan_id");

-- CreateIndex
CREATE INDEX "command_executions_task_id_idx" ON "command_executions"("task_id");

-- AddForeignKey
ALTER TABLE "command_executions" ADD CONSTRAINT "command_executions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "command_executions" ADD CONSTRAINT "command_executions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "command_executions" ADD CONSTRAINT "command_executions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "command_executions" ADD CONSTRAINT "command_executions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "command_executions" ADD CONSTRAINT "command_executions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "agent_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
