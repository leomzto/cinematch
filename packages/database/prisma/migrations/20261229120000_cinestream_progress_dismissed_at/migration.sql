-- AlterTable
ALTER TABLE "cinestream_playback_progress" ADD COLUMN IF NOT EXISTS "dismissedAt" TIMESTAMP(3);
