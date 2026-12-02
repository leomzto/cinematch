-- Additive non-destructive migration for Clerk external identities and idempotent Svix webhooks.
-- Preserves User.id (UUID), usernames, Auth0 references (during transition), and all user relations.

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "clerkUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "externalAuthUnlinkedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "User_clerkUserId_key" ON "User"("clerkUserId");

ALTER TABLE "UserAuthIdentity"
  ALTER COLUMN "auth0Sub" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "clerkUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "externalAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "emailAddress" TEXT,
  ADD COLUMN IF NOT EXISTS "isPrivateRelay" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS "UserAuthIdentity_externalAccountId_key" ON "UserAuthIdentity"("externalAccountId");
CREATE INDEX IF NOT EXISTS "UserAuthIdentity_clerkUserId_idx" ON "UserAuthIdentity"("clerkUserId");

CREATE TABLE IF NOT EXISTS "ClerkWebhookEvent" (
  "id" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "clerkUserId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PROCESSED',
  "error" TEXT,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ClerkWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClerkWebhookEvent_eventType_processedAt_idx" ON "ClerkWebhookEvent"("eventType", "processedAt");
CREATE INDEX IF NOT EXISTS "ClerkWebhookEvent_clerkUserId_idx" ON "ClerkWebhookEvent"("clerkUserId");
