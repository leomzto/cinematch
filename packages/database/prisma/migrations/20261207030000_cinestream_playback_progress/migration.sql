-- Non-destructive additive migration for CineStream Playback Progress sync across devices

CREATE TABLE IF NOT EXISTS "cinestream_playback_progress" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "contentId" INTEGER NOT NULL,
  "mediaType" "ContentType" NOT NULL,
  "title" TEXT NOT NULL,
  "posterPath" TEXT,
  "backdropPath" TEXT,
  "seasonNumber" INTEGER NOT NULL DEFAULT 0,
  "episodeNumber" INTEGER NOT NULL DEFAULT 0,
  "positionSeconds" INTEGER NOT NULL DEFAULT 0,
  "durationSeconds" INTEGER NOT NULL DEFAULT 0,
  "completed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "cinestream_playback_progress_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cinestream_playback_progress_userId_contentId_seasonNumber_episodeNumber_key"
  ON "cinestream_playback_progress"("userId", "contentId", "seasonNumber", "episodeNumber");

CREATE INDEX IF NOT EXISTS "cinestream_playback_progress_userId_updatedAt_idx"
  ON "cinestream_playback_progress"("userId", "updatedAt" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cinestream_playback_progress_userId_fkey') THEN
    ALTER TABLE "cinestream_playback_progress"
      ADD CONSTRAINT "cinestream_playback_progress_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cinestream_playback_progress_contentId_fkey') THEN
    ALTER TABLE "cinestream_playback_progress"
      ADD CONSTRAINT "cinestream_playback_progress_contentId_fkey"
      FOREIGN KEY ("contentId") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
