-- Unfinished signups: people who verified their mobile on the ERP but did not make the workspace
CREATE TABLE "signup_leads" (
    "id" UUID NOT NULL,
    "deployment" TEXT NOT NULL DEFAULT 'cloud-dev',
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'verified',
    "business_name" TEXT,
    "gstin" TEXT,
    "state_code" TEXT,
    "business_type" TEXT,
    "industry" TEXT,
    "team_size" TEXT,
    "branches" TEXT,
    "goals" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "referral_code" TEXT,
    "status" TEXT NOT NULL DEFAULT 'new',
    "note" TEXT,
    "contacted_by_id" UUID,
    "contacted_at" TIMESTAMPTZ,
    "business_id" UUID,
    "completed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "signup_leads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "signup_leads_mobile_key" ON "signup_leads"("mobile");
CREATE INDEX "signup_leads_completed_at_status_updated_at_idx" ON "signup_leads"("completed_at", "status", "updated_at");
CREATE INDEX "signup_leads_referral_code_idx" ON "signup_leads"("referral_code");
