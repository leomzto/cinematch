-- AlterTable
ALTER TABLE "Content"
ADD COLUMN IF NOT EXISTS "watchmodeId" INTEGER,
ADD COLUMN IF NOT EXISTS "watchmodeCheckedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "StreamingProvider"
ADD COLUMN IF NOT EXISTS "sourceType" TEXT,
ADD COLUMN IF NOT EXISTS "regions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN IF NOT EXISTS "isWatchmode" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "ContentAvailability"
ADD COLUMN IF NOT EXISTS "webUrl" TEXT,
ADD COLUMN IF NOT EXISTS "format" TEXT,
ADD COLUMN IF NOT EXISTS "price" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE IF NOT EXISTS "watchmode_cache" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchmode_cache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "watchmode_cache_kind_updatedAt_idx" ON "watchmode_cache"("kind", "updatedAt");

-- Remove legacy TMDB availability and unreferenced TMDB providers so Watchmode starts clean
DELETE FROM "ContentAvailability";
DELETE FROM "StreamingProvider"
WHERE "id" NOT IN (SELECT DISTINCT "providerId" FROM "UserStreamingProvider");
