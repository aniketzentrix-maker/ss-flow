ALTER TABLE "goods_receipts"
  ADD COLUMN "invoice_no" TEXT,
  ADD COLUMN "invoice_date" Date,
  ADD COLUMN "challan_no" TEXT,
  ADD COLUMN "freight" Decimal(18, 2),
  ADD COLUMN "handling" Decimal(18, 2),
  ADD COLUMN "other_charges" Decimal(18, 2);
ALTER TABLE "goods_receipt_items"
  ADD COLUMN "internal_batch_no" TEXT,
  ADD COLUMN "gross_kg" Decimal(18, 3),
  ADD COLUMN "tare_kg" Decimal(18, 3),
  ADD COLUMN "inner_diameter" Decimal(18, 3),
  ADD COLUMN "outer_diameter" Decimal(18, 3);
CREATE INDEX "goods_receipts_plant_id_invoice_no_idx" ON "goods_receipts" ("plant_id", "invoice_no");
