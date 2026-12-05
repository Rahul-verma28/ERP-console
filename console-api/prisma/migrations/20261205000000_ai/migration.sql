-- AI phase 1 (AI & Automation design): what each plan allows in AI, signed into the licence as
-- its `ai` block, and the versioned AI routing config (providers, models, task profiles) the
-- Console signs for every ERP installation.

ALTER TABLE "plans" ADD COLUMN "ai" JSONB NOT NULL DEFAULT '{"creditsPerMonth":0,"features":[],"qualities":["economy"],"byok":false}';

-- Approved 1 Dec 2026 (D-AI1, D-AI2 revised): Free 50 a month on free models, Standard 1,000,
-- Professional 5,000, Enterprise 20,000 with its own key allowed. AI opens on every plan.
UPDATE "plans" SET "ai" = '{"creditsPerMonth":50,"features":["assistant","search"],"qualities":["free"],"byok":false}' WHERE "key" = 'free';
UPDATE "plans" SET "ai" = '{"creditsPerMonth":1000,"features":["assistant","search","capture","drafting"],"qualities":["economy","balanced"],"byok":false}' WHERE "key" = 'standard';
UPDATE "plans" SET "ai" = '{"creditsPerMonth":5000,"features":["assistant","capture","search","voice","insights","drafting"],"qualities":["economy","balanced","best"],"byok":false}' WHERE "key" = 'professional';
UPDATE "plans" SET "ai" = '{"creditsPerMonth":20000,"features":["assistant","capture","search","voice","insights","drafting"],"qualities":["economy","balanced","best"],"byok":true}' WHERE "key" = 'enterprise';
UPDATE "plans" SET "modules" = array_append("modules", 'ai') WHERE NOT ('ai' = ANY("modules"));
UPDATE "plans" SET "limits" = jsonb_set("limits", '{aiCredits}', to_jsonb(("ai"->>'creditsPerMonth')::int));

CREATE TABLE "ai_routings" (
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "token" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_routings_pkey" PRIMARY KEY ("version")
);
