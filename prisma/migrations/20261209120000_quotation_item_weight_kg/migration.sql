-- Manual weight shown on customer quotation (filled at send time; blank by default).
ALTER TABLE "quotation_items" ADD COLUMN IF NOT EXISTS "weight_kg" DECIMAL(18,3);
