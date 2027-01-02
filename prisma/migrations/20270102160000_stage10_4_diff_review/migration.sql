-- Stage 10.4: Diff Preview & Code Review Engine
-- Purely additive migration; never modifies or destroys existing data.

DO $$ BEGIN
  CREATE TYPE "ChangeSetReviewDecisionType" AS ENUM (
    'APPROVED',
    'CHANGES_REQUESTED',
    'REJECTED'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "ChangeSetDiffSide" AS ENUM (
    'ORIGINAL',
    'PROPOSED',
    'FILE'
  );
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "change_set_reviews" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "change_set_id" UUID NOT NULL,
  "reviewer_user_id" UUID NOT NULL,
  "decision" "ChangeSetReviewDecisionType" NOT NULL,
  "summary" TEXT NOT NULL DEFAULT '',
  "change_set_version" INTEGER NOT NULL,
  "snapshot_hash" TEXT,
  "is_stale" BOOLEAN NOT NULL DEFAULT false,
  "stale_reason" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "change_set_reviews_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "change_set_reviews_change_set_id_created_at_idx"
  ON "change_set_reviews"("change_set_id", "created_at");
CREATE INDEX IF NOT EXISTS "change_set_reviews_project_id_change_set_id_idx"
  ON "change_set_reviews"("project_id", "change_set_id");
CREATE INDEX IF NOT EXISTS "change_set_reviews_reviewer_user_id_change_set_id_idx"
  ON "change_set_reviews"("reviewer_user_id", "change_set_id");

DO $$ BEGIN
  ALTER TABLE "change_set_reviews"
    ADD CONSTRAINT "change_set_reviews_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_reviews"
    ADD CONSTRAINT "change_set_reviews_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_reviews"
    ADD CONSTRAINT "change_set_reviews_reviewer_user_id_fkey"
    FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "change_set_review_comments" (
  "id" UUID NOT NULL,
  "project_id" UUID NOT NULL,
  "change_set_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "author_user_id" UUID NOT NULL,
  "parent_comment_id" UUID,
  "file_path" TEXT NOT NULL,
  "diff_side" "ChangeSetDiffSide" NOT NULL DEFAULT 'FILE',
  "line_number" INTEGER,
  "line_content_hash" TEXT,
  "change_set_version" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "is_resolved" BOOLEAN NOT NULL DEFAULT false,
  "resolved_by_user_id" UUID,
  "resolved_at" TIMESTAMPTZ,
  "is_outdated" BOOLEAN NOT NULL DEFAULT false,
  "outdated_reason" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "change_set_review_comments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "change_set_review_comments_change_set_id_created_at_idx"
  ON "change_set_review_comments"("change_set_id", "created_at");
CREATE INDEX IF NOT EXISTS "change_set_review_comments_item_id_diff_side_line_number_idx"
  ON "change_set_review_comments"("item_id", "diff_side", "line_number");
CREATE INDEX IF NOT EXISTS "change_set_review_comments_project_id_change_set_id_idx"
  ON "change_set_review_comments"("project_id", "change_set_id");
CREATE INDEX IF NOT EXISTS "change_set_review_comments_parent_comment_id_idx"
  ON "change_set_review_comments"("parent_comment_id");

DO $$ BEGIN
  ALTER TABLE "change_set_review_comments"
    ADD CONSTRAINT "change_set_review_comments_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_comments"
    ADD CONSTRAINT "change_set_review_comments_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_comments"
    ADD CONSTRAINT "change_set_review_comments_item_id_fkey"
    FOREIGN KEY ("item_id") REFERENCES "change_set_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_comments"
    ADD CONSTRAINT "change_set_review_comments_author_user_id_fkey"
    FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_comments"
    ADD CONSTRAINT "change_set_review_comments_parent_comment_id_fkey"
    FOREIGN KEY ("parent_comment_id") REFERENCES "change_set_review_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE TABLE IF NOT EXISTS "change_set_review_item_states" (
  "id" UUID NOT NULL,
  "change_set_id" UUID NOT NULL,
  "item_id" UUID NOT NULL,
  "reviewer_user_id" UUID NOT NULL,
  "reviewed" BOOLEAN NOT NULL DEFAULT false,
  "approved" BOOLEAN NOT NULL DEFAULT false,
  "change_set_version" INTEGER NOT NULL,
  "snapshot_hash" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL,

  CONSTRAINT "change_set_review_item_states_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "change_set_review_item_states_item_id_reviewer_user_id_key"
  ON "change_set_review_item_states"("item_id", "reviewer_user_id");
CREATE INDEX IF NOT EXISTS "change_set_review_item_states_change_set_id_reviewer_user_i_idx"
  ON "change_set_review_item_states"("change_set_id", "reviewer_user_id");

DO $$ BEGIN
  ALTER TABLE "change_set_review_item_states"
    ADD CONSTRAINT "change_set_review_item_states_change_set_id_fkey"
    FOREIGN KEY ("change_set_id") REFERENCES "change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_item_states"
    ADD CONSTRAINT "change_set_review_item_states_item_id_fkey"
    FOREIGN KEY ("item_id") REFERENCES "change_set_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  ALTER TABLE "change_set_review_item_states"
    ADD CONSTRAINT "change_set_review_item_states_reviewer_user_id_fkey"
    FOREIGN KEY ("reviewer_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN null; END $$;
