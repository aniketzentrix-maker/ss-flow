import { prisma } from "@/db";
import { extractDesignFileIds } from "@/lib/domain/product-spec-fields";
import { parseSpecifications } from "@/modules/leads/parse-specifications";

/**
 * Relink design drawings that were uploaded for a lead but never attached to the
 * item (older create path stripped designFileIds from specs before linking).
 */
export async function repairLeadDesignFileLinks(lead: {
  id: string;
  plantId: string;
  createdById: string | null;
  createdAt: Date;
  items: Array<{
    id: string;
    specifications: unknown;
    designFiles: Array<{ id: string }>;
  }>;
}) {
  let changed = false;
  const linkedViaSpecs = new Set<string>();

  for (const item of lead.items) {
    if (item.designFiles.length > 0) continue;
    const ids = extractDesignFileIds(parseSpecifications(item.specifications));
    if (ids.length === 0 || !lead.createdById) continue;
    const result = await prisma.leadDesignFile.updateMany({
      where: {
        id: { in: ids },
        plantId: lead.plantId,
        OR: [{ leadItemId: null, uploadedById: lead.createdById }, { leadItemId: item.id }],
      },
      data: { leadItemId: item.id },
    });
    if (result.count > 0) {
      changed = true;
      linkedViaSpecs.add(item.id);
    }
  }

  const stillEmpty = lead.items.filter(
    (item) => item.designFiles.length === 0 && !linkedViaSpecs.has(item.id),
  );
  if (stillEmpty.length === 1 && lead.createdById) {
    const item = stillEmpty[0]!;
    if (extractDesignFileIds(parseSpecifications(item.specifications)).length === 0) {
      const windowStart = new Date(lead.createdAt.getTime() - 6 * 60 * 60 * 1000);
      const windowEnd = new Date(lead.createdAt.getTime() + 60 * 60 * 1000);
      const orphans = await prisma.leadDesignFile.findMany({
        where: {
          plantId: lead.plantId,
          leadItemId: null,
          uploadedById: lead.createdById,
          createdAt: { gte: windowStart, lte: windowEnd },
        },
        select: { id: true },
        orderBy: { createdAt: "asc" },
        take: 5,
      });
      if (orphans.length > 0) {
        const ids = orphans.map((file) => file.id);
        await prisma.leadDesignFile.updateMany({
          where: { id: { in: ids }, plantId: lead.plantId, leadItemId: null },
          data: { leadItemId: item.id },
        });
        const specs = parseSpecifications(item.specifications);
        await prisma.leadItem.update({
          where: { id: item.id },
          data: {
            specifications: {
              ...specs,
              designFileIds: ids,
            } as object,
          },
        });
        changed = true;
      }
    }
  }

  return changed;
}
