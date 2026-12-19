import type { SessionUser } from "@/lib/auth/session";
import { isAdminSession } from "@/lib/rbac/authz";
import { PO_STATUSES } from "./domain";

export function canRequestPoApproval(session: SessionUser) {
  return !isAdminSession(session) && Boolean(
    session.employeeId || session.roles.has("employee") || session.roles.has("purchase"),
  );
}

export function initialPoApproval(session: SessionUser, submit = false) {
  if (isAdminSession(session)) {
    const now = new Date();
    return { status: PO_STATUSES.approved, submittedAt: now, approvedAt: now, approvedBy: session.userId };
  }
  const pending = submit && canRequestPoApproval(session);
  return {
    status: pending ? PO_STATUSES.pendingApproval : PO_STATUSES.draft,
    submittedAt: pending ? new Date() : null,
    approvedBy: null,
    approvedAt: null,
  };
}
