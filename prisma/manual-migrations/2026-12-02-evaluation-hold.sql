-- Evaluation HOLD (dashboard → Evaluator → Held Videos). An evaluator who
-- can't decide the marks puts the video on hold with a remark; management
-- discusses it and either scores it or sends a message back to the evaluator.
-- Two new tables: the hold per video, and its timeline of remarks / messages.
--
-- ADDITIVE ONLY: two new tables. No existing column, row or table is changed
-- or removed. IF NOT EXISTS / duplicate guards make it safe to re-run.
--
-- Run this BEFORE deploying the code (the evaluation queue reads these tables).
--
-- Run with:  npx prisma db execute --file prisma/manual-migrations/2026-12-02-evaluation-hold.sql --schema prisma/schema.prisma
-- NEVER `prisma db push` / `npm run db:sync`: the databases have tables that are
-- not in schema.prisma, and db push would drop them.

CREATE TABLE IF NOT EXISTS "public"."EvaluationHold" (
    "id"             TEXT         NOT NULL,
    "videoId"        TEXT         NOT NULL,
    "status"         TEXT         NOT NULL DEFAULT 'OPEN',
    "reason"         TEXT         NOT NULL,
    "heldById"       TEXT         NOT NULL,
    "heldByName"     TEXT,
    "resolvedAt"     TIMESTAMP(3),
    "resolvedById"   TEXT,
    "resolvedByName" TEXT,
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EvaluationHold_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "EvaluationHold_videoId_key" ON "public"."EvaluationHold"("videoId");
CREATE INDEX IF NOT EXISTS "EvaluationHold_status_idx" ON "public"."EvaluationHold"("status");

CREATE TABLE IF NOT EXISTS "public"."EvaluationHoldNote" (
    "id"         TEXT         NOT NULL,
    "holdId"     TEXT         NOT NULL,
    "kind"       TEXT         NOT NULL,
    "message"    TEXT,
    "authorId"   TEXT         NOT NULL,
    "authorRole" TEXT         NOT NULL,
    "authorName" TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EvaluationHoldNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "EvaluationHoldNote_holdId_createdAt_idx"
    ON "public"."EvaluationHoldNote"("holdId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "public"."EvaluationHold"
    ADD CONSTRAINT "EvaluationHold_videoId_fkey"
    FOREIGN KEY ("videoId") REFERENCES "public"."Video"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "public"."EvaluationHoldNote"
    ADD CONSTRAINT "EvaluationHoldNote_holdId_fkey"
    FOREIGN KEY ("holdId") REFERENCES "public"."EvaluationHold"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
