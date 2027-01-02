import type { Meeting } from "@prisma/client";
import { prisma } from "@/db";
import { when } from "@/lib/format";
import { isSmtpConfigured, sendEmail } from "@/lib/mail/send-email";
import { smtpConfig } from "@/lib/mail/smtp-config";

function googleCalendarConfigured() {
  return ["GOOGLE_CALENDAR_CLIENT_ID", "GOOGLE_CALENDAR_CLIENT_SECRET",
    "GOOGLE_CALENDAR_REFRESH_TOKEN", "GOOGLE_CALENDAR_ORGANIZER_EMAIL"].every(key => process.env[key]?.trim());
}

export function meetingInviteSetup(online: boolean, email?: string) {
  if (!email) return {};
  const from = smtpConfig()?.from.trim();
  const organizer = online ? process.env.GOOGLE_CALENDAR_ORGANIZER_EMAIL?.trim()
    : from?.match(/<([^<>]+)>$/)?.[1] ?? from;
  return {
    inviteEmail: email,
    inviteOrganizer: organizer || null,
    inviteProvider: online ? "google" : "smtp",
    inviteStatus: "pending",
  };
}

function icalText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[;,]/g, "\\$&");
}

function foldCalendarLine(line: string) {
  const parts: string[] = [];
  let part = "";
  let length = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (length + bytes > 75) {
      parts.push(part);
      part = " ";
      length = 1;
    }
    part += char;
    length += bytes;
  }
  return [...parts, part].join("\r\n");
}

export function buildMeetingCalendar(meeting: {
  id: string; title: string; startsAt: Date; endsAt: Date; cancelledAt: Date | null;
  location: string | null; meetingUrl: string | null; inviteRevision: number;
}, organizer: string, recipient: string, now = new Date()) {
  const method = meeting.cancelledAt ? "CANCEL" as const : "REQUEST" as const;
  const stamp = (date: Date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SS Metals//SS-Flow Calendar//EN", "METHOD:" + method,
    "BEGIN:VEVENT", "UID:" + meeting.id + "@ssflow", "DTSTAMP:" + stamp(now),
    "DTSTART:" + stamp(meeting.startsAt), "DTEND:" + stamp(meeting.endsAt),
    "SEQUENCE:" + meeting.inviteRevision, "SUMMARY:" + icalText(meeting.title),
    "ORGANIZER:mailto:" + icalText(organizer), "ATTENDEE;RSVP=TRUE:mailto:" + icalText(recipient),
    "STATUS:" + (meeting.cancelledAt ? "CANCELLED" : "CONFIRMED"),
    ...(meeting.location ? ["LOCATION:" + icalText(meeting.location)] : []),
    ...(meeting.meetingUrl ? ["URL:" + icalText(meeting.meetingUrl)] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return { method, content: lines.map(foldCalendarLine).join("\r\n") + "\r\n" };
}

type CalendarEvent = {
  hangoutLink?: string;
  extendedProperties?: { private?: { revision?: string } };
  conferenceData?: { createRequest?: { status?: { statusCode?: string } } };
};

async function syncGoogleMeeting(meeting: Meeting) {
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET ?? "",
      refresh_token: process.env.GOOGLE_CALENDAR_REFRESH_TOKEN ?? "",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) throw new Error("Calendar authorization failed.");
  const { access_token: accessToken } = await tokenResponse.json() as { access_token?: string };
  if (!accessToken) throw new Error("Calendar authorization failed.");

  const calendar = encodeURIComponent(process.env.GOOGLE_CALENDAR_ID?.trim() || "primary");
  const events = `https://www.googleapis.com/calendar/v3/calendars/${calendar}/events`;
  const eventId = meeting.id.replaceAll("-", "");
  const eventUrl = events + "/" + eventId;
  const params = "?conferenceDataVersion=1&sendUpdates=all";
  const request = (url: string, method: string, body?: object) => fetch(url, {
    method, headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000),
  });

  if (meeting.cancelledAt) {
    const response = await request(eventUrl + "?sendUpdates=all", "DELETE");
    if (!response.ok && ![404, 410].includes(response.status)) throw new Error("Calendar cancellation failed.");
    return { meetingUrl: null, inviteStatus: "sent" };
  }

  const existing = await request(eventUrl, "GET");
  if (!existing.ok && existing.status !== 404) throw new Error("Calendar lookup failed.");
  const current = existing.ok ? await existing.json() as CalendarEvent : null;
  const revision = String(meeting.inviteRevision);
  let saved = current;
  if (current?.extendedProperties?.private?.revision !== revision) {
    const body = {
      summary: meeting.title,
      start: { dateTime: meeting.startsAt.toISOString() },
      end: { dateTime: meeting.endsAt.toISOString() },
      attendees: [{ email: meeting.inviteEmail }],
      extendedProperties: { private: { revision } },
      ...(current ? {} : {
        id: eventId,
        conferenceData: { createRequest: { requestId: eventId, conferenceSolutionKey: { type: "hangoutsMeet" } } },
      }),
    };
    const response = await request((current ? eventUrl : events) + params, current ? "PATCH" : "POST", body);
    if (!response.ok) throw new Error("Calendar event sync failed.");
    saved = await response.json() as CalendarEvent;
  }
  for (let attempt = 0; attempt < 3 && saved?.conferenceData?.createRequest?.status?.statusCode === "pending"; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 1_000));
    const response = await request(eventUrl, "GET");
    if (!response.ok) break;
    saved = await response.json() as CalendarEvent;
  }
  const status = saved?.conferenceData?.createRequest?.status?.statusCode;
  const meetingUrl = saved?.hangoutLink ?? null;
  return { meetingUrl, inviteStatus: meetingUrl ? "sent" : status === "pending" ? "pending" : "failed" };
}

