import { money, formatDate } from "@/lib/format";
import { SS_METALS_LETTERHEAD } from "@/modules/leads/quotations/company-letterhead";

export type WhatsAppPhoneOk = {
  ok: true;
  /** Digits only with country code, for wa.me (no +). */
  e164Digits: string;
  display: string;
};

export type WhatsAppPhoneErr = {
  ok: false;
  error: string;
};

export type WhatsAppPhoneResult = WhatsAppPhoneOk | WhatsAppPhoneErr;

/**
 * Extract a 10-digit Indian mobile (starts with 6–9) for the quotation WhatsApp input.
 * Accepts raw lead/customer values like `9410480440`, `+91…`, `91…`, or `0…`.
 */
export function indianMobileDigitsFromRaw(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("0") && digits.length >= 11) {
    digits = digits.replace(/^0+/, "");
  }
  if (/^91[6-9]\d{9}$/.test(digits)) {
    return digits.slice(2);
  }
  if (/^[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (digits.length > 10) {
    const ten = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(ten)) return ten;
  }
  return "";
}

/**
 * Resolve a customer phone for WhatsApp Click-to-Chat.
 * Indian 10-digit mobiles get country code 91. Ambiguous international
 * numbers without an explicit + are rejected (not silently rewritten).
 */
export function resolveWhatsAppPhone(raw: string | null | undefined): WhatsAppPhoneResult {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "Enter a customer mobile number to share on WhatsApp." };
  }

  const hadPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return { ok: false, error: "Enter a valid mobile number." };
  }

  // Trunk prefix 0 (0XXXXXXXXXX or 091XXXXXXXXXX)
  if (digits.startsWith("0") && digits.length >= 11) {
    digits = digits.replace(/^0+/, "");
  }

  // 10-digit Indian mobile
  if (/^[6-9]\d{9}$/.test(digits)) {
    return { ok: true, e164Digits: `91${digits}`, display: `+91 ${digits}` };
  }

  // Already includes 91 country code
  if (/^91[6-9]\d{9}$/.test(digits)) {
    const ten = digits.slice(2);
    return { ok: true, e164Digits: digits, display: `+91 ${ten}` };
  }

  // Explicit international (+…) — accept 11–15 digit E.164
  if (hadPlus && digits.length >= 11 && digits.length <= 15) {
    return { ok: true, e164Digits: digits, display: `+${digits}` };
  }

  if (digits.length >= 11 && digits.length <= 15) {
    return {
      ok: false,
      error: "For international numbers, include the country code with + (e.g. +9715…).",
    };
  }

  if (digits.length > 0 && digits.length < 10 && /^[6-9]/.test(digits)) {
    return {
      ok: false,
      error: "Enter the full 10-digit mobile number (no +91).",
    };
  }

  return {
    ok: false,
    error: "Enter a valid 10-digit mobile number starting with 6–9 (no +91).",
  };
}

export type QuotationWhatsAppMessageInput = {
  customerName: string;
  companyName?: string | null;
  quotationNumber: string;
  /** ISO or Date — quotation created / issued date */
  quotationDate?: string | Date | null;
  totalAmount: string | number;
  validUntil?: string | Date | null;
  /** Optional secure URL — only include if it is truly shareable */
  pdfUrl?: string | null;
  companyNameSignOff?: string;
};

/** Customer-facing prefilled WhatsApp body (no fake “PDF attached” claims). */
export function buildQuotationWhatsAppMessage(input: QuotationWhatsAppMessageInput): string {
  const greetName =
    input.customerName.trim() ||
    input.companyName?.trim() ||
    "there";
  const signOff = (input.companyNameSignOff ?? SS_METALS_LETTERHEAD.companyName).trim();
  const amount = money(input.totalAmount);
  const quotedOn = input.quotationDate ? formatDate(input.quotationDate) : null;
  const validUntil = input.validUntil ? formatDate(input.validUntil) : null;
  const pdfUrl = input.pdfUrl?.trim() || "";

  const lines = [
    `Hello ${greetName},`,
    "",
    `Greetings from ${signOff}!`,
    "",
    "Please find our quotation details below:",
    "",
    `Quotation No: ${input.quotationNumber}`,
  ];

  if (quotedOn && quotedOn !== "—") {
    lines.push(`Quotation Date: ${quotedOn}`);
  }
  lines.push(`Quotation Amount: ${amount}`);
  if (validUntil && validUntil !== "—") {
    lines.push(`Valid Until: ${validUntil}`);
  }

  lines.push("");
  if (pdfUrl) {
    lines.push(`Quotation document: ${pdfUrl}`);
    lines.push("");
  }

  lines.push("Please review our quotation and let us know if you have any questions.");
  lines.push("");
  lines.push("Regards,");
  lines.push(signOff);

  return lines.join("\n");
}

/**
 * Opens the chat in WhatsApp Web (browser session) with a prefilled message.
 * Note: WhatsApp Click-to-Chat cannot attach files — only text (and optional public links).
 */
export function buildWhatsAppClickToChatUrl(e164Digits: string, message: string): string {
  const phone = e164Digits.replace(/\D/g, "");
  const text = encodeURIComponent(message);
  return `https://web.whatsapp.com/send?phone=${phone}&text=${text}`;
}

export {
  WHATSAPP_WEB_WINDOW_NAME as WHATSAPP_QUOTATION_WINDOW_NAME,
  buildWhatsAppNativeUrl,
  openWhatsAppQuotationWindow,
  resetWhatsAppWindowManagerForTests as resetWhatsAppQuotationWindowForTests,
  type OpenWhatsAppQuotationWindowResult,
} from "@/modules/leads/quotations/whatsapp-window-manager";
