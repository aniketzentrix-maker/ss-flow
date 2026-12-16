-- Centralized Cloudflare R2 file metadata (binaries stay in R2, not PostgreSQL).
CREATE TABLE "file_assets" (
    "id" UUID NOT NULL,
    "object_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "public_url" TEXT,
    "module" TEXT NOT NULL,
    "entity_id" TEXT,
    "purpose" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'private',
    "uploaded_by_id" UUID,
    "plant_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "file_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "file_assets_object_key_key" ON "file_assets"("object_key");
CREATE INDEX "file_assets_module_entity_id_idx" ON "file_assets"("module", "entity_id");
CREATE INDEX "file_assets_plant_id_created_at_idx" ON "file_assets"("plant_id", "created_at");
CREATE INDEX "file_assets_uploaded_by_id_idx" ON "file_assets"("uploaded_by_id");

ALTER TABLE "file_assets" ADD CONSTRAINT "file_assets_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "file_assets" ADD CONSTRAINT "file_assets_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
