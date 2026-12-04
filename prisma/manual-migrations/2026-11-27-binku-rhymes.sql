-- Dashboard → Binku → Rhymes: the rhymes Binku sings in the Mittmee app.
-- Safe to run more than once.
CREATE TABLE IF NOT EXISTS "public"."BinkuRhyme" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "icon" TEXT NOT NULL,
  "glow" TEXT NOT NULL,
  "builtin" TEXT,
  "audioUrl" TEXT,
  "durationSec" DOUBLE PRECISION,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BinkuRhyme_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "BinkuRhyme_builtin_key" ON "public"."BinkuRhyme"("builtin");
CREATE INDEX IF NOT EXISTS "BinkuRhyme_language_isActive_sortOrder_idx" ON "public"."BinkuRhyme"("language", "isActive", "sortOrder");

-- The rhymes already inside the app (rhymes.config.js), so they can be renamed, hidden and reordered here too.
INSERT INTO "public"."BinkuRhyme" ("id", "title", "language", "icon", "glow", "builtin", "sortOrder", "updatedAt") VALUES
  (gen_random_uuid()::text, '1, 2, 3, 4, 5', 'english', '🐟', '#3DE0D2', 'one_two_three', 10, now()),
  (gen_random_uuid()::text, 'One Two Buckle My Shoe', 'english', '👟', '#FF7AB6', 'buckle_my_shoe', 20, now()),
  (gen_random_uuid()::text, 'Traffic Light', 'english', '🚦', '#FF5E5E', 'traffic_light', 30, now()),
  (gen_random_uuid()::text, 'Hickory Dickory Dock', 'english', '🐭', '#B39CFF', 'hickory_dickory_dock', 40, now()),
  (gen_random_uuid()::text, 'Mummy and Daddy', 'english', '👨‍👩‍👧', '#FF8FA3', 'mummy_and_daddy', 50, now()),
  (gen_random_uuid()::text, 'Number Rhyme', 'english', '🔢', '#5CC8FF', 'number_rhyme', 60, now()),
  (gen_random_uuid()::text, 'I''m a Little Teapot', 'english', '🫖', '#FFB347', 'little_teapot', 70, now()),
  (gen_random_uuid()::text, 'Rain on the Green Grass', 'english', '🌧️', '#6EE07A', 'rain_on_the_green_grass', 80, now()),
  (gen_random_uuid()::text, 'Cobbler, Cobbler', 'english', '👞', '#C9A27A', 'cobbler_cobbler', 90, now()),
  (gen_random_uuid()::text, 'Thank You God', 'english', '🙏', '#FFD966', 'thank_you_god', 100, now()),
  (gen_random_uuid()::text, 'बतख के बच्चे', 'hindi', '🦆', '#4DC9FF', 'batakh', 10, now()),
  (gen_random_uuid()::text, 'हमारी विनती', 'hindi', '🙏', '#FFC94D', 'hamari_vinti', 20, now()),
  (gen_random_uuid()::text, 'भालू', 'hindi', '🐻', '#E0A060', 'bhalu', 30, now()),
  (gen_random_uuid()::text, 'आलू कचालू', 'hindi', '🥔', '#D9B26F', 'aalu_kachalu', 40, now()),
  (gen_random_uuid()::text, 'बिल्ली मौसी', 'hindi', '🐱', '#FF9F43', 'billi_mausi', 50, now()),
  (gen_random_uuid()::text, 'आम', 'hindi', '🥭', '#FFB627', 'aam', 60, now()),
  (gen_random_uuid()::text, 'बंदर मामा', 'hindi', '🐒', '#C98B5B', 'bandar_mama', 70, now()),
  (gen_random_uuid()::text, 'मेंढक और तितली', 'hindi', '🐸', '#7ED957', 'mendak_aur_titli', 80, now()),
  (gen_random_uuid()::text, 'तितली', 'hindi', '🦋', '#5CC8FF', 'titli', 90, now()),
  (gen_random_uuid()::text, 'मेरा बस्ता', 'hindi', '🎒', '#FF6B8B', 'mera_basta', 100, now())
ON CONFLICT ("builtin") DO NOTHING;
