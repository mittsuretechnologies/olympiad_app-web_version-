-- Dashboard → Binku → Learn: the topics in Learn with Me in the Mittmee app. Safe to run more than once.
CREATE TABLE IF NOT EXISTS "public"."BinkuLearnTopic" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "builtin" TEXT,
  "palette" JSONB NOT NULL,
  "imageUrl" TEXT,
  "audioUrl" TEXT,
  "durationSec" DOUBLE PRECISION,
  "cards" JSONB NOT NULL DEFAULT '[]',
  "comingSoon" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BinkuLearnTopic_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BinkuLearnTopic_builtin_key" ON "public"."BinkuLearnTopic"("builtin");
CREATE INDEX IF NOT EXISTS "BinkuLearnTopic_isActive_sortOrder_idx" ON "public"."BinkuLearnTopic"("isActive", "sortOrder");

-- The two topics made inside the app (learn.config.js), so they can be renamed, hidden and reordered here.
INSERT INTO "public"."BinkuLearnTopic" ("id", "title", "builtin", "palette", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid()::text, 'Alphabets', 'alphabets', '{"fill":"#DFBCFC","rim":"#F1DEFF","deep":"#A67AEE","button":"#843CF9","color":"#4B2A94"}', 10, now()),
  (gen_random_uuid()::text, 'Counting', 'counting', '{"fill":"#CDF7B9","rim":"#E8FFDD","deep":"#86DB6C","button":"#12C42B","color":"#1F6B3A"}', 20, now())
ON CONFLICT ("builtin") DO NOTHING;
