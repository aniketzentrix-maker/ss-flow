import { leadScope } from "@/modules/leads/access";
import { z } from "zod";
import { prisma } from "@/db";
import { action } from "@/lib/action";
import { primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";

const input = z.object({ leadId: z.string().uuid(), saved: z.boolean() });

export const POST = action("lead.view", input, async (session, { leadId, saved }) => {
  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId, ...leadScope(session), plantId: primaryPlant(session),
      status: { notIn: ["DRAFT", "DISCARDED"] },
    },
    select: { id: true },
  });
  if (!lead) throw new AppError(404, "NOT_FOUND", "Lead unavailable.");
  const data = { userId: session.userId, leadId };
  if (saved) await prisma.savedLead.createMany({ data: [data], skipDuplicates: true });
  else await prisma.savedLead.deleteMany({ where: data });
  return { saved };
});
