/** Hours between draft inactivity → reminder 1 → reminder 2 → escalation. */
export function leadDraftReminderHours() {
  const raw = Number(process.env.LEAD_DRAFT_REMINDER_HOURS ?? "2");
  if (!Number.isFinite(raw) || raw <= 0) return 2;
  return raw;
}

export function leadDraftReminderMs() {
  return leadDraftReminderHours() * 60 * 60 * 1000;
}

export function appPublicBaseUrl() {
  const fromEnv =
    process.env.APP_BASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.VERCEL_URL?.trim();
  if (!fromEnv) return "http://localhost:3000";
  if (fromEnv.startsWith("http://") || fromEnv.startsWith("https://")) return fromEnv.replace(/\/$/, "");
  return `https://${fromEnv.replace(/\/$/, "")}`;
}

export function leadDraftResumePath(leadId: string) {
  return `/leads/new?draftId=${encodeURIComponent(leadId)}`;
}

export function leadDraftResumeUrl(leadId: string) {
  return `${appPublicBaseUrl()}${leadDraftResumePath(leadId)}`;
}
