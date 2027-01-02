-- Add sales-order price book snapshots and invoice lifecycle features only.
ALTER TABLE "sales_orders" ADD COLUMN "price_book_id" UUID;
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_price_book_id_fkey"
  FOREIGN KEY ("price_book_id") REFERENCES "price_books"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "sales_orders_price_book_id_idx" ON "sales_orders"("price_book_id");

ALTER TABLE "customer_invoices" ADD COLUMN "amount_credited" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "customer_invoices" ADD COLUMN "recurring_template_id" UUID;

CREATE TABLE "credit_notes" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'issued',
  "reason" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "issued_at" DATE NOT NULL DEFAULT CURRENT_DATE,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credit_notes_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "credit_notes_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "customer_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "credit_notes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "credit_notes_plant_id_number_key" ON "credit_notes"("plant_id", "number");
CREATE INDEX "credit_notes_invoice_id_issued_at_idx" ON "credit_notes"("invoice_id", "issued_at");

CREATE TABLE "recurring_invoice_templates" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "frequency" TEXT NOT NULL DEFAULT 'monthly',
  "interval_count" INTEGER NOT NULL DEFAULT 1,
  "next_run_at" DATE NOT NULL,
  "end_at" DATE,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "payment_terms" TEXT,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "recurring_invoice_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurring_invoice_templates_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_invoice_templates_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "recurring_invoice_templates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "recurring_invoice_templates_plant_id_active_next_run_at_idx" ON "recurring_invoice_templates"("plant_id", "active", "next_run_at");

CREATE TABLE "recurring_invoice_template_items" (
  "id" UUID NOT NULL,
  "template_id" UUID NOT NULL,
  "material_id" UUID,
  "product_code" TEXT NOT NULL,
  "product_name" TEXT NOT NULL,
  "description" TEXT,
  "quantity" DECIMAL(18,3) NOT NULL,
  "uom" TEXT NOT NULL DEFAULT 'PCS',
  "unit_price" DECIMAL(18,2) NOT NULL,
  "discount_pct" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "tax_pct" DECIMAL(8,4) NOT NULL DEFAULT 0,
  CONSTRAINT "recurring_invoice_template_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "recurring_invoice_template_items_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "recurring_invoice_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "recurring_invoice_template_items_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material_masters"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "recurring_invoice_template_items_template_id_idx" ON "recurring_invoice_template_items"("template_id");

ALTER TABLE "customer_invoices" ADD CONSTRAINT "customer_invoices_recurring_template_id_fkey"
  FOREIGN KEY ("recurring_template_id") REFERENCES "recurring_invoice_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;
