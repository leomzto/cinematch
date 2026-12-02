-- Non-destructive migration for Trakt metrics, generic external API cache, and optional Trakt OAuth connection

ALTER TABLE "Content"
  ADD COLUMN IF NOT EXISTS "traktId" INTEGER,
  ADD COLUMN IF NOT EXISTS "traktSlug" TEXT,
  ADD COLUMN IF NOT EXISTS "traktRating" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "traktVotes" INTEGER,
  ADD COLUMN IF NOT EXISTS "traktWatchers" INTEGER,
  ADD COLUMN IF NOT EXISTS "traktUpdatedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Content_type_traktId_idx" ON "Content"("type", "traktId");

CREATE TABLE IF NOT EXISTS "external_api_cache" (
  "key" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "external_api_cache_pkey" PRIMARY KEY ("key")
);

CREATE INDEX IF NOT EXISTS "external_api_cache_provider_kind_idx" ON "external_api_cache"("provider", "kind");
CREATE INDEX IF NOT EXISTS "external_api_cache_expiresAt_idx" ON "external_api_cache"("expiresAt");

CREATE TABLE IF NOT EXISTS "trakt_connections" (
  "userId" UUID NOT NULL,
  "traktUsername" TEXT,
  "traktSlug" TEXT,
  "accessToken" TEXT NOT NULL,
  "refreshToken" TEXT,
  "scope" TEXT,
  "expiresAt" TIMESTAMP(3),
  "lastSyncedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "trakt_connections_pkey" PRIMARY KEY ("userId")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'trakt_connections_userId_fkey'
  ) THEN
    ALTER TABLE "trakt_connections"
      ADD CONSTRAINT "trakt_connections_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
