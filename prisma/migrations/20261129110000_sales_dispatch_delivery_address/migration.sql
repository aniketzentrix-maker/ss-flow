-- Confirmed ship-to address on sales orders and shipments (trading dispatch from SO page).
ALTER TABLE "sales_orders" ADD COLUMN IF NOT EXISTS "delivery_address" TEXT;
ALTER TABLE "shipments" ADD COLUMN IF NOT EXISTS "delivery_address" TEXT;