export async function deliverMeetingInvite(id: string) {
  const meeting = await prisma.meeting.findUnique({ where: { id } });
  if (!meeting?.inviteEmail || !["pending", "failed", "sending"].includes(meeting.inviteStatus ?? "")) return;
  if (meeting.inviteProvider === "google" ? !googleCalendarConfigured() : !isSmtpConfigured()) return;
  const claimedAt = new Date();
  const claim = await prisma.meeting.updateMany({
    where: { id, inviteRevision: meeting.inviteRevision, inviteStatus: meeting.inviteStatus,
      OR: [{ inviteAttemptAt: null }, { inviteAttemptAt: { lt: new Date(claimedAt.getTime() - 120_000) } }] },
    data: { inviteAttemptAt: claimedAt, inviteStatus: "sending" },
  });
  if (!claim.count) return;

  let update: { inviteStatus: string; meetingUrl?: string | null } = { inviteStatus: "failed" };
  try {
    if (meeting.inviteProvider === "google") {
      update = await syncGoogleMeeting(meeting);
    } else {
      const organizer = meeting.inviteOrganizer || meetingInviteSetup(false, meeting.inviteEmail).inviteOrganizer;
      if (!organizer) throw new Error("Calendar organizer required.");
      const calendar = buildMeetingCalendar(meeting, organizer, meeting.inviteEmail);
      await sendEmail({
        to: meeting.inviteEmail,
        subject: (meeting.cancelledAt ? "Cancelled: " : meeting.inviteRevision ? "Updated: " : "") + meeting.title,
        text: [meeting.cancelledAt ? "This meeting has been cancelled." : when(meeting.startsAt) + " to " + when(meeting.endsAt),
          meeting.meetingUrl || meeting.location].filter(Boolean).join("\n"),
        calendar,
      });
      update = { inviteStatus: process.env.SMTP_LOG_ONLY === "1" ? "pending" : "sent" };
    }
  } catch {
    update = { inviteStatus: "failed" };
  }
  const saved = await prisma.meeting.updateMany({
    where: { id, inviteRevision: meeting.inviteRevision, inviteAttemptAt: claimedAt },
    data: update,
  });
  if (!saved.count) {
    // A newer reschedule or cancellation arrived during delivery.
    await prisma.meeting.updateMany({ where: { id, inviteAttemptAt: claimedAt }, data: { inviteAttemptAt: null } });
    await deliverMeetingInvite(id);
  }
}

export async function deliverPendingMeetingInvites(limit = 20) {
  const providers = [...(isSmtpConfigured() ? ["smtp"] : []), ...(googleCalendarConfigured() ? ["google"] : [])];
  if (!providers.length) return { processed: 0 };
  const rows = await prisma.meeting.findMany({
    where: { inviteProvider: { in: providers },
      inviteStatus: { in: ["pending", "failed", "sending"] },
      OR: [{ inviteAttemptAt: null }, { inviteAttemptAt: { lt: new Date(Date.now() - 120_000) } }] },
    orderBy: [{ inviteAttemptAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
    select: { id: true }, take: limit,
  });
  // Small batches keep calendar/SMTP retries isolated from normal lead operations.
  for (let index = 0; index < rows.length; index += 4) {
    await Promise.all(rows.slice(index, index + 4).map(row => deliverMeetingInvite(row.id)));
  }
  return { processed: rows.length };
}
