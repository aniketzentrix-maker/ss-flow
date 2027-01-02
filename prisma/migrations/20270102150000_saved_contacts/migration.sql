BEGIN;

CREATE TABLE "saved_contacts" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ(6) NOT NULL
);
CREATE INDEX "saved_contacts_user_id_name_id_idx" ON "saved_contacts"("user_id", "name", "id");

COMMIT;
