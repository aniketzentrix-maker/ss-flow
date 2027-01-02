-- Commercial Inventory modules. Existing operational records are not updated.
CREATE TABLE "price_books" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "customer_id" UUID,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "pricing_model" TEXT NOT NULL DEFAULT 'fixed',
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "active" BOOLEAN NOT NULL DEFAULT true,
  "valid_from" DATE,
  "valid_until" DATE,
  "created_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "price_books_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "price_books_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "price_books_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "price_books_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "price_books_plant_id_name_key" ON "price_books"("plant_id", "name");
CREATE INDEX "price_books_plant_id_active_customer_id_idx" ON "price_books"("plant_id", "active", "customer_id");

CREATE TABLE "price_book_entries" (
  "id" UUID NOT NULL,
  "price_book_id" UUID NOT NULL,
  "material_id" UUID NOT NULL,
  "uom" TEXT NOT NULL DEFAULT 'PCS',
  "min_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
  "max_qty" DECIMAL(18,3),
  "unit_price" DECIMAL(18,2) NOT NULL,
  "discount_pct" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "price_book_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "price_book_entries_price_book_id_fkey" FOREIGN KEY ("price_book_id") REFERENCES "price_books"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "price_book_entries_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material_masters"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "price_book_entries_price_book_id_material_id_min_qty_key" ON "price_book_entries"("price_book_id", "material_id", "min_qty");
CREATE INDEX "price_book_entries_material_id_idx" ON "price_book_entries"("material_id");

CREATE TABLE "customer_invoices" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "sales_order_id" UUID,
  "number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "invoice_date" DATE NOT NULL DEFAULT CURRENT_DATE,
  "due_date" DATE,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "discount_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "tax_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "total" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "amount_paid" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "payment_terms" TEXT,
  "notes" TEXT,
  "created_by" UUID NOT NULL,
  "sent_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "customer_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_invoices_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "customer_invoices_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "customer_invoices_sales_order_id_fkey" FOREIGN KEY ("sales_order_id") REFERENCES "sales_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "customer_invoices_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "customer_invoices_plant_id_number_key" ON "customer_invoices"("plant_id", "number");
CREATE INDEX "customer_invoices_plant_id_status_invoice_date_idx" ON "customer_invoices"("plant_id", "status", "invoice_date");
CREATE INDEX "customer_invoices_customer_id_due_date_idx" ON "customer_invoices"("customer_id", "due_date");
CREATE INDEX "customer_invoices_sales_order_id_idx" ON "customer_invoices"("sales_order_id");

CREATE TABLE "customer_invoice_items" (
  "id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "sales_order_item_id" UUID,
  "material_id" UUID,
  "product_code" TEXT NOT NULL,
  "product_name" TEXT NOT NULL,
  "description" TEXT,
  "quantity" DECIMAL(18,3) NOT NULL,
  "uom" TEXT NOT NULL DEFAULT 'PCS',
  "unit_price" DECIMAL(18,2) NOT NULL,
  "discount_pct" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "tax_pct" DECIMAL(8,4) NOT NULL DEFAULT 0,
  "line_subtotal" DECIMAL(18,2) NOT NULL,
  "line_discount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "line_tax" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(18,2) NOT NULL,
  CONSTRAINT "customer_invoice_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_invoice_items_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "customer_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_invoice_items_sales_order_item_id_fkey" FOREIGN KEY ("sales_order_item_id") REFERENCES "sales_order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "customer_invoice_items_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "material_masters"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "customer_invoice_items_invoice_id_idx" ON "customer_invoice_items"("invoice_id");
CREATE INDEX "customer_invoice_items_sales_order_item_id_idx" ON "customer_invoice_items"("sales_order_item_id");

CREATE TABLE "invoice_payments" (
  "id" UUID NOT NULL,
  "invoice_id" UUID NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "paid_at" DATE NOT NULL DEFAULT CURRENT_DATE,
  "method" TEXT,
  "reference" TEXT,
  "notes" TEXT,
  "recorded_by" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoice_payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "customer_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "invoice_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "invoice_payments_invoice_id_paid_at_idx" ON "invoice_payments"("invoice_id", "paid_at");
