-- A plan's AI block holds only its credits a month
ALTER TABLE "plans" ALTER COLUMN "ai" SET DEFAULT '{"creditsPerMonth":0}';
UPDATE "plans" SET "ai" = jsonb_build_object('creditsPerMonth', COALESCE(("ai"->>'creditsPerMonth')::int, 0));
