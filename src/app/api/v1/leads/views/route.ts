import { prisma } from "@/db";
import { action } from "@/lib/action";
import { primaryPlant } from "@/lib/access";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { viewChange } from "@/modules/leads/views";

export const POST = action("lead.view", viewChange, async (session, body) => {
  const scope = { userId: session.userId, plantId: primaryPlant(session) };
  if (body.action === "remove") {
    return prisma.leadView.deleteMany({ where: { ...scope, id: body.id } });
  }
  const { name, query } = body;
  const result = await prisma.leadView.createMany({
    data: [{ ...scope, id: uuidv7(), name, nameKey: name.toLowerCase(), query }],
    skipDuplicates: true,
  });
  if (!result.count) throw new AppError(409, "DUPLICATE", "Choose a different view name.");
  return result;
});
