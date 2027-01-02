BEGIN;

CREATE TABLE "contact_discussions" (
  "id" UUID PRIMARY KEY,
  "plant_id" UUID NOT NULL REFERENCES "plants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "employee_id" UUID REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "supplier_id" UUID REFERENCES "suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "performed_by_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "subject" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "occurred_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "contact_discussions_exactly_one_contact" CHECK (("employee_id" IS NOT NULL)::integer + ("supplier_id" IS NOT NULL)::integer = 1)
);
CREATE INDEX "contact_discussions_plant_employee_occurred_idx" ON "contact_discussions"("plant_id", "employee_id", "occurred_at" DESC);
CREATE INDEX "contact_discussions_plant_supplier_occurred_idx" ON "contact_discussions"("plant_id", "supplier_id", "occurred_at" DESC);

COMMIT;
