-- AlterTable
ALTER TABLE "storage_locations" ADD COLUMN     "active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "material_batches" ADD COLUMN     "lot_kind" TEXT,
ADD COLUMN     "lot_value" DECIMAL(24,6),
ADD COLUMN     "pieces" INTEGER,
ADD COLUMN     "stage_id" UUID;

-- AlterTable
ALTER TABLE "stock_ledger" ADD COLUMN     "movement_value" DECIMAL(24,6),
ADD COLUMN     "weight_kg" DECIMAL(18,3);

-- AlterTable
ALTER TABLE "purchase_order_items" ADD COLUMN     "closed_at" TIMESTAMPTZ(6),
ADD COLUMN     "pending_qc_qty" DECIMAL(18,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "goods_receipts" ADD COLUMN     "approval_reason" TEXT,
ADD COLUMN     "approved_by" UUID,
ADD COLUMN     "attachment_id" UUID,
ADD COLUMN     "freight_included" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "insurance" DECIMAL(20,2),
ADD COLUMN     "invoice_asset_id" UUID,
ADD COLUMN     "loading" DECIMAL(20,2),
ADD COLUMN     "qc_owner" TEXT,
ADD COLUMN     "receipt_date" DATE,
ADD COLUMN     "tax_recoverable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "vehicle_ref" TEXT;

-- AlterTable
ALTER TABLE "goods_receipt_items" ADD COLUMN     "accepted_kg" DECIMAL(18,3),
ADD COLUMN     "allocated_charges" DECIMAL(20,2),
ADD COLUMN     "certificate" TEXT,
ADD COLUMN     "certificate_asset_id" UUID,
ADD COLUMN     "invoice_rate" DECIMAL(20,2),
ADD COLUMN     "landed_value" DECIMAL(20,2),
ADD COLUMN     "manufacturer" TEXT,
ADD COLUMN     "pending_kg" DECIMAL(18,3),
ADD COLUMN     "pending_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
ADD COLUMN     "pieces" INTEGER,
ADD COLUMN     "rejected_kg" DECIMAL(18,3),
ADD COLUMN     "subtotal" DECIMAL(20,2),
ADD COLUMN     "tax_amount" DECIMAL(20,2);

-- AlterTable
ALTER TABLE "production_orders" ADD COLUMN     "operator" TEXT,
ADD COLUMN     "planned_cost" DECIMAL(20,2),
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "stage_plan" JSONB,
ADD COLUMN     "target_kg" DECIMAL(18,3),
ADD COLUMN     "target_spec" TEXT;

-- AlterTable
ALTER TABLE "production_material_issues" ADD COLUMN     "issued_by" UUID,
ADD COLUMN     "issued_kg" DECIMAL(18,3),
ADD COLUMN     "note_no" TEXT,
ADD COLUMN     "operator" TEXT,
ADD COLUMN     "remaining_cost" DECIMAL(24,6),
ADD COLUMN     "remaining_kg" DECIMAL(18,3),
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "source_id" UUID,
ADD COLUMN     "step" INTEGER;

-- CreateTable
CREATE TABLE "plant_processes" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "location_id" UUID NOT NULL,
    "inputs" UUID[],
    "outputs" UUID[],
    "successors" UUID[],
    "rate" DECIMAL(18,2) NOT NULL,
    "tolerance_kg" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "plant_processes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stage_receipts" (
    "id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "step" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "inputs" JSONB NOT NULL,
    "consumed_kg" DECIMAL(18,3) NOT NULL,
    "good_kg" DECIMAL(18,3) NOT NULL,
    "scrap_kg" DECIMAL(18,3) NOT NULL,
    "loss_kg" DECIMAL(18,3) NOT NULL,
    "material_cost" DECIMAL(24,6) NOT NULL,
    "operation_cost" DECIMAL(20,2) NOT NULL,
    "operator" TEXT NOT NULL,
    "machine" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6) NOT NULL,
    "reason" TEXT,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stage_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "plant_processes_plant_id_code_key" ON "plant_processes"("plant_id", "code");

-- CreateIndex
CREATE INDEX "stage_receipts_order_id_step_idx" ON "stage_receipts"("order_id", "step");

-- CreateIndex
CREATE UNIQUE INDEX "stage_receipts_plant_id_number_key" ON "stage_receipts"("plant_id", "number");


ALTER TABLE "stock_balances" ADD COLUMN "measures" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "plant_processes" ADD FOREIGN KEY ("plant_id") REFERENCES "plants"("id"), ADD FOREIGN KEY ("location_id") REFERENCES "storage_locations"("id");
ALTER TABLE "stage_receipts" ADD FOREIGN KEY ("order_id") REFERENCES "production_orders"("id"), ADD FOREIGN KEY ("plant_id") REFERENCES "plants"("id");
CREATE INDEX "material_batches_stage_id_idx" ON "material_batches"("stage_id");
CREATE INDEX "goods_receipt_items_batch_id_idx" ON "goods_receipt_items"("batch_id");
