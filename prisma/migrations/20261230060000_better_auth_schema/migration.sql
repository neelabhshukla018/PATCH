-- AlterTable: users (preserve existing table and convert fields for Better Auth)
ALTER TABLE "users"
  ALTER COLUMN "name" SET DEFAULT '',
  ALTER COLUMN "email_verified" TYPE BOOLEAN USING ("email_verified" IS NOT NULL);

UPDATE "users" SET "name" = '' WHERE "name" IS NULL;
UPDATE "users" SET "email_verified" = false WHERE "email_verified" IS NULL;

ALTER TABLE "users"
  ALTER COLUMN "name" SET NOT NULL,
  ALTER COLUMN "email_verified" SET NOT NULL,
  ALTER COLUMN "email_verified" SET DEFAULT false,
  ADD COLUMN "username" TEXT,
  ADD COLUMN "primary_use_case" TEXT,
  ADD COLUMN "onboarding_completed" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- AlterTable: oauth_accounts (add OAuth token fields for Better Auth Account model)
ALTER TABLE "oauth_accounts"
  ADD COLUMN "access_token" TEXT,
  ADD COLUMN "refresh_token" TEXT,
  ADD COLUMN "id_token" TEXT,
  ADD COLUMN "access_token_expires_at" TIMESTAMPTZ,
  ADD COLUMN "refresh_token_expires_at" TIMESTAMPTZ,
  ADD COLUMN "scope" TEXT,
  ADD COLUMN "password" TEXT;

-- AlterTable: sessions (migrate session columns to Better Auth Session model)
DROP INDEX IF EXISTS "sessions_refresh_token_hash_key";

ALTER TABLE "sessions"
  DROP COLUMN IF EXISTS "refresh_token_hash",
  DROP COLUMN IF EXISTS "revoked_at",
  ADD COLUMN "token" TEXT NOT NULL,
  ADD COLUMN "ip_address" TEXT,
  ADD COLUMN "user_agent" TEXT,
  ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- AlterTable: email_verifications (adapt to Better Auth Verification model)
DROP INDEX IF EXISTS "email_verifications_email_idx";

ALTER TABLE "email_verifications"
  DROP COLUMN IF EXISTS "email",
  DROP COLUMN IF EXISTS "otp_hash",
  DROP COLUMN IF EXISTS "attempts",
  DROP COLUMN IF EXISTS "consumed_at",
  ADD COLUMN "identifier" TEXT NOT NULL,
  ADD COLUMN "value" TEXT NOT NULL,
  ADD COLUMN "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX "email_verifications_identifier_idx" ON "email_verifications"("identifier");

-- CreateTable: rate_limits (DB-backed rate limiting for Better Auth)
CREATE TABLE "rate_limits" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "last_request" BIGINT NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "rate_limits_key_key" ON "rate_limits"("key");
