BEGIN;
CREATE TABLE "announcements" (
  "id" UUID PRIMARY KEY,
  "plant_id" UUID NOT NULL,
  "sender_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "announcements_plant_id_created_at_idx" ON "announcements"("plant_id", "created_at");
CREATE TABLE "announcement_recipients" (
  "announcement_id" UUID NOT NULL REFERENCES "announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "hidden_at" TIMESTAMPTZ(6),
  PRIMARY KEY ("announcement_id", "user_id")
);
CREATE INDEX "announcement_recipients_user_id_hidden_at_idx" ON "announcement_recipients"("user_id", "hidden_at");
COMMIT;
