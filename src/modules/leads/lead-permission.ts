import type { SessionUser } from "@/lib/auth/session";
import { requireUser } from "@/lib/access";
import { requirePermission } from "@/lib/rbac/authz";

// This copy is only used by existing-lead actions. Its database scope is always
// limited to explicit transfers, including when a quotation ID is supplied.
export async function requireLeadPermission(code: "lead.manage" | "lead.verify" | "lead.convert") {
  return existingLeadSession(await requireUser(), code);
}

export function existingLeadSession(session: SessionUser, code: "lead.manage" | "lead.verify" | "lead.convert") {
  if (session.permissions.has(code)) return session;
  if (!session.hasReceivedLeads) requirePermission(session, code);
  return {
    ...session, transfersOnly: true,
    permissions: new Set([...session.permissions, "lead.manage", "lead.verify", "lead.convert"]),
  };
}
