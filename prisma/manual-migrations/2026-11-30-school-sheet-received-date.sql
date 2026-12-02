-- Olympiad entry close-off: the date a school's exam answer sheets were
-- received (from the dispatch department's sheet, uploaded on dashboard →
-- Schools → Sheet Received Dates). Olympiad video uploads for that school stop
-- after this date + 10 days (see src/lib/olympiadEntryClose.ts). Null = no
-- date yet = Olympiad entries stay open.
--
-- ADDITIVE ONLY: one new nullable column. No existing column, row or table is
-- changed or removed. IF NOT EXISTS makes it safe to re-run.
--
-- Run this BEFORE deploying the code: Prisma reads every School column by
-- default, so the new code fails on School queries until the column exists.
--
-- Run with:  npx prisma db execute --file prisma/manual-migrations/2026-11-30-school-sheet-received-date.sql --schema prisma/schema.prisma
-- NEVER `prisma db push` / `npm run db:sync`: the databases have tables that are
-- not in schema.prisma, and db push would drop them.

ALTER TABLE "public"."School" ADD COLUMN IF NOT EXISTS "sheetReceivedDate" TIMESTAMP(3);
