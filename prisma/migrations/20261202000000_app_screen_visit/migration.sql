-- Additive: screen visits inside app usage sessions, sent by the mobile app
-- with each session (POST /api/app/usage), for Reports → App Tab Activity.
-- New table only; nothing existing changes. Safe to re-run.

CREATE TABLE IF NOT EXISTS "public"."AppScreenVisit" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "appUserId" TEXT,
    "screen" TEXT NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "activeMs" INTEGER NOT NULL,
    "idleMs" INTEGER NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppScreenVisit_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AppScreenVisit_deviceId_sessionId_seq_key" ON "public"."AppScreenVisit"("deviceId", "sessionId", "seq");
CREATE INDEX IF NOT EXISTS "AppScreenVisit_enteredAt_idx" ON "public"."AppScreenVisit"("enteredAt");
CREATE INDEX IF NOT EXISTS "AppScreenVisit_appUserId_enteredAt_idx" ON "public"."AppScreenVisit"("appUserId", "enteredAt");
