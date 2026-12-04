-- Binku module (Dashboard → Binku → Reminders): which reminders appeared on children's phones and
-- whether the child came back.
--
-- Additive only: creates the new "BinkuReminderEvent" table and its indexes. No existing table,
-- column or row is touched. Every statement is guarded, so running it twice is harmless. The reminder
-- settings themselves need no migration: one row in "AppSetting" (key 'binku.reminders').

BEGIN;

CREATE TABLE IF NOT EXISTS "public"."BinkuReminderEvent" (
    "id" TEXT NOT NULL,
    "appUserId" TEXT NOT NULL,
    "messageIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "shownAt" TIMESTAMP(3) NOT NULL,
    "openedAt" TIMESTAMP(3),
    "openedVia" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BinkuReminderEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BinkuReminderEvent_appUserId_shownAt_messageIndex_key"
    ON "public"."BinkuReminderEvent"("appUserId", "shownAt", "messageIndex");

CREATE INDEX IF NOT EXISTS "BinkuReminderEvent_shownAt_idx"
    ON "public"."BinkuReminderEvent"("shownAt");

COMMIT;
