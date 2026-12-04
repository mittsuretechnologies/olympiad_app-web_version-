-- Binku module (Dashboard → Binku): scheduled looks for Binku in the Mittmee app.
--
-- Additive only: creates the new "BinkuTheme" table and its index. No existing
-- table, column or row is touched. Every statement is guarded, so running it
-- twice is harmless. The "Show Binku on Home" switch needs no migration: it is
-- one row in the existing "AppSetting" table (key 'binku.showOnHome'), created
-- the first time it is saved from the dashboard.

BEGIN;

CREATE TABLE IF NOT EXISTS "public"."BinkuTheme" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "priority" INTEGER NOT NULL DEFAULT 0,
    "config" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BinkuTheme_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BinkuTheme_isActive_startsAt_endsAt_idx"
    ON "public"."BinkuTheme"("isActive", "startsAt", "endsAt");

COMMIT;
