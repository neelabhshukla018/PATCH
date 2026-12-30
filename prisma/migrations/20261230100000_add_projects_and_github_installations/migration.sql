-- CreateEnum
CREATE TYPE "ProjectSource" AS ENUM ('GITHUB', 'LOCAL', 'CREATED');

-- CreateTable
CREATE TABLE "github_installations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "installation_id" BIGINT NOT NULL,
    "account_login" TEXT NOT NULL,
    "account_type" TEXT NOT NULL DEFAULT 'User',
    "account_avatar_url" TEXT,
    "repository_selection" TEXT NOT NULL DEFAULT 'selected',
    "permissions" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "github_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "source" "ProjectSource" NOT NULL,
    "github_repo_id" BIGINT,
    "repo_owner" TEXT,
    "repo_name" TEXT,
    "repo_url" TEXT,
    "repo_visibility" TEXT,
    "default_branch" TEXT,
    "selected_branch" TEXT,
    "github_installation_id" UUID,
    "primary_language" TEXT,
    "languages" JSONB,
    "framework" TEXT,
    "package_manager" TEXT,
    "template" TEXT,
    "local_folder_name" TEXT,
    "config_files" JSONB,
    "file_tree" JSONB,
    "codebase_overview" TEXT,
    "last_opened_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "github_installations_user_id_idx" ON "github_installations"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "github_installations_user_id_installation_id_key" ON "github_installations"("user_id", "installation_id");

-- CreateIndex
CREATE INDEX "projects_user_id_last_opened_at_idx" ON "projects"("user_id", "last_opened_at");

-- CreateIndex
CREATE INDEX "projects_user_id_updated_at_idx" ON "projects"("user_id", "updated_at");

-- CreateIndex
CREATE INDEX "projects_github_installation_id_idx" ON "projects"("github_installation_id");

-- CreateIndex
CREATE UNIQUE INDEX "projects_user_id_github_repo_id_key" ON "projects"("user_id", "github_repo_id");

-- AddForeignKey
ALTER TABLE "github_installations" ADD CONSTRAINT "github_installations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_github_installation_id_fkey" FOREIGN KEY ("github_installation_id") REFERENCES "github_installations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
