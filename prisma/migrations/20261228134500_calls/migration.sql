CREATE TABLE "calls" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "created_by_id" UUID NOT NULL,
  "subject" TEXT NOT NULL,
  "call_type" TEXT NOT NULL DEFAULT 'outbound',
  "status" TEXT NOT NULL DEFAULT 'scheduled',
  "starts_at" TIMESTAMPTZ(6) NOT NULL,
  "duration_mins" INTEGER NOT NULL DEFAULT 0,
  "duration_secs" INTEGER NOT NULL DEFAULT 0,
  "call_for" TEXT,
  "related_to" TEXT,
  "purpose" TEXT,
  "agenda" TEXT,
  "result" TEXT,
  "description" TEXT,
  "voice_recording" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "calls_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calls_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "calls_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "calls_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "calls_plant_id_starts_at_idx" ON "calls"("plant_id", "starts_at");
CREATE INDEX "calls_owner_id_starts_at_idx" ON "calls"("owner_id", "starts_at");
