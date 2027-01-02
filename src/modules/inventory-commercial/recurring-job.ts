import { prisma } from "@/db";
import { runRecurringInvoice } from "@/modules/inventory-commercial/commands";

export async function runRecurringInvoiceJob() {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const due = await prisma.recurringInvoiceTemplate.findMany({
    where: { active: true, nextRunAt: { lte: today }, OR: [{ endAt: null }, { endAt: { gte: today } }] },
    orderBy: [{ nextRunAt: "asc" }, { id: "asc" }],
    take: 100,
    select: { id: true, plantId: true, createdBy: true },
  });
  let generated = 0;
  const errors: { templateId: string; message: string }[] = [];
  const dayKey = today.toISOString().slice(0, 10);
  for (const template of due) {
    try {
      await runRecurringInvoice(
        { userId: template.createdBy, plantIds: [template.plantId] },
        template.id,
        `recurring-${template.id}-${dayKey}`,
      );
      generated += 1;
    } catch (error) {
      errors.push({ templateId: template.id, message: error instanceof Error ? error.message : "Could not generate invoice." });
    }
  }
  return { due: due.length, generated, errors };
}
