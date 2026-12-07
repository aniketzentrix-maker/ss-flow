-- Customer payment type (CASH | CREDIT) + optional default advance for cash customers.
ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "customer_type" TEXT NOT NULL DEFAULT 'CREDIT',
  ADD COLUMN IF NOT EXISTS "default_advance_amount" DECIMAL(18, 2);

ALTER TABLE "leads"
  ADD COLUMN IF NOT EXISTS "customer_type" TEXT NOT NULL DEFAULT 'CREDIT';
