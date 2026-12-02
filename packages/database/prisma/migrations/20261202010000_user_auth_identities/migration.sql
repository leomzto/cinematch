-- Additive non-destructive migration allowing a single User to link multiple verified Auth0 providers

CREATE TABLE IF NOT EXISTS "UserAuthIdentity" (
  "id" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "auth0Sub" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "UserAuthIdentity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserAuthIdentity_auth0Sub_key" ON "UserAuthIdentity"("auth0Sub");
CREATE UNIQUE INDEX IF NOT EXISTS "UserAuthIdentity_userId_provider_key" ON "UserAuthIdentity"("userId", "provider");
CREATE INDEX IF NOT EXISTS "UserAuthIdentity_userId_idx" ON "UserAuthIdentity"("userId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'UserAuthIdentity_userId_fkey'
  ) THEN
    ALTER TABLE "UserAuthIdentity"
      ADD CONSTRAINT "UserAuthIdentity_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "UserAuthIdentity" ("id", "userId", "auth0Sub", "provider", "createdAt")
SELECT
  gen_random_uuid(),
  u."id",
  u."auth0Sub",
  COALESCE(NULLIF(split_part(u."auth0Sub", '|', 1), ''), 'unknown'),
  CURRENT_TIMESTAMP
FROM "User" u
WHERE u."auth0Sub" IS NOT NULL
ON CONFLICT DO NOTHING;
