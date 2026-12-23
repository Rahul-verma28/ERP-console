-- A partner's client asking for extra AI credits from its ERP
CREATE TABLE "ai_credit_asks" (
    "business_id" UUID NOT NULL,
    "credits" INTEGER NOT NULL,
    "asked_by" TEXT NOT NULL,
    "asked_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_credit_asks_pkey" PRIMARY KEY ("business_id"),
    CONSTRAINT "ai_credit_asks_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
