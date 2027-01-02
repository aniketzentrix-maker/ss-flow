CREATE TABLE "tasks" (
  "id" UUID NOT NULL,
  "plant_id" UUID NOT NULL,
  "owner_id" UUID NOT NULL,
  "created_by_id" UUID NOT NULL,
  "subject" TEXT NOT NULL,
  "due_date" DATE,
  "status" TEXT NOT NULL DEFAULT 'not_started',
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "description" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tasks_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "tasks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "tasks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "tasks_plant_id_status_idx" ON "tasks"("plant_id", "status");
CREATE INDEX "tasks_owner_id_due_date_idx" ON "tasks"("owner_id", "due_date");
