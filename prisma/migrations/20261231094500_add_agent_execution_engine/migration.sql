-- CreateEnum
CREATE TYPE "AgentExecutionStatus" AS ENUM ('PENDING', 'PLANNING', 'AWAITING_APPROVAL', 'APPROVED', 'RUNNING', 'PAUSED', 'RECOVERING', 'COMPLETED', 'PARTIALLY_COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgentExecutionTaskStatus" AS ENUM ('PENDING', 'READY', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED', 'BLOCKED', 'AWAITING_APPROVAL');

-- CreateEnum
CREATE TYPE "AgentToolCallStatus" AS ENUM ('PENDING', 'AWAITING_APPROVAL', 'RUNNING', 'COMPLETED', 'FAILED', 'REJECTED', 'TIMED_OUT');

-- CreateEnum
CREATE TYPE "AgentVerificationStatus" AS ENUM ('PENDING', 'RUNNING', 'PASSED', 'FAILED', 'NOT_AVAILABLE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "AgentApprovalKind" AS ENUM ('PLAN', 'FILE_MODIFICATION', 'DESTRUCTIVE_OPERATION', 'TERMINAL_COMMAND', 'DEPENDENCY_INSTALL', 'RECOVERY_RETRY');

-- CreateEnum
CREATE TYPE "AgentApprovalDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "agent_executions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "conversation_id" UUID,
    "plan_id" UUID,
    "plan_version" INTEGER,
    "request" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Agent Execution',
    "objective" TEXT NOT NULL DEFAULT '',
    "status" "AgentExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "source" "ProjectSource" NOT NULL,
    "max_concurrency" INTEGER NOT NULL DEFAULT 1,
    "max_auto_recovery_attempts" INTEGER NOT NULL DEFAULT 2,
    "max_total_attempts_per_task" INTEGER NOT NULL DEFAULT 3,
    "max_tool_calls_per_task" INTEGER NOT NULL DEFAULT 20,
    "max_duration_ms" INTEGER NOT NULL DEFAULT 900000,
    "current_task_id" UUID,
    "last_event_seq" INTEGER NOT NULL DEFAULT 0,
    "summary" JSONB,
    "error_code" TEXT,
    "error_message" TEXT,
    "approved_at" TIMESTAMPTZ,
    "approved_by_user_id" UUID,
    "started_at" TIMESTAMPTZ,
    "paused_at" TIMESTAMPTZ,
    "cancelled_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "agent_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_execution_tasks" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "plan_task_id" UUID,
    "task_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "objective" TEXT NOT NULL DEFAULT '',
    "dependencies" JSONB NOT NULL DEFAULT '[]',
    "required_tools" JSONB NOT NULL DEFAULT '[]',
    "relevant_file_paths" JSONB NOT NULL DEFAULT '[]',
    "risk_level" "AgentTaskRiskLevel" NOT NULL DEFAULT 'MEDIUM',
    "execution_order" INTEGER NOT NULL DEFAULT 0,
    "status" "AgentExecutionTaskStatus" NOT NULL DEFAULT 'PENDING',
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "recovery_attempts" INTEGER NOT NULL DEFAULT 0,
    "output" JSONB,
    "error_code" TEXT,
    "error_message" TEXT,
    "verification_status" "AgentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "changes_applied" BOOLEAN NOT NULL DEFAULT false,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "agent_execution_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tool_calls" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "task_id" UUID,
    "tool_name" TEXT NOT NULL,
    "risk_category" TEXT NOT NULL,
    "status" "AgentToolCallStatus" NOT NULL DEFAULT 'PENDING',
    "input" JSONB NOT NULL,
    "output" JSONB,
    "error_code" TEXT,
    "error_message" TEXT,
    "duration_ms" INTEGER,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "approved_at" TIMESTAMPTZ,
    "approved_by_user_id" UUID,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_verifications" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "task_id" UUID,
    "command_execution_id" UUID,
    "check_type" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "status" "AgentVerificationStatus" NOT NULL DEFAULT 'PENDING',
    "exit_code" INTEGER,
    "stdout" TEXT NOT NULL DEFAULT '',
    "stderr" TEXT NOT NULL DEFAULT '',
    "duration_ms" INTEGER,
    "summary" TEXT,
    "error_message" TEXT,
    "started_at" TIMESTAMPTZ,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_execution_events" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "task_id" UUID,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_execution_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_execution_approvals" (
    "id" UUID NOT NULL,
    "execution_id" UUID NOT NULL,
    "task_id" UUID,
    "tool_call_id" UUID,
    "kind" "AgentApprovalKind" NOT NULL,
    "risk_category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "risks" JSONB NOT NULL DEFAULT '[]',
    "affected_files" JSONB NOT NULL DEFAULT '[]',
    "command" TEXT,
    "decision" "AgentApprovalDecision" NOT NULL DEFAULT 'PENDING',
    "decided_by_user_id" UUID,
    "decision_note" TEXT,
    "decided_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_execution_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_executions_user_id_project_id_created_at_idx" ON "agent_executions"("user_id", "project_id", "created_at");
CREATE INDEX "agent_executions_project_id_status_idx" ON "agent_executions"("project_id", "status");
CREATE INDEX "agent_executions_plan_id_idx" ON "agent_executions"("plan_id");
CREATE INDEX "agent_executions_conversation_id_idx" ON "agent_executions"("conversation_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_execution_tasks_execution_id_task_key_key" ON "agent_execution_tasks"("execution_id", "task_key");
CREATE INDEX "agent_execution_tasks_execution_id_execution_order_idx" ON "agent_execution_tasks"("execution_id", "execution_order");
CREATE INDEX "agent_execution_tasks_execution_id_status_idx" ON "agent_execution_tasks"("execution_id", "status");

-- CreateIndex
CREATE INDEX "agent_tool_calls_execution_id_created_at_idx" ON "agent_tool_calls"("execution_id", "created_at");
CREATE INDEX "agent_tool_calls_task_id_created_at_idx" ON "agent_tool_calls"("task_id", "created_at");
CREATE INDEX "agent_tool_calls_execution_id_status_idx" ON "agent_tool_calls"("execution_id", "status");

-- CreateIndex
CREATE INDEX "agent_verifications_execution_id_created_at_idx" ON "agent_verifications"("execution_id", "created_at");
CREATE INDEX "agent_verifications_task_id_created_at_idx" ON "agent_verifications"("task_id", "created_at");
CREATE INDEX "agent_verifications_execution_id_status_idx" ON "agent_verifications"("execution_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agent_execution_events_execution_id_seq_key" ON "agent_execution_events"("execution_id", "seq");
CREATE INDEX "agent_execution_events_execution_id_created_at_idx" ON "agent_execution_events"("execution_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_execution_approvals_execution_id_decision_idx" ON "agent_execution_approvals"("execution_id", "decision");
CREATE INDEX "agent_execution_approvals_task_id_idx" ON "agent_execution_approvals"("task_id");

-- AddForeignKey
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_executions" ADD CONSTRAINT "agent_executions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_execution_tasks" ADD CONSTRAINT "agent_execution_tasks_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_tool_calls" ADD CONSTRAINT "agent_tool_calls_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "agent_execution_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_verifications" ADD CONSTRAINT "agent_verifications_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_verifications" ADD CONSTRAINT "agent_verifications_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "agent_execution_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_execution_events" ADD CONSTRAINT "agent_execution_events_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_execution_approvals" ADD CONSTRAINT "agent_execution_approvals_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "agent_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "agent_execution_approvals" ADD CONSTRAINT "agent_execution_approvals_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "agent_execution_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "agent_execution_approvals" ADD CONSTRAINT "agent_execution_approvals_tool_call_id_fkey" FOREIGN KEY ("tool_call_id") REFERENCES "agent_tool_calls"("id") ON DELETE SET NULL ON UPDATE CASCADE;
