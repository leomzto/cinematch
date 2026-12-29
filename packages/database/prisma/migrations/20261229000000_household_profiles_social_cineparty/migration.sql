-- Additive migration for HouseholdProfile, TitleReview, and CinePartySession

CREATE TABLE IF NOT EXISTS "household_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "avatar_key" VARCHAR(32) NOT NULL DEFAULT 'classic',
    "is_kids" BOOLEAN NOT NULL DEFAULT false,
    "max_br_age" INTEGER,
    "pin_hash" TEXT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "household_profiles_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "household_profiles_user_id_idx" ON "household_profiles"("user_id");

DO $$ BEGIN
    ALTER TABLE "household_profiles" ADD CONSTRAINT "household_profiles_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "title_reviews" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "content_id" INTEGER NOT NULL,
    "rating" INTEGER,
    "body" TEXT NOT NULL,
    "has_spoiler" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "title_reviews_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "title_reviews_user_id_content_id_key" ON "title_reviews"("user_id", "content_id");
CREATE INDEX IF NOT EXISTS "title_reviews_content_id_created_at_idx" ON "title_reviews"("content_id", "created_at" DESC);

DO $$ BEGIN
    ALTER TABLE "title_reviews" ADD CONSTRAINT "title_reviews_user_id_fkey"
        FOREIGN KEY ("user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "title_reviews" ADD CONSTRAINT "title_reviews_content_id_fkey"
        FOREIGN KEY ("content_id") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

CREATE TABLE IF NOT EXISTS "cineparty_sessions" (
    "code" VARCHAR(12) NOT NULL,
    "host_user_id" UUID NOT NULL,
    "content_id" INTEGER NOT NULL,
    "season_number" INTEGER,
    "episode_number" INTEGER,
    "is_playing" BOOLEAN NOT NULL DEFAULT false,
    "position_seconds" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "last_reaction" VARCHAR(32),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "cineparty_sessions_pkey" PRIMARY KEY ("code")
);

CREATE INDEX IF NOT EXISTS "cineparty_sessions_host_user_id_idx" ON "cineparty_sessions"("host_user_id");
CREATE INDEX IF NOT EXISTS "cineparty_sessions_expires_at_idx" ON "cineparty_sessions"("expires_at");

DO $$ BEGIN
    ALTER TABLE "cineparty_sessions" ADD CONSTRAINT "cineparty_sessions_host_user_id_fkey"
        FOREIGN KEY ("host_user_id") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "cineparty_sessions" ADD CONSTRAINT "cineparty_sessions_content_id_fkey"
        FOREIGN KEY ("content_id") REFERENCES "Content"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
