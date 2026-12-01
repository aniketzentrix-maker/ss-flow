-- Revisions reuse the same quotation_number with an incremented version.
-- The original unique (plant_id, quotation_number) blocked revise → create v2.

DROP INDEX IF EXISTS "quotations_plant_id_quotation_number_key";

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_plant_id_quotation_number_version_key"
  ON "quotations"("plant_id", "quotation_number", "version");

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_group_id_version_key"
  ON "quotations"("group_id", "version");
