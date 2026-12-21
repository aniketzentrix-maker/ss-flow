BEGIN;
ALTER TABLE "suppliers" ADD COLUMN "directory_deleted_at" TIMESTAMPTZ(6);
ALTER TABLE "customers" ADD COLUMN "directory_deleted_at" TIMESTAMPTZ(6);
COMMIT;
