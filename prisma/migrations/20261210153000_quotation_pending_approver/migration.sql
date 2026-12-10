-- Track who requested price approval and which senior was notified,
-- so Manager/senior login shows "Approve pricing" (not "Request approval").
ALTER TABLE "quotations"
  ADD COLUMN IF NOT EXISTS "approval_requested_by_id" UUID,
  ADD COLUMN IF NOT EXISTS "pending_approver_user_id" UUID;
