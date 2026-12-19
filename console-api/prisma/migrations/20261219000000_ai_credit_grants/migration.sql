-- Extra AI credits: a credits order buys them, or Admin gives them free
ALTER TABLE "orders" ADD COLUMN "ai_credits" INTEGER;

CREATE TABLE "ai_credit_grants" (
    "id" UUID NOT NULL,
    "business_id" UUID NOT NULL,
    "credits" INTEGER NOT NULL,
    "order_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_credit_grants_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ai_credit_grants_order_id_key" ON "ai_credit_grants"("order_id");
CREATE INDEX "ai_credit_grants_business_id_idx" ON "ai_credit_grants"("business_id");
ALTER TABLE "ai_credit_grants" ADD CONSTRAINT "ai_credit_grants_business_id_fkey" FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
