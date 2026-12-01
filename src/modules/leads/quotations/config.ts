/** Preferred: hours. Falls back to QUOTATION_VALIDITY_DAYS (×24) for older env files. */
export function quotationValidityHours() {
  const hoursRaw = process.env.QUOTATION_VALIDITY_HOURS;
  if (hoursRaw !== undefined && hoursRaw !== "") {
    const hours = Number(hoursRaw);
    return Number.isFinite(hours) && hours > 0 ? hours : 1;
  }
  const daysRaw = Number(process.env.QUOTATION_VALIDITY_DAYS ?? "0");
  if (Number.isFinite(daysRaw) && daysRaw > 0) {
    return daysRaw * 24;
  }
  return 1;
}

/** @deprecated Prefer quotationValidityHours(); kept for older call sites/docs. */
export function quotationValidityDays() {
  return quotationValidityHours() / 24;
}

export function quotationMaxDiscountPct() {
  const raw = Number(process.env.QUOTATION_MAX_DISCOUNT_PCT ?? "10");
  return Number.isFinite(raw) && raw >= 0 ? raw : 10;
}

export function defaultValidUntil(from = new Date()) {
  const end = new Date(from);
  end.setTime(end.getTime() + quotationValidityHours() * 60 * 60 * 1000);
  return end;
}
