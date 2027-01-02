CREATE TABLE "lead_transfers" (
    "lead_id" UUID NOT NULL REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY ("lead_id", "user_id")
);
CREATE INDEX "lead_transfers_user_id_idx" ON "lead_transfers"("user_id");
