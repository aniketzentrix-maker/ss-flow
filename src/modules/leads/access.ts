import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";

export const transferEvent = "lead.transfer";

export function recipientScope(session: SessionUser): Prisma.LeadWhereInput {
  const employee = {
    plantId: { in: session.plantIds.slice(0, 1) }, active: true, loginEnabled: true, deletedAt: null,
  };
  return { transfers: { some: { userId: session.userId, user: { employee } } } };
}

export function leadScope(session: SessionUser, access: "view" | "manage" = "view"): Prisma.LeadWhereInput {
  const base = { plantId: { in: session.plantIds.slice(0, 1) }, deletedAt: null };
  if (session.roles.has("admin")) return base;
  if (session.transfersOnly) return { ...base, ...recipientScope(session) };
  const OR: Prisma.LeadWhereInput[] = [{ createdById: session.userId }, recipientScope(session)];
  if (access === "view") {
    OR.push({ quotations: { some: {
      pendingApproverUserId: session.userId, approvedAt: null, status: "DRAFT", approvalRequired: true,
    } } });
  }
  return { ...base, OR };
}

type LeadAccess = { createdById: string | null; transfers: { userId: string }[] };

export function canTransferLead(session: SessionUser, lead: Pick<LeadAccess, "createdById">) {
  // Website and legacy leads without a creator are administered by the plant admin.
  return lead.createdById ? lead.createdById === session.userId : session.roles.has("admin");
}

export function isRecipient(session: SessionUser, lead: LeadAccess) {
  return lead.transfers.some(t => t.userId === session.userId);
}

export function hasLeadControl(session: SessionUser, lead: LeadAccess) {
  return session.roles.has("admin") || lead.createdById === session.userId || isRecipient(session, lead);
}
