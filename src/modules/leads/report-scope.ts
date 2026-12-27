import type { SessionUser } from "@/lib/auth/session";

export function resolveLeadReportScope(
  session: SessionUser,
  requestedAssigneeId?: string | null,
): { assigneeId?: string; scopedToSelf: boolean } {
  if (!session.roles.has("admin")) return { scopedToSelf: true };
  const id = requestedAssigneeId?.trim();
  return id ? { assigneeId: id, scopedToSelf: false } : { scopedToSelf: false };
}
