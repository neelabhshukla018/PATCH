-- CreateEnum
CREATE TYPE "PreviewServerStatus" AS ENUM ('STARTING', 'RUNNING', 'STOPPING', 'STOPPED', 'FAILED', 'EXITED');

-- CreateTable
CREATE TABLE "preview_servers" (
    "id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "runtime" TEXT NOT NULL,
    "framework" TEXT NOT NULL,
    "pid" INTEGER,
    "port" INTEGER,
    "host" TEXT NOT NULL DEFAULT '127.0.0.1',
    "preview_url" TEXT,
    "command" TEXT NOT NULL,
    "arguments" JSONB NOT NULL DEFAULT '[]',
    "status" "PreviewServerStatus" NOT NULL DEFAULT 'STOPPED',
    "exit_code" INTEGER,
    "last_error" TEXT,
    "started_at" TIMESTAMPTZ,
    "last_activity_at" TIMESTAMPTZ,
    "stopped_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "preview_servers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "preview_servers_project_id_key" ON "preview_servers"("project_id");

-- CreateIndex
CREATE INDEX "preview_servers_user_id_status_idx" ON "preview_servers"("user_id", "status");

-- CreateIndex
CREATE INDEX "preview_servers_status_idx" ON "preview_servers"("status");

-- AddForeignKey
ALTER TABLE "preview_servers" ADD CONSTRAINT "preview_servers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preview_servers" ADD CONSTRAINT "preview_servers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
