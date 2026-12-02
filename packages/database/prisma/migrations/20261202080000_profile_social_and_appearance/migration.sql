ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "bio" TEXT;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "socialLinks" JSONB;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isPrivateProfile" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "shareActivity" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "reducedMotion" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "UserSettings" ADD COLUMN IF NOT EXISTS "collectionDensity" TEXT NOT NULL DEFAULT 'COMFORTABLE';

CREATE TABLE IF NOT EXISTS "user_follows" (
  "id" UUID NOT NULL,
  "followerId" UUID NOT NULL,
  "followingId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_follows_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_follows_followerId_followingId_key"
  ON "user_follows"("followerId", "followingId");

CREATE INDEX IF NOT EXISTS "user_follows_followerId_idx"
  ON "user_follows"("followerId");

CREATE INDEX IF NOT EXISTS "user_follows_followingId_idx"
  ON "user_follows"("followingId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_follows_followerId_fkey'
  ) THEN
    ALTER TABLE "user_follows"
      ADD CONSTRAINT "user_follows_followerId_fkey"
      FOREIGN KEY ("followerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_follows_followingId_fkey'
  ) THEN
    ALTER TABLE "user_follows"
      ADD CONSTRAINT "user_follows_followingId_fkey"
      FOREIGN KEY ("followingId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
