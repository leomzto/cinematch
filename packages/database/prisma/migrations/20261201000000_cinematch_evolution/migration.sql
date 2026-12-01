-- 1. Ampliar escala de avaliação de 1..5 para 1..6 baldes nas 5 CHECK constraints de rating
-- cinematch-allow-manual-drop: CHECK:UserContent.UserContent_rating_check reason=Ampliando escala de avaliacao de 1..5 para 1..6 baldes
ALTER TABLE "UserContent" DROP CONSTRAINT "UserContent_rating_check";
ALTER TABLE "UserContent"
  ADD CONSTRAINT "UserContent_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 6));

-- cinematch-allow-manual-drop: CHECK:WatchSession.WatchSession_rating_check reason=Ampliando escala de avaliacao de 1..5 para 1..6 baldes
ALTER TABLE "WatchSession" DROP CONSTRAINT "WatchSession_rating_check";
ALTER TABLE "WatchSession"
  ADD CONSTRAINT "WatchSession_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 6));

-- cinematch-allow-manual-drop: CHECK:UserEpisodeProgress.UserEpisodeProgress_rating_check reason=Ampliando escala de avaliacao de 1..5 para 1..6 baldes
ALTER TABLE "UserEpisodeProgress" DROP CONSTRAINT "UserEpisodeProgress_rating_check";
ALTER TABLE "UserEpisodeProgress"
  ADD CONSTRAINT "UserEpisodeProgress_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 6));

-- cinematch-allow-manual-drop: CHECK:UserSeasonRating.UserSeasonRating_rating_check reason=Ampliando escala de avaliacao de 1..5 para 1..6 baldes
ALTER TABLE "UserSeasonRating" DROP CONSTRAINT "UserSeasonRating_rating_check";
ALTER TABLE "UserSeasonRating"
  ADD CONSTRAINT "UserSeasonRating_rating_check"
  CHECK ("rating" >= 1 AND "rating" <= 6);

-- cinematch-allow-manual-drop: CHECK:Activity.Activity_rating_check reason=Ampliando escala de avaliacao de 1..5 para 1..6 baldes
ALTER TABLE "Activity" DROP CONSTRAINT "Activity_rating_check";
ALTER TABLE "Activity"
  ADD CONSTRAINT "Activity_rating_check"
  CHECK ("rating" IS NULL OR ("rating" >= 1 AND "rating" <= 6));

-- 2. OnboardingStatus em UserSettings + backfill seguro para usuários existentes com histórico
CREATE TYPE "OnboardingStatus" AS ENUM ('PENDING', 'COMPLETED', 'SKIPPED');

ALTER TABLE "UserSettings"
  ADD COLUMN "onboardingStatus" "OnboardingStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "onboardingCompletedAt" TIMESTAMP(3);

UPDATE "UserSettings" AS us
SET
  "onboardingStatus" = 'COMPLETED'::"OnboardingStatus",
  "onboardingCompletedAt" = NOW()
WHERE EXISTS (
  SELECT 1 FROM "UserContent" uc WHERE uc."userId" = us."userId"
) OR EXISTS (
  SELECT 1 FROM "Swipe" s WHERE s."userId" = us."userId"
);

-- 3. Auto-fechamento em CoopRoom
ALTER TABLE "CoopRoom" ADD COLUMN "autoCloseAt" TIMESTAMP(3);

CREATE INDEX "CoopRoom_status_autoCloseAt_idx" ON "CoopRoom"("status", "autoCloseAt");

-- 4. CoopVoteAction em CoopVote + backfill + CHECK de consistência com liked
CREATE TYPE "CoopVoteAction" AS ENUM ('LIKE', 'DISLIKE', 'SKIP');

ALTER TABLE "CoopVote" ADD COLUMN "action" "CoopVoteAction";

UPDATE "CoopVote"
SET "action" = CASE WHEN "liked" THEN 'LIKE'::"CoopVoteAction" ELSE 'DISLIKE'::"CoopVoteAction" END;

ALTER TABLE "CoopVote"
  ALTER COLUMN "action" SET NOT NULL,
  ALTER COLUMN "action" SET DEFAULT 'DISLIKE'::"CoopVoteAction";

ALTER TABLE "CoopVote"
  ADD CONSTRAINT "CoopVote_liked_action_check"
  CHECK (("liked" = true AND "action" = 'LIKE'::"CoopVoteAction") OR ("liked" = false AND "action" <> 'LIKE'::"CoopVoteAction"));

-- 5. Campos de controle de skip/criação em CoopRoundContent
ALTER TABLE "CoopRoundContent"
  ADD COLUMN "addedBySkip" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
