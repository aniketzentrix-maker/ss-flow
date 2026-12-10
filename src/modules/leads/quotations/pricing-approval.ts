import type { Prisma } from "@prisma/client";
import type { SessionUser } from "@/lib/auth/session";
import { isAdminSession } from "@/lib/rbac/authz";
import { resolveDraftEscalationTarget } from "@/modules/leads/draft-supervisor";

type Tx = Prisma.TransactionClient;

export type QuotationPricingApproverContext = {
  plantId: string;
  createdById: string;
};

/**
 * Senior (direct supervisor) of the quotation creator, with plant manager fallback.
 */
export async function resolveQuotationPricingApprover(
  tx: Tx,
  quote: QuotationPricingApproverContext,
) {
  // Prefer same-plant employee; if plant link drifted, still resolve via userId.
  const creatorEmployee =
    (await tx.employee.findFirst({
      where: { userId: quote.createdById, plantId: quote.plantId, active: true },
      select: { id: true },
    })) ??
    (await tx.employee.findFirst({
      where: { userId: quote.createdById, active: true },
      select: { id: true },
    }));
  return resolveDraftEscalationTarget(tx, {
    plantId: quote.plantId,
    ownerEmployeeId: creatorEmployee?.id ?? null,
    ownerUserId: quote.createdById,
    // Never notify a random plant manager (alphabetical) when reporting is set wrong.
    allowPlantFallback: false,
  });
}

/**
 * Plant admin may set/send offer prices without the senior approval workflow.
 * Employees still need senior (or admin) approval before send.
 */
export function sessionSkipsQuotationPricingApproval(session: SessionUser) {
  return isAdminSession(session);
}

/** Admin or the creator's senior/plant fallback may approve offer pricing. */
export async function sessionCanApproveQuotationPricing(
  tx: Tx,
  session: SessionUser,
  quote: QuotationPricingApproverContext,
): Promise<boolean> {
  if (isAdminSession(session)) return true;
  // Creator cannot self-approve even with quotation.approve.
  if (session.userId === quote.createdById) return false;
  const target = await resolveQuotationPricingApprover(tx, quote);
  return Boolean(target?.userId && target.userId === session.userId);
}
