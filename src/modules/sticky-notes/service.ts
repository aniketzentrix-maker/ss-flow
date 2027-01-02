import { z } from "zod";
import { prisma } from "@/db";
import { AppError } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { runCommand } from "@/lib/inventory/post";

const content = {
  title: z.string().trim().max(100),
  body: z.string().trim().min(1, "Write a note before saving.").max(5000),
};

export const stickyNoteChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ...content }),
  z.object({ action: z.literal("update"), id: z.uuid(), version: z.iso.datetime(), ...content }),
  z.object({ action: z.literal("delete"), id: z.uuid(), version: z.iso.datetime() }),
]);

const pageSize = 20;

export async function listStickyNotes(userId: string, page: number) {
  const where = { userId };
  const total = await prisma.stickyNote.count({ where });
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(page, lastPage);
  const rows = await prisma.stickyNote.findMany({
    where,
    select: { id: true, title: true, body: true, updatedAt: true },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * pageSize,
    take: pageSize,
  });
  return { notes: rows.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() })), page: current, lastPage };
}

export function changeStickyNote(userId: string, input: z.infer<typeof stickyNoteChange>, key: string | null) {
  return runCommand({
    userId,
    route: "sticky-note." + input.action,
    key,
    run: async tx => {
      if (input.action === "create") {
        const id = uuidv7();
        await tx.stickyNote.create({ data: { id, userId, title: input.title, body: input.body } });
        return { id };
      }
      const where = { id: input.id, userId, updatedAt: new Date(input.version) };
      const result = input.action === "delete"
        ? await tx.stickyNote.deleteMany({ where })
        : await tx.stickyNote.updateMany({ where, data: { title: input.title, body: input.body } });
      if (!result.count) throw new AppError(409, "CONFLICT", "This note is unavailable or has changed. Reopen it and try again.");
      return { id: input.id };
    },
  });
}
