"use client";

import { savePricing } from "./save-pricing";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Field, controlClass } from "@/components/ui";
import { FormFeedback } from "@/components/form-feedback";
import { toast } from "@/components/toast";
import {
  computeFinalAmountInclusiveOfGst,
  computeLineAmountForUom,
  computeQuotationTotals,
} from "@/modules/leads/quotations/pricing";
import { quotationLinePresentation } from "@/modules/leads/quotations/line-description";
import { formatRateLabel, formatUomLabel, normalizeUom } from "@/lib/domain/uom";
import { resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";
import { calculateLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";
import {
  DEFAULT_QUOTE_VALIDITY_HOURS,
  validUntilIsoFromHours,
} from "@/modules/leads/quotations/validity-hours";
import { AlertCallout } from "@/components/alert-callout";

type FreightOption = "EXTRA" | "NO_FREIGHT";

const QUOTATION_UOM_OPTIONS = [
  { symbol: "KG", name: "kg" },
  { symbol: "MT", name: "MT" },
  { symbol: "PCS", name: "pcs" },
  { symbol: "FT", name: "ft" },
  { symbol: "IN", name: "in" },
  { symbol: "M", name: "m" },
] as const;

type QuotationDetail = {
  pricingIssue?: string | null;
  approvalPending: boolean;
  approvedAt: string | null;
  id: string;
  updatedAt: string;
  status: string;
  validUntil: string;
  deliveryTimeDays: number | null;
  deliveryTerms: string | null;
  freightAmount: string;
  loadingCharges: string;
  gstPercent: string;
  notes: string | null;
  lead?: {
    advancePayment?: string | null;
    customerType?: string | null;
  } | null;
  items: {
    id: string;
    leadItemId: string | null;
    productId: string | null;
    description: string | null;
    grade: string | null;
    size: string | null;
    weightKg?: string | null;
    product?: { name?: string | null; code?: string | null; grade?: string | null } | null;
    leadItem?: {
      itemDescription?: string | null;
      specifications?: unknown;
      sizeOrCapacity?: string | null;
      mfgGrade?: string | null;
      gaugeThicknessMm?: string | null;
      product?: { name?: string | null; code?: string | null; grade?: string | null } | null;
      parentProduct?: { name?: string | null; sku?: string | null } | null;
      productVariant?: { displayName?: string | null; sku?: string | null } | null;
      expectedDeliveryDate?: string | null;
      estimatedWeight?: string | null;
      weightConfigId?: string | null;
      weightSpecs?: Record<string, string>;
    } | null;
    qty: string;
    uom: string;
    listRate: string | null;
    rate: string;
    pricingBasis: string | null;
    gstPercent?: string | null;
    expectedDeliveryDate: string | null;
  }[];
};

function freightOptionFromTerms(terms: string | null | undefined): FreightOption {
  const value = (terms ?? "").trim().toLowerCase();
  if (!value) return "NO_FREIGHT";
  if (value.includes("no freight") || value === "no_freight" || value === "included") {
    return "NO_FREIGHT";
  }
  if (value.includes("extra") || value === "freight_extra") return "EXTRA";
  return "NO_FREIGHT";
}

function freightTermsLabel(option: FreightOption) {
  return option === "EXTRA" ? "Extra" : "No Freight Cost";
}

type LineDraft = {
  key: string;
  leadItemId?: string;
  productId?: string;
  title: string;
  grade: string;
  size: string;
  /** Customer PDF weight (kg); blank until filled before send. */
  weightKg: string;
  qty: string;
  uom: string;
  offerRate: string;
  savedRate: string;
  estimatedWeight?: string | null;
  pricingBasis: "" | "PER_KG" | "PER_PIECE";
  gstPercent: "5" | "18";
  expectedDeliveryDate: string;
  weightConfigId: string | null;
  weightSpecs: Record<string, string>;
};

function toDatetimeLocalValue(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

function fromDatetimeLocalValue(value: string) {
  if (!value.trim()) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
}

function linesFromDetail(items: QuotationDetail["items"]): LineDraft[] {
  return items.map((item) => {
    const presentation = quotationLinePresentation(item);
    const leadSpecs = item.leadItem?.specifications;
    const weightSpecs =
      leadSpecs && typeof leadSpecs === "object" && !Array.isArray(leadSpecs)
        ? Object.fromEntries(
            Object.entries(leadSpecs).map(([key, value]) => [key, String(value ?? "")]),
          )
        : {};
    const weightProduct = item.leadItem?.parentProduct ?? (item.leadItem?.product
      ? { name: item.leadItem.product.name, sku: item.leadItem.product.code }
      : null);
    return {
    key: item.id,
    leadItemId: item.leadItemId ?? undefined,
    productId: item.productId ?? undefined,
    title: presentation.title,
    grade: presentation.grade !== "—" ? presentation.grade : item.grade ?? "",
    size: presentation.size !== "—" ? presentation.size : item.size ?? "",
    weightKg: item.weightKg?.trim() || "",
    qty: item.qty,
    uom: item.uom,
    offerRate: item.rate,
    savedRate: item.rate,
    estimatedWeight: item.leadItem?.estimatedWeight,
    pricingBasis:
      item.pricingBasis === "PER_KG" || item.pricingBasis === "PER_PIECE"
        ? item.pricingBasis
        : "",
    gstPercent: Number(item.gstPercent) === 5 ? "5" : "18",
    expectedDeliveryDate: item.expectedDeliveryDate ?? item.leadItem?.expectedDeliveryDate ?? "",
    weightConfigId: resolveProductFieldConfig(weightProduct)?.id ?? null,
    weightSpecs,
  };
  });
}

export function QuotationDraftEditor({
  quotationId,
  customerId = null,
  priceBooks = [],
  canEdit: fullEdit,
  onApprove,
  approving,
  skipPricingApproval = false,
  onSaved,
}: {
  quotationId: string;
  customerId?: string | null;
  priceBooks?: {
    id: string;
    name: string;
    customerId: string | null;
    entries: { materialId: string; uom: string; minQty: string; maxQty: string | null; unitPrice: string; discountPct: string }[];
  }[];
  canEdit: boolean;
  onApprove?: (updatedAt: string) => void;
  approving?: boolean;
  /** Plant admin: no senior price-approval step before send. */
  skipPricingApproval?: boolean;
  onSaved: () => void;
}) {
  const reviewing = !!onApprove;
  const canEdit = fullEdit && !reviewing;
  const [snapshot, setSnapshot] = useState<QuotationDetail | null>(null);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [validUntil, setValidUntil] = useState("");
  const [validityWasPast, setValidityWasPast] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [validityHours, setValidityHours] = useState(String(DEFAULT_QUOTE_VALIDITY_HOURS));
  const [deliveryTimeDays, setDeliveryTimeDays] = useState("");
  const [freightOption, setFreightOption] = useState<FreightOption>("NO_FREIGHT");
  const [gstPercent, setGstPercent] = useState("18");
  const [notes, setNotes] = useState("");
  const [advancePayment, setAdvancePayment] = useState("0");
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [selectedPriceBookId, setSelectedPriceBookId] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/quotations/${quotationId}`);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setError(json?.error?.message ?? "Could not load quotation.");
        return;
      }
      const data = json.data as QuotationDetail;
      if (data.status !== "DRAFT") {
        setError("Only draft quotations can be edited here.");
        return;
      }
      setSnapshot(data);
      const past = !reviewing && new Date(data.validUntil).getTime() <= Date.now();
      setValidityWasPast(past);
      if (past) {
        const refreshed = validUntilIsoFromHours(DEFAULT_QUOTE_VALIDITY_HOURS);
        setValidUntil(refreshed ? toDatetimeLocalValue(refreshed) : toDatetimeLocalValue(data.validUntil));
        setValidityHours(String(DEFAULT_QUOTE_VALIDITY_HOURS));
        setTermsOpen(true);
      } else {
        setValidUntil(toDatetimeLocalValue(data.validUntil));
      }
      setDeliveryTimeDays(data.deliveryTimeDays != null ? String(data.deliveryTimeDays) : "");
      setFreightOption(freightOptionFromTerms(data.deliveryTerms));
      const nextLines = linesFromDetail(data.items);
      setLines(nextLines);
      const shared =
        nextLines.length && nextLines.every((line) => line.gstPercent === nextLines[0]?.gstPercent)
          ? nextLines[0]!.gstPercent
          : Number(data.gstPercent) === 5
            ? "5"
            : "18";
      setGstPercent(shared);
      setNotes(data.notes ?? "");
      setAdvancePayment(data.lead?.advancePayment?.toString().trim() || "0");
    } finally {
      setLoading(false);
    }
  }, [quotationId, reviewing]);

  useEffect(() => {
    // loadDetail performs an asynchronous fetch and updates the editor from its response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDetail();
  }, [loadDetail]);

  const previewTotals = useMemo(() => {
    const amounts = lines.map((line) => {
      const weight = calculateLeadItemWeightKg({
        configId: line.weightConfigId,
        uom: line.uom,
        quantity: line.qty,
        specs: line.weightSpecs,
      });
      return {
        amount:
          computeLineAmountForUom({
            qty: line.qty,
            rate: line.offerRate,
            quantityUom: line.uom,
            pricingBasis: line.pricingBasis,
            totalWeightKg: weight.status === "calculated" ? weight.totalWeightKg : line.estimatedWeight ?? null,
          }) ?? "0",
        gstPercent: line.gstPercent,
      };
    });
    const dominant =
      lines.length && lines.every((line) => line.gstPercent === lines[0]?.gstPercent)
        ? lines[0]!.gstPercent
        : gstPercent || "18";
    return computeQuotationTotals({
      lines: amounts,
      freightAmount: snapshot?.freightAmount ?? "0",
      loadingCharges: snapshot?.loadingCharges ?? "0",
      gstPercent: reviewing ? snapshot?.gstPercent ?? dominant : dominant,
    });
  }, [lines, gstPercent, reviewing, snapshot]);

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setSuccess(null);
    setLines((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function applyPriceBook() {
    const book = priceBooks.find((row) => row.id === selectedPriceBookId);
    if (!book) return;
    let applied = 0;
    const nextLines = lines.map((line) => {
      if (!line.productId) return line;
      const uom = normalizeUom(line.uom);
      const tier = book.entries
        .filter((entry) => entry.materialId === line.productId && normalizeUom(entry.uom) === uom && Number(entry.minQty) <= Number(line.qty) && (entry.maxQty === null || Number(entry.maxQty) >= Number(line.qty)))
        .sort((a, b) => Number(b.minQty) - Number(a.minQty))[0];
      if (!tier) return line;
      applied += 1;
      const discountedRate = Number(tier.unitPrice) * (1 - Number(tier.discountPct) / 100);
      return { ...line, offerRate: discountedRate.toFixed(2) };
    });
    setLines(nextLines);
    setSuccess(applied ? `Applied ${book.name} to ${applied} matching quote line(s). Save the draft to keep these rates.` : `No product, UOM, and quantity tier matched ${book.name}.`);
    setError(null);
  }

  const modified = lines.filter(line => line.offerRate.trim() !== line.savedRate);

  async function saveDraft(syncFromLead = false) {
    setSaving(true);
    setError(null);
    setSuccess(null);
    const qtyPattern = /^\d+(\.\d{1,3})?$/;
    const ratePattern = reviewing ? /^\d{1,16}(\.\d{1,2})?$/ : /^\d+(\.\d{1,3})?$/;
    for (const line of syncFromLead ? [] : reviewing ? modified : lines) {
      if (!qtyPattern.test(line.qty.trim())) {
        setError(`${line.title}: enter a valid quantity.`);
        setSaving(false);
        return;
      }
      if (!ratePattern.test(line.offerRate.trim()) || (reviewing && Number(line.offerRate) <= 0)) {
        setError(reviewing
          ? `Enter a positive rate with up to two decimal places for ${line.title}.`
          : `${line.title}: enter the offer rate you will send to the customer.`);
        setSaving(false);
        return;
      }
      if (line.weightKg.trim() && !qtyPattern.test(line.weightKg.trim())) {
        setError(`${line.title}: enter a valid weight in kg (or leave blank).`);
        setSaving(false);
        return;
      }
    }
    if (!syncFromLead && !lines.length) {
      setError("No line items on this quotation.");
      setSaving(false);
      return;
    }

    const payload = syncFromLead ? { syncFromLead: true, updatedAt: snapshot?.updatedAt } : reviewing ? {
      updatedAt: snapshot?.updatedAt,
      items: modified.map(line => ({ id: line.key, rate: line.offerRate.trim() })),
    } : {
      updatedAt: snapshot?.updatedAt,
      validUntil: fromDatetimeLocalValue(validUntil),
      deliveryTimeDays: deliveryTimeDays.trim() ? Number(deliveryTimeDays) : undefined,
      freightAmount: snapshot?.freightAmount ?? "0",
      loadingCharges: snapshot?.loadingCharges ?? "0",
      gstPercent:
        lines.length && lines.every((line) => line.gstPercent === lines[0]?.gstPercent)
          ? lines[0]!.gstPercent
          : gstPercent.trim() || "18",
      notes: notes.trim() || undefined,
      includesMtc: false,
      thirdPartyInspection: false,
      paymentTerms: undefined,
      deliveryTerms: freightTermsLabel(freightOption),
      advancePayment: advancePayment.trim() || "0",
      items: lines.map((line) => ({
        leadItemId: line.leadItemId,
        productId: line.productId,
        description: line.title,
        grade: line.grade.trim() || undefined,
        size: line.size.trim() || undefined,
        weightKg: line.weightKg.trim() || "",
        qty: line.qty.trim(),
        uom: line.uom.trim() || "PCS",
        rate: line.offerRate.trim(),
        listRate: snapshot?.items.find(item => item.id === line.key)?.listRate ?? undefined,
        pricingBasis: line.pricingBasis || undefined,
        gstPercent: line.gstPercent,
        // Keep existing value if present; delivery dates are not edited on the quotation card.
        expectedDeliveryDate: line.expectedDeliveryDate.trim() || undefined,
      })),
    };

    try {
      const endpoint = "/api/v1/quotations/" + quotationId;
      const response = await savePricing(reviewing ? endpoint + "/review-rates" : endpoint, {
        method: reviewing ? "POST" : "PATCH",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify(payload),
      });
      if (!response) return;
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        const message = json?.error?.message ?? "Could not save quotation.";
        setError(message);
        toast.error(message);
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      const message = syncFromLead ? "Draft updated with the latest lead prices." : reviewing
        ? json.data.changed ? "Rates saved. The employee who requested approval has been notified." : "Rates unchanged."
        : "Prices saved on this lead and quotation.";
      setSuccess(message);
      toast.success(message);
      await loadDetail();
      onSaved();
    } catch {
      setError("Could not reach the server.");
      toast.error("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-muted">Loading pricing…</p>;
  }

  if (snapshot?.pricingIssue) {
    return (
      <div className="space-y-3" role="alert">
        <p>{snapshot.pricingIssue}</p>
        {canEdit && (
          <Button type="button" pending={saving} onClick={() => void saveDraft(true)}>
            Use latest lead prices
          </Button>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
      </div>
    );
  }

  if (error && !lines.length) {
    return <p className="text-sm text-danger">{error}</p>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Customer pricing</h3>
          <p className="mt-0.5 text-xs text-muted">
            {reviewing ? "Save changed rates to notify the requesting employee. Then approve the saved prices." :
              canEdit ? "Update offer rates on this draft, then save." : "View the saved offer rates."}
          </p>
        </div>
      </div>

      {canEdit && priceBooks.length ? <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-3">
        <Field label="Apply price book">
          <select className={controlClass} value={selectedPriceBookId} onChange={(event) => setSelectedPriceBookId(event.target.value)}>
            <option value="">Choose customer price book</option>
            {priceBooks.filter((book) => !book.customerId || book.customerId === customerId).map((book) => <option key={book.id} value={book.id}>{book.name}</option>)}
          </select>
        </Field>
        <Button type="button" disabled={!selectedPriceBookId} onClick={applyPriceBook}>Apply rates to matching lines</Button>
      </div> : null}
      {success ? <p className="text-sm text-success" role="status">{success}</p> : null}

      <div className="space-y-4">
        {lines.map((line, index) => {
          const weight = calculateLeadItemWeightKg({
            configId: line.weightConfigId,
            uom: line.uom,
            quantity: line.qty,
            specs: line.weightSpecs,
          });
          const estimatedWeightKg =
            weight.status === "calculated" ? weight.totalWeightKg : line.estimatedWeight ?? null;
          const taxableAmount = computeLineAmountForUom({
            qty: line.qty,
            rate: line.offerRate || "0",
            quantityUom: line.uom,
            pricingBasis: line.pricingBasis,
            totalWeightKg: estimatedWeightKg,
          });
          const finalAmount = taxableAmount
            ? computeFinalAmountInclusiveOfGst(taxableAmount, line.gstPercent)
            : null;
          // Rate unit follows pricing basis (₹/kg vs ₹/pcs), not demand qty UOM.
          const rateUnit = formatRateLabel({
            pricingBasis: line.pricingBasis,
            quantityUom: line.uom,
          });
          const demandUom = normalizeUom(line.uom || "PCS");
          const rateUomHint =
            line.pricingBasis === "PER_KG"
              ? "KG"
              : line.pricingBasis === "PER_PIECE"
                ? "PCS"
                : "";
          const qtyVsRateMismatch = Boolean(rateUomHint && demandUom !== rateUomHint);
          return (
            <div
              key={line.key}
              className="rounded-xl border border-border/80 bg-muted/5 p-4 sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-foreground">{line.title}</p>
                  {estimatedWeightKg ? (
                    <p className="mt-1 text-xs text-muted">
                      Est. weight {estimatedWeightKg} kg × offer rate
                      {taxableAmount ? ` = ₹${taxableAmount} + GST` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="rounded-lg bg-card px-3 py-2 text-right text-sm tabular-nums shadow-sm">
                  <p className="text-xs text-muted">Final amount</p>
                  <p className="text-base font-semibold">
                    {finalAmount != null ? `₹${finalAmount}` : "—"}
                  </p>
                  {taxableAmount && finalAmount ? (
                    <p className="mt-0.5 text-xs text-muted">
                      Taxable ₹{taxableAmount} + GST {line.gstPercent}%
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="Quantity">
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    value={line.qty}
                    disabled={!canEdit}
                    onChange={(e) => updateLine(index, { qty: e.target.value })}
                  />
                </Field>
                <Field label="Unit">
                  <select
                    className={controlClass}
                    value={line.uom}
                    disabled={!canEdit}
                    onChange={(e) => updateLine(index, { uom: e.target.value })}
                  >
                    {!QUOTATION_UOM_OPTIONS.some(
                      (opt) => opt.symbol.toUpperCase() === line.uom.trim().toUpperCase(),
                    ) && line.uom.trim() ? (
                      <option value={line.uom}>{formatUomLabel(line.uom)}</option>
                    ) : null}
                    {QUOTATION_UOM_OPTIONS.map((opt) => (
                      <option key={opt.symbol} value={opt.symbol}>
                        {opt.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Weight (kg)">
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    placeholder="Blank until send"
                    value={line.weightKg}
                    disabled={!canEdit}
                    onChange={(e) => updateLine(index, { weightKg: e.target.value })}
                  />
                </Field>
                <Field label={`Offer to customer (${rateUnit})`} required
                  detail={reviewing ? `Saved rate ₹${line.savedRate}` : undefined}>
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    placeholder="0"
                    value={line.offerRate}
                    disabled={(!canEdit && !reviewing) || saving || approving}
                    onChange={(e) => updateLine(index, { offerRate: e.target.value })}
                  />
                </Field>
                <Field label="Price basis">
                  <select
                    className={controlClass}
                    value={line.pricingBasis}
                    disabled={!canEdit}
                    onChange={(e) =>
                      updateLine(index, {
                        pricingBasis: e.target.value as LineDraft["pricingBasis"],
                      })
                    }
                  >
                    <option value="">—</option>
                    <option value="PER_KG">Per kg</option>
                    <option value="PER_PIECE">Per pcs</option>
                  </select>
                </Field>
                <Field label="GST">
                  <select
                    className={controlClass}
                    value={line.gstPercent}
                    disabled={!canEdit}
                    onChange={(e) =>
                      updateLine(index, {
                        gstPercent: e.target.value === "5" ? "5" : "18",
                      })
                    }
                  >
                    <option value="5">5%</option>
                    <option value="18">18%</option>
                  </select>
                </Field>
              </div>
              {qtyVsRateMismatch ? (
                <p className="mt-3 text-xs text-muted">
                  Quantity is in {formatUomLabel(demandUom)}; offer rate is {rateUnit}.
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {validityWasPast ? (
        <AlertCallout size="sm">
          <p>
            Validity was past — refreshed to <strong>{DEFAULT_QUOTE_VALIDITY_HOURS} hour</strong> from
            now. Adjust below if needed, then <strong>Save prices</strong> before sending.
          </p>
        </AlertCallout>
      ) : null}

      <details
        className="rounded-xl border border-border/80 bg-muted/10 px-4 py-3"
        open={termsOpen}
        onToggle={(event) => setTermsOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer text-sm font-medium">Terms & validity</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {canEdit ? (
            <Field label="Extend by (hours)" detail={`Default ${DEFAULT_QUOTE_VALIDITY_HOURS}`}>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  className={controlClass}
                  value={validityHours}
                  onChange={(e) => setValidityHours(e.target.value)}
                  placeholder="1"
                />
                <Button
                  type="button"
                  tone="ghost"
                  onClick={() => {
                    const hours = Number(String(validityHours).trim());
                    const next = validUntilIsoFromHours(
                      Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_QUOTE_VALIDITY_HOURS,
                    );
                    if (next) setValidUntil(toDatetimeLocalValue(next));
                  }}
                >
                  Apply
                </Button>
              </div>
            </Field>
          ) : null}
          <Field label="Valid until">
            <input
              type="datetime-local"
              className={controlClass}
              value={validUntil}
              disabled={!canEdit}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </Field>
          <Field label="Freight">
            <select
              className={controlClass}
              value={freightOption}
              disabled={!canEdit}
              onChange={(e) => setFreightOption(e.target.value as FreightOption)}
            >
              <option value="EXTRA">Extra</option>
              <option value="NO_FREIGHT">No Freight Cost</option>
            </select>
          </Field>
          <Field label="Advance amount">
            <input
              className={controlClass}
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={advancePayment}
              disabled={!canEdit}
              onChange={(e) => setAdvancePayment(e.target.value)}
              placeholder="From lead cash advance"
            />
          </Field>
          <Field label="Notes" className="sm:col-span-2 lg:col-span-3">
            <textarea
              className={`${controlClass} min-h-16 py-2`}
              value={notes}
              disabled={!canEdit}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Field>
        </div>
      </details>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
        <p className="text-sm text-muted">
          Quotation total{" "}
          <span className="text-base font-semibold text-foreground">₹{previewTotals.total}</span>
          {reviewing && modified.length > 0 ? (
            <span className="ml-2 text-xs font-medium text-warning">Save changes before approval</span>
          ) : null}
          {snapshot && !snapshot.approvedAt && !snapshot.approvalPending && !skipPricingApproval && !reviewing ? (
            <span className="ml-2 text-xs font-medium text-warning">
              · request senior price approval before send
            </span>
          ) : null}
        </p>
        {onApprove && snapshot ? (
          <div className="flex flex-wrap gap-2">
            <Button type="button" tone="ghost" pending={saving} disabled={!modified.length || approving}
              onClick={() => void saveDraft()}>Save prices</Button>
            <Button type="button" pending={approving} disabled={saving || modified.length > 0}
              onClick={() => onApprove(snapshot.updatedAt)}>Approve pricing</Button>
          </div>
        ) : canEdit ? (
          <Button pending={saving} onClick={() => void saveDraft()}>
            Save prices
          </Button>
        ) : null}
      </div>

      <FormFeedback error={error} success={success} />
    </div>
  );
}
