ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "Notification_userId_deletedAt_readAt_createdAt_idx" ON "Notification"("userId", "deletedAt", "readAt", "createdAt");
