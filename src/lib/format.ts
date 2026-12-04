import { formatUomLabel } from "@/lib/domain/uom";

/** App-wide display timezone — all user-facing dates/times use IST. */
export const APP_TIME_ZONE = "Asia/Kolkata";
export const APP_LOCALE = "en-IN";

/** Display an HTML date input value (YYYY-MM-DD) as DD/MM/YY. */
export function formatShortInputDate(value: string) {
  return value.replace(/^\d{2}(\d{2})-(\d{2})-(\d{2})$/, "$3/$2/$1");
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function qtyNumber(value: { toString(): string } | string | number | null | undefined) {
  return Number(value?.toString() ?? 0);
}

/** Human-readable unit suffix — delegates to shared short UOM labels. */
export function uomLabel(uom: string | null | undefined) {
  return formatUomLabel(uom || "KG");
}

export function formatQty(
  value: { toString(): string } | string | number | null | undefined,
  uom?: string | null,
) {
  const number = qtyNumber(value);
  return `${number.toLocaleString(APP_LOCALE, { minimumFractionDigits: 0, maximumFractionDigits: 3 })} ${uomLabel(uom)}`;
}

/** Mass / inventory quantities (always kilograms). */
export function kg(value: { toString(): string } | string | number | null | undefined) {
  return formatQty(value, "KG");
}

export function money(value: { toString(): string } | string | number) {
  return `₹${Number(value.toString()).toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })}`;
}

/** Date + time in IST (e.g. status history, created timestamps). */
export function when(value: Date | string | null | undefined) {
  const date = toValidDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: APP_TIME_ZONE,
  }).format(date);
}

/** Date only in IST (e.g. order dates, delivery dates). */
export function formatDate(value: Date | string | null | undefined) {
  const date = toValidDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: APP_TIME_ZONE,
  }).format(date);
}

/** Full locale date+time string in IST. */
export function formatDateTime(value: Date | string | null | undefined) {
  const date = toValidDate(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat(APP_LOCALE, {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: APP_TIME_ZONE,
  }).format(date);
}

/** Fixed locale/timezone so SSR and client nav greeting match (avoids hydration mismatch). */
export function formatDeskNavDate(date = new Date()) {
  return new Intl.DateTimeFormat(APP_LOCALE, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: APP_TIME_ZONE,
  }).format(date);
}

export function toneFor(status: string): "success" | "warning" | "danger" | "info" | "neutral" {
  if (["approved", "pass", "ready", "closed", "received", "idle", "available", "released", "open", "completed", "dispatched", "fulfilled", "ready_for_dispatch"].includes(status)) {
    return "success";
  }
  if (["pending", "pending_approval", "submitted", "partial", "partially_dispatched", "in_progress", "hold", "assigned", "draft", "paused", "material_planning", "production", "on_hold", "low_stock", "qc_hold", "in_transit"].includes(status)) {
    return "warning";
  }
  if (["rejected", "fail", "cancelled", "down", "blocked", "rework", "out_of_stock", "critical"].includes(status)) return "danger";
  if (["inactive", "disabled"].includes(status)) return "neutral";
  return "info";
}

export function labelFor(status: string) {
  return status.replaceAll("_", " ");
}
