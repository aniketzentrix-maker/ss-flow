import type { SessionUser } from "@/lib/auth/session";
import { primaryPlant } from "@/lib/access";
import { prisma } from "@/db";
import { uuidv7 } from "@/lib/ids";
import { AppError } from "@/lib/errors";
import type { z } from "zod";
import type { createMeetingSchema } from "@/lib/schemas";

type CreateMeetingInput = z.infer<typeof createMeetingSchema>;

export async function createMeeting(session: SessionUser, input: CreateMeetingInput) {
  const plantId = primaryPlant(session);
  const host = await prisma.user.findFirst({
    where: { id: input.hostId, deletedAt: null, plantAccess: { some: { plantId } } },
    select: { id: true },
  });
  if (!host) throw new AppError(400, "INVALID_HOST", "Choose a host from this plant.");
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (Number.isNaN(startsAt.valueOf()) || Number.isNaN(endsAt.valueOf()) || endsAt <= startsAt) {
    throw new AppError(400, "INVALID_TIME", "Meeting end time must be after its start time.");
  }
  return prisma.meeting.create({
    data: {
      id: uuidv7(),
      plantId,
      hostId: input.hostId,
      createdById: session.userId,
      title: input.title.trim(),
      venue: input.venue,
      location: input.location?.trim() || null,
      allDay: input.allDay,
      startsAt,
      endsAt,
      relatedTo: input.relatedTo?.trim() || null,
      description: input.description?.trim() || null,
    },
  });
}
