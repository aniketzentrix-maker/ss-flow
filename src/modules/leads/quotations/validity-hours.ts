/** Client/server helper: turn a positive hour duration into an ISO validUntil. */
export function validUntilIsoFromHours(hours: number, from = new Date()) {
  if (!Number.isFinite(hours) || hours <= 0) return undefined;
  const end = new Date(from.getTime() + hours * 60 * 60 * 1000);
  return end.toISOString();
}

export function parseValidityHoursInput(raw: string, fallback = 1) {
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

export const DEFAULT_QUOTE_VALIDITY_HOURS = 1;
