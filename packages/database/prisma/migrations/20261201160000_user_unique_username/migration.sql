ALTER TABLE "User" ADD COLUMN "username" TEXT;

DO $$
DECLARE
  rec RECORD;
  base_handle TEXT;
  candidate TEXT;
  suffix INT;
BEGIN
  FOR rec IN SELECT id, email FROM "User" ORDER BY "createdAt" ASC, id ASC LOOP
    base_handle := lower(regexp_replace(split_part(rec.email, '@', 1), '[^a-zA-Z0-9_]', '_', 'g'));
    base_handle := regexp_replace(base_handle, '_+', '_', 'g');
    base_handle := trim(both '_' from base_handle);
    IF length(base_handle) < 3 THEN
      base_handle := 'user_' || substring(replace(rec.id::text, '-', '') from 1 for 6);
    END IF;
    base_handle := left(base_handle, 24);
    candidate := base_handle;
    suffix := 1;
    WHILE EXISTS (SELECT 1 FROM "User" WHERE lower("username") = lower(candidate)) LOOP
      candidate := left(base_handle, 24 - length('_' || suffix::text)) || '_' || suffix::text;
      suffix := suffix + 1;
    END LOOP;
    UPDATE "User" SET "username" = candidate WHERE id = rec.id;
  END LOOP;
END $$;

ALTER TABLE "User" ALTER COLUMN "username" SET NOT NULL;
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "User_username_lower_key" ON "User"(LOWER("username"));
