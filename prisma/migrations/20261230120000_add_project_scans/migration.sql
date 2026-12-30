-- CreateEnum
CREATE TYPE "ProjectScanStatus" AS ENUM ('QUEUED', 'SCANNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ProjectScanCompleteness" AS ENUM ('COMPLETE', 'PARTIAL', 'METADATA_ONLY');

-- CreateTable
CREATE TABLE "project_scans" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "ProjectScanStatus" NOT NULL DEFAULT 'QUEUED',
    "completeness" "ProjectScanCompleteness" NOT NULL DEFAULT 'METADATA_ONLY',
    "scanner_version" TEXT NOT NULL,
    "source" "ProjectSource" NOT NULL,
    "stage" TEXT,
    "source_revision" TEXT,
    "content_hash" TEXT,
    "file_count" INTEGER NOT NULL DEFAULT 0,
    "analyzed_file_count" INTEGER NOT NULL DEFAULT 0,
    "warning_count" INTEGER NOT NULL DEFAULT 0,
    "error_message" TEXT,
    "intelligence" JSONB,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "project_scans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_scans_project_id_created_at_idx" ON "project_scans"("project_id", "created_at");

-- CreateIndex
CREATE INDEX "project_scans_user_id_project_id_idx" ON "project_scans"("user_id", "project_id");

-- CreateIndex
CREATE INDEX "project_scans_project_id_status_idx" ON "project_scans"("project_id", "status");

-- AddForeignKey
ALTER TABLE "project_scans" ADD CONSTRAINT "project_scans_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_scans" ADD CONSTRAINT "project_scans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
