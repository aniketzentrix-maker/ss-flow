BEGIN;
BEGIN;

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "lead_id" UUID;

-- AlterTable
ALTER TABLE "meetings" ADD COLUMN     "lead_id" UUID;

-- AlterTable
ALTER TABLE "calls" ADD COLUMN     "lead_id" UUID;

-- CreateTable
CREATE TABLE "saved_leads" (
    "user_id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_leads_pkey" PRIMARY KEY ("user_id","lead_id")
);

-- CreateTable
CREATE TABLE "lead_views" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plant_id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "name_key" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "saved_leads_lead_id_idx" ON "saved_leads"("lead_id");

-- CreateIndex
CREATE UNIQUE INDEX "lead_views_user_id_plant_id_name_key_key" ON "lead_views"("user_id", "plant_id", "name_key");

-- CreateIndex
CREATE INDEX "tasks_lead_id_idx" ON "tasks"("lead_id");

-- CreateIndex
CREATE INDEX "meetings_lead_id_idx" ON "meetings"("lead_id");

-- CreateIndex
CREATE INDEX "calls_lead_id_idx" ON "calls"("lead_id");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calls" ADD CONSTRAINT "calls_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_leads" ADD CONSTRAINT "saved_leads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_leads" ADD CONSTRAINT "saved_leads_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_views" ADD CONSTRAINT "lead_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_views" ADD CONSTRAINT "lead_views_plant_id_fkey" FOREIGN KEY ("plant_id") REFERENCES "plants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
