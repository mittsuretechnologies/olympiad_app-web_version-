-- Rejected Olympiad video follow-up (dashboard → Moderation → Rejected
-- Follow-up). Two new tables: the follow-up per rejected video, and its
-- timeline of calls / remarks.
--
-- ADDITIVE ONLY: two new tables. No existing column, row or table is changed
-- or removed. IF NOT EXISTS / duplicate guards make it safe to re-run.
--
-- Run with:  npx prisma db execute --file prisma/manual-migrations/2026-12-01-rejected-video-follow-up.sql --schema prisma/schema.prisma
-- NEVER `prisma db push` / `npm run db:sync`: the databases have tables that are
-- not in schema.prisma, and db push would drop them.

CREATE TABLE IF NOT EXISTS "public"."RejectedVideoFollowUp" (
    "id"                TEXT         NOT NULL,
    "videoId"           TEXT         NOT NULL,
    "status"            TEXT         NOT NULL DEFAULT 'OPEN',
    "closeOutcome"      TEXT,
    "attempts"          INTEGER      NOT NULL DEFAULT 0,
    "lastContactAt"     TIMESTAMP(3),
    "lastContactResult" TEXT,
    "nextFollowUpAt"    TIMESTAMP(3),
    "closedAt"          TIMESTAMP(3),
    "closedById"        TEXT,
    "closedByName"      TEXT,
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"         TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RejectedVideoFollowUp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "RejectedVideoFollowUp_videoId_key" ON "public"."RejectedVideoFollowUp"("videoId");
CREATE INDEX IF NOT EXISTS "RejectedVideoFollowUp_status_idx" ON "public"."RejectedVideoFollowUp"("status");

CREATE TABLE IF NOT EXISTS "public"."RejectedVideoFollowUpNote" (
    "id"            TEXT         NOT NULL,
    "followUpId"    TEXT         NOT NULL,
    "kind"          TEXT         NOT NULL,
    "contactResult" TEXT,
    "remark"        TEXT,
    "authorId"      TEXT         NOT NULL,
    "authorRole"    TEXT         NOT NULL,
    "authorName"    TEXT,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RejectedVideoFollowUpNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "RejectedVideoFollowUpNote_followUpId_createdAt_idx"
    ON "public"."RejectedVideoFollowUpNote"("followUpId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "public"."RejectedVideoFollowUp"
    ADD CONSTRAINT "RejectedVideoFollowUp_videoId_fkey"
    FOREIGN KEY ("videoId") REFERENCES "public"."Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "public"."RejectedVideoFollowUpNote"
    ADD CONSTRAINT "RejectedVideoFollowUpNote_followUpId_fkey"
    FOREIGN KEY ("followUpId") REFERENCES "public"."RejectedVideoFollowUp"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
