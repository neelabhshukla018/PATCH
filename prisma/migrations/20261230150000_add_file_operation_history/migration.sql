-- CreateEnum
CREATE TYPE "FileOperationType" AS ENUM ('CREATE_FILE', 'EDIT_FILE', 'DELETE_FILE', 'RENAME_FILE', 'CREATE_DIRECTORY', 'RENAME_DIRECTORY', 'ROLLBACK');

-- CreateEnum
CREATE TYPE "FileOperationStatus" AS ENUM ('APPLIED', 'FAILED', 'CONFLICT', 'REJECTED', 'ROLLED_BACK');

-- CreateTable
CREATE TABLE "file_operation_records" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "ProjectSource" NOT NULL,
    "plan_id" UUID,
    "task_id" UUID,
    "operation" "FileOperationType" NOT NULL,
    "status" "FileOperationStatus" NOT NULL DEFAULT 'APPLIED',
    "path" TEXT NOT NULL,
    "new_path" TEXT,
    "summary" TEXT,
    "previous_fingerprint" TEXT,
    "new_fingerprint" TEXT,
    "previous_size" INTEGER,
    "new_size" INTEGER,
    "previous_content" TEXT,
    "new_content" TEXT,
    "backup_truncated" BOOLEAN NOT NULL DEFAULT false,
    "can_rollback" BOOLEAN NOT NULL DEFAULT false,
    "diff_stats" JSONB,
    "reverts_operation_id" UUID,
    "rolled_back_at" TIMESTAMPTZ,
    "rolled_back_by_id" UUID,
    "error_code" TEXT,
    "error_message" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "file_operation_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "file_operation_records_project_id_created_at_idx" ON "file_operation_records"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "file_operation_records_user_id_project_id_created_at_idx" ON "file_operation_records"("user_id", "project_id", "created_at");

-- CreateIndex
CREATE INDEX "file_operation_records_project_id_path_idx" ON "file_operation_records"("project_id", "path");

-- CreateIndex
CREATE INDEX "file_operation_records_plan_id_idx" ON "file_operation_records"("plan_id");

-- CreateIndex
CREATE INDEX "file_operation_records_task_id_idx" ON "file_operation_records"("task_id");

-- CreateIndex
CREATE INDEX "file_operation_records_reverts_operation_id_idx" ON "file_operation_records"("reverts_operation_id");

-- AddForeignKey
ALTER TABLE "file_operation_records" ADD CONSTRAINT "file_operation_records_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_operation_records" ADD CONSTRAINT "file_operation_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_operation_records" ADD CONSTRAINT "file_operation_records_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "agent_task_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_operation_records" ADD CONSTRAINT "file_operation_records_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "agent_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "file_operation_records" ADD CONSTRAINT "file_operation_records_reverts_operation_id_fkey" FOREIGN KEY ("reverts_operation_id") REFERENCES "file_operation_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
