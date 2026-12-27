-- Additive migration: ensure tv_pair_sessions exists and add collection_cover_blobs
-- for persistent custom collection covers on serverless deployments.

CREATE TABLE IF NOT EXISTS "tv_pair_sessions" (
    "code" VARCHAR(6) NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "sign_in_token" TEXT,
    "user_id" TEXT,
    "display_name" TEXT,
    "email" TEXT,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tv_pair_sessions_pkey" PRIMARY KEY ("code")
);

CREATE TABLE IF NOT EXISTS "collection_cover_blobs" (
    "key" VARCHAR(80) NOT NULL,
    "mime_type" VARCHAR(32) NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "collection_cover_blobs_pkey" PRIMARY KEY ("key")
);
