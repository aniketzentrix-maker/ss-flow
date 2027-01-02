BEGIN;

CREATE TABLE "sticky_notes" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX "sticky_notes_user_id_updated_at_id_idx" ON "sticky_notes"("user_id", "updated_at", "id");

COMMIT;
