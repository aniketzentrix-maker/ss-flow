BEGIN;
ALTER TABLE "meetings"
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "invite_email" TEXT,
  ADD COLUMN "invite_organizer" TEXT,
  ADD COLUMN "invite_provider" TEXT,
  ADD COLUMN "invite_status" TEXT,
  ADD COLUMN "invite_revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "invite_attempt_at" TIMESTAMPTZ(6),
  ADD COLUMN "meeting_url" TEXT;
CREATE INDEX "meetings_invite_status_invite_attempt_at_idx" ON "meetings"("invite_status", "invite_attempt_at");
COMMIT;
