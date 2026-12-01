-- Lead draft autosave + 2h reminder / senior escalation lifecycle fields

ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_form_snapshot" JSONB;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_autosaved_at" TIMESTAMPTZ(6);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "last_meaningful_activity_at" TIMESTAMPTZ(6);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_reminder_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_reminder_1_at" TIMESTAMPTZ(6);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_reminder_2_at" TIMESTAMPTZ(6);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_escalated_at" TIMESTAMPTZ(6);
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_escalated_to_user_id" UUID;
ALTER TABLE "leads" ADD COLUMN IF NOT EXISTS "draft_escalated_to_employee_id" UUID;

CREATE INDEX IF NOT EXISTS "leads_status_last_meaningful_activity_at_idx"
  ON "leads"("status", "last_meaningful_activity_at");
CREATE INDEX IF NOT EXISTS "leads_status_created_by_id_deleted_at_idx"
  ON "leads"("status", "created_by_id", "deleted_at");
