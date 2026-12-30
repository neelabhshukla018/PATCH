-- CreateEnum
CREATE TYPE "AgentTaskPlanStatus" AS ENUM ('DRAFT', 'AWAITING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "AgentTaskCategory" AS ENUM ('FRONTEND', 'BACKEND', 'DATABASE', 'API', 'AUTHENTICATION', 'TESTING', 'CONFIGURATION', 'REFACTORING', 'DOCUMENTATION', 'INFRASTRUCTURE', 'INVESTIGATION');

-- CreateEnum
CREATE TYPE "AgentTaskPriority" AS ENUM ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "AgentTaskComplexity" AS ENUM ('SMALL', 'MEDIUM', 'LARGE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AgentTaskStatus" AS ENUM ('PENDING', 'READY', 'BLOCKED', 'APPROVED', 'SKIPPED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "AgentTaskRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "AgentPlanAuditActor" AS ENUM ('SYSTEM', 'USER');

-- CreateTable
CREATE TABLE "agent_task_plans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "conversation_id" UUID,
    "source_message_id" UUID,
    "parent_plan_id" UUID,
    "title" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "expected_outcome" TEXT NOT NULL DEFAULT '',
    "status" "AgentTaskPlanStatus" NOT NULL DEFAULT 'AWAITING_REVIEW',
    "version" INTEGER NOT NULL DEFAULT 1,
    "overall_complexity" "AgentTaskComplexity" NOT NULL DEFAULT 'UNKNOWN',
    "source_implementation_plan" JSONB,
    "risks" JSONB,
    "missing_information" JSONB,
    "validation_warnings" JSONB,
    "source_context" JSONB,
    "approved_at" TIMESTAMPTZ,
    "approved_by_user_id" UUID,
    "rejected_at" TIMESTAMPTZ,
    "rejection_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "agent_task_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tasks" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "task_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "AgentTaskCategory" NOT NULL DEFAULT 'BACKEND',
    "priority" "AgentTaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "complexity" "AgentTaskComplexity" NOT NULL DEFAULT 'MEDIUM',
    "status" "AgentTaskStatus" NOT NULL DEFAULT 'PENDING',
    "dependencies" JSONB NOT NULL DEFAULT '[]',
    "file_references" JSONB NOT NULL DEFAULT '[]',
    "expected_outcome" TEXT NOT NULL DEFAULT '',
    "acceptance_criteria" JSONB NOT NULL DEFAULT '[]',
    "verification" TEXT NOT NULL DEFAULT '',
    "risk_level" "AgentTaskRiskLevel" NOT NULL DEFAULT 'MEDIUM',
    "execution_order" INTEGER NOT NULL DEFAULT 0,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "agent_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_task_plan_revisions" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "actor_type" "AgentPlanAuditActor" NOT NULL DEFAULT 'USER',
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "changes" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_task_plan_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agent_task_plans_user_id_project_id_updated_at_idx" ON "agent_task_plans"("user_id", "project_id", "updated_at");

-- CreateIndex
CREATE INDEX "agent_task_plans_project_id_status_idx" ON "agent_task_plans"("project_id", "status");

-- CreateIndex
CREATE INDEX "agent_task_plans_conversation_id_idx" ON "agent_task_plans"("conversation_id");

-- CreateIndex
CREATE INDEX "agent_task_plans_parent_plan_id_idx" ON "agent_task_plans"("parent_plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_tasks_plan_id_task_key_key" ON "agent_tasks"("plan_id", "task_key");

-- CreateIndex
CREATE INDEX "agent_tasks_plan_id_execution_order_idx" ON "agent_tasks"("plan_id", "execution_order");

-- CreateIndex
CREATE INDEX "agent_tasks_plan_id_status_idx" ON "agent_tasks"("plan_id", "status");

-- CreateIndex
CREATE INDEX "agent_task_plan_revisions_plan_id_version_idx" ON "agent_task_plan_revisions"("plan_id", "version");

-- CreateIndex
CREATE INDEX "agent_task_plan_revisions_plan_id_created_at_idx" ON "agent_task_plan_revisions"("plan_id", "created_at");

-- AddForeignKey
ALTER TABLE "agent_task_plans" ADD CONSTRAINT "agent_task_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_task_plans" ADD CONSTRAINT "agent_task_plans_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_task_plans" ADD CONSTRAINT "agent_task_plans_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "agent_conversations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_task_plans" ADD CONSTRAINT "agent_task_plans_parent_plan_id_fkey" FOREIGN KEY ("parent_plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tasks" ADD CONSTRAINT "agent_tasks_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_task_plan_revisions" ADD CONSTRAINT "agent_task_plan_revisions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
