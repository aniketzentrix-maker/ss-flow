import type { SessionUser } from "@/lib/auth/session";
import { leadScope } from "@/modules/leads/access";
import { notFound } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/db";
import { getDeskUser } from "@/lib/queries";

export type DirectoryRoute = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ contact?: string | string[] }>;
};

export async function directoryEntry(route: DirectoryRoute, session: SessionUser) {
  const plantIds = session.plantIds;
  const [{ id: segment }, { contact }] = await Promise.all([route.params, route.searchParams]);
  // Older directory links used a colon, which Next may encode in route params.
  const legacy = /^(supplier|customer)(?::|%3a)(.+)$/i.exec(segment);
  const requested = legacy?.[1].toLowerCase() ?? contact;
  const id = legacy?.[2] ?? segment;
  if (!z.string().uuid().safeParse(id).success) notFound();
  if (requested !== undefined && requested !== "supplier" && requested !== "customer") notFound();
  if (!requested) {
    const user = await getDeskUser(id, plantIds);
    if (user) return { id, user } as const;
  }
  for (const role of ["supplier", "customer"] as const) {
    if (requested && requested !== role) continue;
    const scope = { id, plantId: { in: plantIds }, isDemo: false, directoryDeletedAt: null, OR: [{ portalUser: null }, { portalUser: { deletedAt: { not: null } } }] };
    const record = role === "supplier"
      ? await prisma.supplier.findFirst({ where: { ...scope, archivedAt: null } })
      : await prisma.customer.findFirst({ where: scope, include: {
          leads: { where: leadScope(session), orderBy: { createdAt: "desc" }, take: 1,
            select: { phone: true, email: true, address: true, contactPerson: true } },
        } });
    if (!record) continue;
    const lead = "leads" in record ? record.leads[0] : undefined;
    return { id, contact: {
      role, code: record.code, name: record.name,
      phone: record.phone ?? lead?.phone ?? "",
      email: record.email ?? lead?.email ?? "",
      addressLine: ("contact" in record ? record.contact : record.address ?? lead?.address) ?? "",
      contactPerson: lead?.contactPerson,
      createdAt: "createdAt" in record ? record.createdAt : null,
      customerType: "customerType" in record ? record.customerType : null,
    } } as const;
  }
  notFound();
}
