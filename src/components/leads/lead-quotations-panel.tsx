"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { AlertCallout } from "@/components/alert-callout";
import { Button, Field, controlClass } from "@/components/ui";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import { QuotationDraftEditor } from "@/components/leads/quotation-draft-editor";
import { QuotationSentRecord } from "@/components/leads/quotation-sent-record";
import {
  quotationDocumentUrl,
  quotationWasSentToCustomer,
} from "@/modules/leads/quotations/document-url";
import { downloadQuotationPdfFile } from "@/modules/leads/quotations/download-quotation-pdf";
import { quotationStatusLabel } from "@/modules/leads/quotations/status";
import {
  QUOTATION_RATES_PENDING_CODE,
  QUOTATION_RATES_PENDING_MESSAGE,
  type PendingQuotationRateItem,
} from "@/modules/leads/quotations/pending-rates";
import {
  DEFAULT_QUOTE_VALIDITY_HOURS,
  parseValidityHoursInput,
  validUntilIsoFromHours,
} from "@/modules/leads/quotations/validity-hours";
import {
  buildQuotationWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  buildWhatsAppNativeUrl,
  indianMobileDigitsFromRaw,
  openWhatsAppQuotationWindow,
  resolveWhatsAppPhone,
  WHATSAPP_QUOTATION_WINDOW_NAME,
} from "@/modules/leads/quotations/whatsapp-share";
import { formatDate } from "@/lib/format";
import { toast } from "@/components/toast";

/** WhatsApp recipient: digits only, max 10, must start with 6–9 (no +91). */
function sanitizeIndianMobileInput(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, 10);
  if (!digits) return "";
  if (!/^[6-9]/.test(digits)) return "";
  return digits;
}

function prefillWhatsAppNumber(...candidates: Array<string | null | undefined>) {
  for (const candidate of candidates) {
    const digits = indianMobileDigitsFromRaw(candidate);
    if (digits) return digits;
  }
  return "";
}

type QuotationSummary = {
  id: string;
  quotationNumber: string;
  version: number;
  groupId: string;
  status: string;
  validUntil: string;
  total: string;
  approvalRequired: boolean;
  approvalPending: boolean;
  approvedAt: string | null;
  sentAt: string | null;
  sentVia: string | null;
  hasSentCopy: boolean;
  createdAt: string;
  updatedAt?: string;
  itemCount: number;
  /** True when current user is the creator's senior (or admin). */
  viewerCanApprovePricing?: boolean;
  /** Plant admin skips senior price-approval workflow. */
  viewerSkipsPricingApproval?: boolean;
};

function pendingItemsFromDetails(details: unknown): PendingQuotationRateItem[] {
  if (!details || typeof details !== "object") return [];
  const pending = (details as { pendingItems?: unknown }).pendingItems;
  if (!Array.isArray(pending)) return [];
  return pending.filter((row): row is PendingQuotationRateItem => {
    return (
      !!row &&
      typeof row === "object" &&
      typeof (row as PendingQuotationRateItem).leadItemId === "string" &&
      typeof (row as PendingQuotationRateItem).label === "string"
    );
  });
}

const actionLinkClass =
  "inline-flex h-11 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium text-foreground transition hover:bg-accent-soft hover:border-accent/30";

const actionPrimaryLinkClass =
  "btn-primary inline-flex h-11 shrink-0 items-center justify-center rounded-[10px] px-4 text-sm font-semibold text-white hover:opacity-90";

const whatsappButtonClass =
  "inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#25D366] px-4 text-sm font-semibold text-white transition hover:bg-[#1ebe57] disabled:cursor-not-allowed disabled:opacity-60";

function validityLabel(validUntil: string, status: string, now: number) {
  if (status === "EXPIRED") return { text: "Expired", tone: "text-danger" as const };
  const ms = new Date(validUntil).getTime() - now;
  if (ms <= 0) return { text: "Past validity", tone: "font-medium text-warning" as const };
  const totalMinutes = Math.max(1, Math.floor(ms / (1000 * 60)));
  if (totalMinutes < 60) {
    return { text: `${totalMinutes}m left`, tone: "font-medium text-warning" as const };
  }
  const hours = Math.floor(totalMinutes / 60);
  if (hours < 24) return { text: `${hours}h left`, tone: "font-medium text-warning" as const };
  const days = Math.ceil(ms / (1000 * 60 * 60 * 24));
  return { text: `${days} day(s) left`, tone: "text-muted" as const };
}

