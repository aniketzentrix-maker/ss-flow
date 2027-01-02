import type { SessionUser } from "@/lib/auth/session";
import { primaryPlant } from "@/lib/access";
import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import { AppError } from "@/lib/errors";
import type { z } from "zod";
import type { createCallSchema } from "@/lib/schemas";

type CreateCallInput = z.infer<typeof createCallSchema>;

export async function createCall(session: SessionUser, input: CreateCallInput) {
  const plantId = primaryPlant(session);
  const owner = await prisma.user.findFirst({ where: { id: input.ownerId, deletedAt: null, plantAccess: { some: { plantId } } }, select: { id: true } });
  if (!owner) throw new AppError(400, "INVALID_OWNER", "Choose a call owner from this plant.");
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.valueOf())) throw new AppError(400, "INVALID_TIME", "Choose a valid call start time.");
  return prisma.call.create({ data: { id: uuidv7(), plantId, ownerId: input.ownerId, createdById: session.userId, subject: input.subject.trim(), callType: input.callType, status: input.status, startsAt, durationMins: input.durationMins, durationSecs: input.durationSecs, callFor: input.callFor?.trim() || null, relatedTo: input.relatedTo?.trim() || null, purpose: input.purpose?.trim() || null, agenda: input.agenda?.trim() || null, result: input.result?.trim() || null, description: input.description?.trim() || null, voiceRecording: input.voiceRecording?.trim() || null } });
}
