-- CreateTable
CREATE TABLE IF NOT EXISTS "external_rating_cache" (
    "id" SERIAL NOT NULL,
    "imdbId" TEXT NOT NULL,
    "tmdbId" INTEGER,
    "mediaType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ratings" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "external_rating_cache_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "external_rating_cache_imdbId_mediaType_key" ON "external_rating_cache"("imdbId", "mediaType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "external_rating_cache_tmdbId_mediaType_idx" ON "external_rating_cache"("tmdbId", "mediaType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "external_rating_cache_fetchedAt_idx" ON "external_rating_cache"("fetchedAt");