export function LeadQuotationsPanel({
  leadId,
  customerId = null,
  priceBooks = [],
  canManage,
  skipPricingApproval = false,
  leadEmail = "",
  leadPhone = "",
  customerName = "",
  companyName = "",
}: {
  leadId: string;
  customerId?: string | null;
  priceBooks?: {
    id: string;
    name: string;
    customerId: string | null;
    entries: { materialId: string; uom: string; minQty: string; maxQty: string | null; unitPrice: string; discountPct: string }[];
  }[];
  canManage: boolean;
  /** Plant admin: no senior price-approval workflow. */
  skipPricingApproval?: boolean;
  /** Email captured on lead create — used as default quotation recipient. */
  leadEmail?: string | null;
  /** Mobile on the lead — default WhatsApp recipient. */
  leadPhone?: string | null;
  customerName?: string | null;
  companyName?: string | null;
  /** @deprecated Approvers are resolved per quotation via viewerCanApprovePricing. */
  canApprove?: boolean;
}) {
  const [rows, setRows] = useState<QuotationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chosenId, setSelectedId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sentVia, setSentVia] = useState<"EMAIL" | "WHATSAPP" | "MANUAL">("EMAIL");
  const [sendToEmail, setSendToEmail] = useState((leadEmail ?? "").trim());
  const [sendToPhone, setSendToPhone] = useState(() => prefillWhatsAppNumber(leadPhone));
  const [whatsappSharing, setWhatsappSharing] = useState(false);
  const [quoteValidityHours, setQuoteValidityHours] = useState(
    String(DEFAULT_QUOTE_VALIDITY_HOURS),
  );
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusQuotationId = searchParams.get("quotation")?.trim() || null;
  const createPost = usePost();
  const actionPost = usePost();
  const loadVersion = useRef(0);

  const load = useCallback(async (signal?: AbortSignal) => {
    const version = ++loadVersion.current;
    try {
      const res = await fetch(`/api/v1/leads/${leadId}/quotations`, { signal });
      const json = await res.json().catch(() => null);
      if (version !== loadVersion.current) return;
      if (!res.ok || !Array.isArray(json?.data)) {
        setError(json?.error?.message ?? "Could not load quotations.");
        return;
      }
      setError(null);
      setNow(Date.now());
      setRows(json.data);
    } catch {
      if (!signal?.aborted && version === loadVersion.current) setError("Could not load quotations. Please try again.");
    } finally {
      if (!signal?.aborted && version === loadVersion.current) setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    const controller = new AbortController();
    // load updates state after the quotation request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // One active quotation per lead — if legacy duplicates exist, keep the newest / draft.
  const activeRows = useMemo(() => {
    if (rows.length <= 1) return rows;
    const draft = rows.find((row) => row.status === "DRAFT");
    if (draft) return [draft];
    const sorted = [...rows].sort(
      (a, b) =>
        new Date(b.updatedAt ?? b.createdAt).getTime() -
        new Date(a.updatedAt ?? a.createdAt).getTime(),
    );
    return sorted[0] ? [sorted[0]] : rows;
  }, [rows]);

  const selected = activeRows.find(row => row.id === focusQuotationId)
    ?? activeRows.find(row => row.id === chosenId) ?? activeRows[0] ?? null;
  const selectedId = selected?.id;

  const timeline = useMemo(() => {
    const byGroup = new Map<string, QuotationSummary[]>();
    for (const row of activeRows) {
      const list = byGroup.get(row.groupId) ?? [];
      list.push(row);
      byGroup.set(row.groupId, list);
    }
    return [...byGroup.values()].map((versions) =>
      [...versions].sort((a, b) => a.version - b.version),
    );
  }, [activeRows]);

  const skipsPricingApproval =
    skipPricingApproval ||
    selected?.viewerSkipsPricingApproval ||
    rows.some((row) => row.viewerSkipsPricingApproval);
  const selectedValidityPast =
    selected != null &&
    selected.status === "DRAFT" &&
    new Date(selected.validUntil).getTime() <= now;

  async function createDraft() {
    const hours = parseValidityHoursInput(quoteValidityHours, DEFAULT_QUOTE_VALIDITY_HOURS);
    const validUntil = validUntilIsoFromHours(hours);
    const data = await createPost.post<{ id?: string; reused?: boolean }>(
      `/api/v1/leads/${leadId}/quotations`,
      validUntil ? { validUntil } : {},
      {
        successMessage: rows.length
          ? "Same quotation reopened — edit and send again."
          : "Draft quotation created.",
      },
    );
    if (data?.id) setSelectedId(data.id);
    if (data) void load();
  }

  async function extendDraftValidity(quotationId: string) {
    const hours = parseValidityHoursInput(quoteValidityHours, DEFAULT_QUOTE_VALIDITY_HOURS);
    const validUntil = validUntilIsoFromHours(hours);
    if (!validUntil) {
      toast.error("Enter a valid duration in hours (default 1).");
      return;
    }
    try {
      const response = await fetch(`/api/v1/quotations/${quotationId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "idempotency-key": crypto.randomUUID(),
        },
        body: JSON.stringify({ validUntil }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not update quotation validity.");
        return;
      }
      toast.success(`Validity set for ${hours} hour(s). You can send again.`);
      void load();
      router.refresh();
    } catch {
      toast.error("Could not update quotation validity. Check your connection.");
    }
  }

  const pendingRateItems =
    createPost.errorCode === QUOTATION_RATES_PENDING_CODE
      ? pendingItemsFromDetails(createPost.errorDetails)
      : [];

  async function runAction(
    action: "send" | "revise" | "approve" | "request-approval",
    id: string,
    updatedAt?: string,
  ) {
    if (action === "send" && sentVia === "EMAIL" && !sendToEmail.trim()) {
      toast.error("Enter a customer email to send this quotation.");
      return;
    }
    if (action === "send" && sentVia === "WHATSAPP") {
      await shareViaWhatsApp(id);
      return;
    }
    const body =
      action === "send"
        ? {
            sentVia,
            ...(sentVia === "EMAIL" ? { toEmail: sendToEmail.trim() } : {}),
          }
        : action === "approve" || action === "request-approval" ? { updatedAt } : {};
    const data = await actionPost.post<{
      id?: string;
      notified?: boolean;
      approver?: { name?: string; source?: string };
    }>(`/api/v1/quotations/${id}/${action}`, body, {
      ...(action === "approve" && !canManage ? { redirectTo: "/leads", skipRefresh: true } : {}),
      successMessage:
        action === "send"
          ? sentVia === "EMAIL"
            ? `Quotation emailed to ${sendToEmail.trim()}.`
            : "Quotation marked sent."
          : action === "revise"
            ? "Quotation reopened — edit and mark sent again (same quote)."
            : action === "request-approval"
              ? "Price approval request for your senior"
              : "Pricing approved. Quotation can be sent.",
    });
    if (action === "approve" && !canManage && data) return;
    if (action === "revise" && data?.id) setSelectedId(data.id);
    if (action === "request-approval" && data?.approver?.name) {
      toast.success(`Notified ${data.approver.name} for price approval.`);
    }
    if (data) {
      void load();
      router.refresh();
    }
  }

  async function downloadQuotationPdf(quotationId: string) {
    // Fetch as blob so failed JSON API responses are not saved as pdf.json.
    return downloadQuotationPdfFile(quotationId);
  }

  async function shareViaWhatsApp(quotationId: string) {
    const quote = activeRows.find((row) => row.id === quotationId);
    if (!quote) return;

    const phone = resolveWhatsAppPhone(sendToPhone);
    if (!phone.ok) {
      toast.error(phone.error);
      return;
    }

    if (!quote.approvedAt && !skipsPricingApproval) {
      toast.error("Approve pricing before sharing this quotation.");
      return;
    }

    const message = buildQuotationWhatsAppMessage({
      customerName: (customerName ?? "").trim() || "there",
      companyName,
      quotationNumber: `${quote.quotationNumber} v${quote.version}`,
      quotationDate: quote.createdAt,
      totalAmount: quote.total,
      validUntil: quote.validUntil,
      // Auth-only document URL is not shareable in WhatsApp — never invent a public PDF link.
      pdfUrl: null,
    });
    const waUrl = buildWhatsAppClickToChatUrl(phone.e164Digits, message);
    const nativeUrl = buildWhatsAppNativeUrl(phone.e164Digits, message);
    const quotationLabel = `${quote.quotationNumber} v${quote.version}`;

    // Synchronous launch from the click stack — all WhatsApp opens go through the
    // centralized manager (never _blank, never a second web.whatsapp.com after COOP).
    const launch = openWhatsAppQuotationWindow({
      webUrl: waUrl,
      nativeUrl,
      phoneDisplay: phone.display,
      quotationLabel,
      message,
    });

    setWhatsappSharing(true);
    toast.info("Preparing quotation PDF…");
    try {
      const filename = await downloadQuotationPdf(quotationId);
      toast.success(
        `PDF saved (${filename}). In WhatsApp: attach → Documents → select this file → Send.`,
      );

      if (launch.popupBlocked) {
        // Last resort with the same stable name — never `_blank`.
        window.open(waUrl, WHATSAPP_QUOTATION_WINDOW_NAME);
        return;
      }

      if (launch.mode === "native") {
        toast.info(
          "Updated WhatsApp share. If Web chat did not change, use the helper tab or your desktop app — extra Web tabs are blocked on purpose.",
        );
      }

      const data = await actionPost.post<{ id?: string }>(
        `/api/v1/quotations/${quotationId}/send`,
        { sentVia: "WHATSAPP" },
        {
          successMessage: `WhatsApp opened for ${phone.display}. Attach the downloaded PDF in chat, then press Send.`,
        },
      );
      if (data) {
        void load();
        router.refresh();
      }
    } catch (error) {
      const messageText =
        error instanceof Error ? error.message : "Could not download quotation PDF.";
      toast.error(messageText);
    } finally {
      setWhatsappSharing(false);
    }
  }

  const hasDraft = activeRows.some((row) => row.status === "DRAFT");
  const hasAnyQuote = activeRows.length > 0;
  const canReopenSelected =
    selected != null &&
    (selected.status === "SENT" ||
      selected.status === "EXPIRED" ||
      selected.status === "ACCEPTED" ||
      selected.status === "REJECTED");

  return (
    <section className="overflow-hidden rounded-[14px] border border-[var(--detail-border)] bg-[var(--surface)] shadow-sm">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 border-b border-[var(--detail-border)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[12px] font-bold text-[var(--detail-text)]">Quotations</h2>
          <p className="mt-0.5 text-[11px] text-[var(--detail-muted)]">
            {canManage
              ? hasAnyQuote
                ? hasDraft
                  ? skipsPricingApproval
                    ? "One quotation per lead — edit this draft, save, then send again (same QT number)."
                    : "One quotation per lead — edit this draft, get approval if needed, then send again."
                  : "One quotation per lead — use Edit & re-send to change rates and send the same quote again."
                : skipsPricingApproval
                  ? "Generate the quotation once, set offer rates, then mark sent. You can edit and re-send the same quote."
                  : "Generate the quotation once, set offer rates, request senior approval, then mark sent."
              : selected?.viewerCanApprovePricing
                ? "Review the offer rates below and approve pricing."
                : "Quotation history for this lead (view / download)."}
          </p>
        </div>
        {canManage && !hasAnyQuote ? (
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[140px] sm:max-w-[160px]">
              <Field label="Set quote validity (hours)">
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  className={controlClass}
                  value={quoteValidityHours}
                  onChange={(e) => setQuoteValidityHours(e.target.value)}
                  placeholder="1"
                />
              </Field>
            </div>
            <Button
              type="button"
              pending={createPost.pending}
              onClick={() => void createDraft()}
            >
              Generate quotation
            </Button>
          </div>
        ) : null}
      </div>

      <div className="space-y-4 p-4">
        {loading ? <p className="text-sm text-muted">Loading quotations…</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        {error ? (
          <button type="button" className="btn-ghost" onClick={() => void load()}>
            Reload quotations
          </button>
        ) : null}
        <FormFeedback
          error={pendingRateItems.length ? null : createPost.error}
          success={createPost.success}
        />
        {pendingRateItems.length ? (
          <AlertCallout role="alert">
            <p className="font-semibold">{QUOTATION_RATES_PENDING_MESSAGE}</p>
            <ul className="mt-2 list-none space-y-1 font-normal">
              {pendingRateItems.map((row) => (
                <li key={row.leadItemId}>• {row.label}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs font-normal opacity-90">
              Open Edit requested item, set Rate (₹), save the item, then generate the quotation again here.
            </p>
          </AlertCallout>
        ) : null}

        {!loading && !error && !activeRows.length ? (
          <p className="text-sm text-muted">No quotations yet. Generate a draft to set offer rates.</p>
        ) : null}

        {activeRows.length ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {timeline.map((chain) => (
                <div key={chain[0]?.groupId} className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                    {chain[0]?.quotationNumber}
                  </span>
                  {chain.map((row) => {
                    const validity = validityLabel(row.validUntil, row.status, now);
                    const active = selectedId === row.id;
                    return (
                      <button
                        key={row.id}
                        type="button"
                        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-left text-xs transition ${
                          active
                            ? "border-info bg-info/10 font-semibold text-info"
                            : "border-border bg-card text-foreground hover:bg-muted/40"
                        }`}
                        onClick={() => setSelectedId(row.id)}
                      >
                        <span>
                          v{row.version} · {quotationStatusLabel(row.status)}
                        </span>
                        <span className={`tabular-nums ${validity.tone}`}>{validity.text}</span>
                        <span className="text-muted">₹{row.total}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            {selected ? (
              <div className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--detail-text)]">
                      {selected.quotationNumber} · v{selected.version}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {quotationStatusLabel(selected.status)}
                      {selected.itemCount ? ` · ${selected.itemCount} line(s)` : ""}
                      {selected.sentAt ? ` · Sent ${formatDate(selected.sentAt)}` : ""}
                      {!selected.approvedAt &&
                      selected.status === "DRAFT" &&
                      !skipsPricingApproval ? (
                        <span className="ml-1 font-medium text-warning">
                          · {selected.approvalPending ? "Price approval pending" : "Senior approval needed"}
                        </span>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {quotationWasSentToCustomer(selected.status) ? (
                      <>
                        <button
                          type="button"
                          className={actionPrimaryLinkClass}
                          onClick={() => {
                            void downloadQuotationPdf(selected.id)
                              .then((filename) => toast.success(`Downloaded ${filename}`))
                              .catch((error: unknown) => {
                                toast.error(
                                  error instanceof Error
                                    ? error.message
                                    : "Could not download quotation PDF.",
                                );
                              });
                          }}
                        >
                          Download
                        </button>
                        <a
                          className={actionLinkClass}
                          href={quotationDocumentUrl(selected.id, false)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View / print
                        </a>
                      </>
                    ) : (
                      <a
                        className={actionLinkClass}
                        href={quotationDocumentUrl(selected.id, false)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Preview
                      </a>
                    )}
                    {canManage && !selected.viewerCanApprovePricing && selected.status === "DRAFT" &&
                    !selected.approvedAt && !selected.approvalPending && !skipsPricingApproval ? (
                      <Button type="button" tone="ghost" pending={actionPost.pending}
                        onClick={() => void runAction("request-approval", selected.id, selected.updatedAt)}>
                        Request approval
                      </Button>
                    ) : null}
                    {canManage && canReopenSelected ? (
                      <Button
                        type="button"
                        pending={actionPost.pending}
                        onClick={() => void runAction("revise", selected.id)}
                      >
                        Edit & re-send
                      </Button>
                    ) : null}
                    {canManage && selected.status === "DRAFT" && selectedValidityPast ? (
                      <div className="flex w-full flex-col gap-2 rounded-[10px] border border-warning/40 bg-warning/5 px-3 py-2 sm:min-w-[280px]">
                        <p className="text-[11px] font-medium text-warning">
                          Validity is past — set a new duration (default 1 hour), then send.
                        </p>
                        <div className="flex flex-wrap items-end gap-2">
                          <div className="min-w-[140px] sm:max-w-[160px]">
                            <Field label="Set quote validity (hours)">
                              <input
                                type="number"
                                min={0.1}
                                step="any"
                                className={controlClass}
                                value={quoteValidityHours}
                                onChange={(e) => setQuoteValidityHours(e.target.value)}
                                placeholder="1"
                              />
                            </Field>
                          </div>
                          <Button
                            type="button"
                            tone="ghost"
                            onClick={() => void extendDraftValidity(selected.id)}
                          >
                            Update validity
                          </Button>
                        </div>
                      </div>
                    ) : null}
                    {canManage && selected.status === "DRAFT" ? (
                      <div className="flex w-full flex-col gap-2 sm:w-auto">
                        <div className="flex w-full flex-wrap items-end gap-2">
                          <div className="min-w-[120px]">
                            <Field label="Send via">
                              <select
                                className={controlClass}
                                value={sentVia}
                                aria-label="Send via"
                                onChange={(e) => {
                                  const next = e.target.value as typeof sentVia;
                                  setSentVia(next);
                                  if (next === "WHATSAPP") {
                                    const prefilled = prefillWhatsAppNumber(leadPhone);
                                    if (prefilled) setSendToPhone(prefilled);
                                  }
                                }}
                              >
                                <option value="EMAIL">Email</option>
                                <option value="WHATSAPP">WhatsApp</option>
                                <option value="MANUAL">Manual</option>
                              </select>
                            </Field>
                          </div>
                          {sentVia === "EMAIL" ? (
                            <div className="min-w-[220px] flex-1 sm:max-w-[280px]">
                              <Field
                                label="Customer email"
                                required
                                detail={
                                  (leadEmail ?? "").trim()
                                    ? "From lead"
                                    : "Not on lead — enter to send"
                                }
                              >
                                <input
                                  type="email"
                                  className={controlClass}
                                  value={sendToEmail}
                                  placeholder="customer@email.com"
                                  onChange={(e) => setSendToEmail(e.target.value)}
                                />
                              </Field>
                            </div>
                          ) : null}
                          {sentVia === "WHATSAPP" ? (
                            <div className="min-w-[200px] flex-1 sm:max-w-[240px]">
                              <Field
                                label="WhatsApp number"
                                required
                                detail={
                                  prefillWhatsAppNumber(leadPhone)
                                    ? "From lead"
                                    : "Not on lead — enter 10-digit mobile (starts with 6–9)"
                                }
                              >
                                <input
                                  type="tel"
                                  inputMode="numeric"
                                  maxLength={10}
                                  pattern="[6-9][0-9]{9}"
                                  className={controlClass}
                                  value={sendToPhone}
                                  placeholder="9410480440"
                                  onChange={(e) =>
                                    setSendToPhone(sanitizeIndianMobileInput(e.target.value))
                                  }
                                />
                              </Field>
                            </div>
                          ) : null}
                          {sentVia === "EMAIL" ? (
                            <Button
                              type="button"
                              pending={actionPost.pending}
                              disabled={
                                selectedValidityPast ||
                                (!selected.approvedAt && !skipsPricingApproval)
                              }
                              onClick={() => void runAction("send", selected.id)}
                            >
                              Send email
                            </Button>
                          ) : sentVia === "WHATSAPP" ? (
                            <button
                              type="button"
                              className={whatsappButtonClass}
                              disabled={
                                selectedValidityPast ||
                                actionPost.pending ||
                                whatsappSharing ||
                                (!selected.approvedAt && !skipsPricingApproval)
                              }
                              title={
                                selectedValidityPast
                                  ? "Update validity before sharing"
                                  : undefined
                              }
                              onClick={() => void runAction("send", selected.id)}
                            >
                              <MessageCircle className="size-4" strokeWidth={2.2} aria-hidden />
                              {actionPost.pending || whatsappSharing
                                ? "Opening…"
                                : "Share on WhatsApp"}
                            </button>
                          ) : (
                            <Button
                              type="button"
                              pending={actionPost.pending}
                              disabled={
                                selectedValidityPast ||
                                (!selected.approvedAt && !skipsPricingApproval)
                              }
                              onClick={() => void runAction("send", selected.id)}
                            >
                              Mark sent
                            </Button>
                          )}
                        </div>
                        {sentVia === "WHATSAPP" ? (
                          <p className="max-w-xl text-[11px] leading-snug text-[var(--detail-muted)]">
                            Opens WhatsApp Web and downloads this quotation as PDF at the same time.
                            In chat: attach → Documents → select the downloaded PDF → Send.
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <FormFeedback error={actionPost.error} success={actionPost.success} />

                {selected.status === "DRAFT" ? (
                  <QuotationDraftEditor
                    key={selected.id + selected.updatedAt}
                    quotationId={selected.id}
                    customerId={customerId}
                    priceBooks={priceBooks.filter((book) => !book.customerId || book.customerId === customerId)}
                    canEdit={canManage}
                    approving={actionPost.pending}
                    onApprove={selected.viewerCanApprovePricing && !skipsPricingApproval && !selected.approvedAt && selected.approvalRequired
                      ? updatedAt => void runAction("approve", selected.id, updatedAt)
                      : undefined}
                    skipPricingApproval={skipsPricingApproval}
                    onSaved={() => {
                      void load();
                      router.refresh();
                    }}
                  />
                ) : quotationWasSentToCustomer(selected.status) ? (
                  <QuotationSentRecord quotationId={selected.id} />
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted">Select a version above to edit rates or send.</p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
