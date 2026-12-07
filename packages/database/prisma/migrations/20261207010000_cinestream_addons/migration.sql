-- Non-destructive additive migration for CineStream Add-ons Platform (Stremio + Native)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CineStreamAddonProtocol') THEN
    CREATE TYPE "CineStreamAddonProtocol" AS ENUM ('STREMIO', 'CINESTREAM_NATIVE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CineStreamAddonTrustLevel') THEN
    CREATE TYPE "CineStreamAddonTrustLevel" AS ENUM ('OFFICIAL', 'GLOBAL_DEFAULT', 'VERIFIED', 'COMMUNITY', 'BLOCKED');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CineStreamAddonStatus') THEN
    CREATE TYPE "CineStreamAddonStatus" AS ENUM ('ACTIVE', 'PENDING_CONFIGURATION', 'UNAVAILABLE', 'BLOCKED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "cinestream_addons" (
  "id" UUID NOT NULL,
  "addonKey" TEXT NOT NULL,
  "manifestId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "version" TEXT NOT NULL,
  "description" TEXT,
  "logoUrl" TEXT,
  "protocol" "CineStreamAddonProtocol" NOT NULL DEFAULT 'STREMIO',
  "trustLevel" "CineStreamAddonTrustLevel" NOT NULL DEFAULT 'COMMUNITY',
  "status" "CineStreamAddonStatus" NOT NULL DEFAULT 'ACTIVE',
  "isGlobalDefault" BOOLEAN NOT NULL DEFAULT false,
  "isBlocked" BOOLEAN NOT NULL DEFAULT false,
  "blockReason" TEXT,
  "ownerUserId" UUID,
  "manifestUrlEnc" TEXT,
  "manifestHost" TEXT,
  "manifestCache" JSONB,
  "lastSyncedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "cinestream_addons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "user_cinestream_addon_preferences" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "addonId" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "priority" INTEGER NOT NULL DEFAULT 100,
  "configEnc" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "user_cinestream_addon_preferences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cinestream_addons_addonKey_key" ON "cinestream_addons"("addonKey");
CREATE INDEX IF NOT EXISTS "cinestream_addons_isGlobalDefault_isBlocked_idx" ON "cinestream_addons"("isGlobalDefault", "isBlocked");
CREATE INDEX IF NOT EXISTS "cinestream_addons_ownerUserId_idx" ON "cinestream_addons"("ownerUserId");
CREATE INDEX IF NOT EXISTS "cinestream_addons_manifestId_idx" ON "cinestream_addons"("manifestId");

CREATE UNIQUE INDEX IF NOT EXISTS "user_cinestream_addon_preferences_userId_addonId_key" ON "user_cinestream_addon_preferences"("userId", "addonId");
CREATE INDEX IF NOT EXISTS "user_cinestream_addon_preferences_userId_enabled_idx" ON "user_cinestream_addon_preferences"("userId", "enabled");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cinestream_addons_ownerUserId_fkey') THEN
    ALTER TABLE "cinestream_addons"
      ADD CONSTRAINT "cinestream_addons_ownerUserId_fkey"
      FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_cinestream_addon_preferences_userId_fkey') THEN
    ALTER TABLE "user_cinestream_addon_preferences"
      ADD CONSTRAINT "user_cinestream_addon_preferences_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_cinestream_addon_preferences_addonId_fkey') THEN
    ALTER TABLE "user_cinestream_addon_preferences"
      ADD CONSTRAINT "user_cinestream_addon_preferences_addonId_fkey"
      FOREIGN KEY ("addonId") REFERENCES "cinestream_addons"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
