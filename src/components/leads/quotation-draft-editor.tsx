"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCallout } from "@/components/alert-callout";
import { Button, Field, controlClass } from "@/components/ui";
import { FormFeedback } from "@/components/form-feedback";
import { toast } from "@/components/toast";
import {
  computeFinalAmountInclusiveOfGst,
  computeLineAmountForUom,
  computeQuotationTotals,
  lineDiscountPct,
  quotationNeedsDiscountApproval,
  quotationNeedsPricingApproval,
} from "@/modules/leads/quotations/pricing";
import { quotationMaxDiscountPct } from "@/modules/leads/quotations/config";
import { quotationLinePresentation } from "@/modules/leads/quotations/line-description";
import { formatRateLabel, formatUomLabel, normalizeUom } from "@/lib/domain/uom";
import { resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";
import { calculateLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";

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
  id: string;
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
  subtitle: string;
  grade: string;
  size: string;
  qty: string;
  uom: string;
  marketRate: string;
  offerRate: string;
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
    subtitle: presentation.spec,
    grade: presentation.grade !== "—" ? presentation.grade : item.grade ?? "",
    size: presentation.size !== "—" ? presentation.size : item.size ?? "",
    qty: item.qty,
    uom: item.uom,
    marketRate: item.listRate ?? "",
    offerRate: item.rate,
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
  canEdit,
  onSaved,
}: {
  quotationId: string;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [validUntil, setValidUntil] = useState("");
  const [deliveryTimeDays, setDeliveryTimeDays] = useState("");
  const [freightOption, setFreightOption] = useState<FreightOption>("NO_FREIGHT");
  const [gstPercent, setGstPercent] = useState("18");
  const [notes, setNotes] = useState("");
  const [advancePayment, setAdvancePayment] = useState("0");
  const [lines, setLines] = useState<LineDraft[]>([]);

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
      setValidUntil(toDatetimeLocalValue(data.validUntil));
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
  }, [quotationId]);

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
            totalWeightKg: weight.status === "calculated" ? weight.totalWeightKg : null,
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
      freightAmount: "0",
      loadingCharges: "0",
      gstPercent: dominant,
    });
  }, [lines, gstPercent]);

  const needsPricingApproval = useMemo(
    () =>
      quotationNeedsPricingApproval(
        lines.map((line) => ({ listRate: line.marketRate || null, rate: line.offerRate || "0" })),
      ),
    [lines],
  );

  const deepDiscount = useMemo(
    () =>
      quotationNeedsDiscountApproval(
        lines.map((line) => ({ listRate: line.marketRate || null, rate: line.offerRate || "0" })),
      ),
    [lines],
  );

  function updateLine(index: number, patch: Partial<LineDraft>) {
    setLines((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  async function saveDraft() {
    setSaving(true);
    setError(null);
    setSuccess(null);
    const qtyPattern = /^\d+(\.\d{1,3})?$/;
    const ratePattern = /^\d+(\.\d{1,3})?$/;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!qtyPattern.test(line.qty.trim())) {
        setError(`${line.title}: enter a valid quantity.`);
        setSaving(false);
        return;
      }
      if (!ratePattern.test(line.offerRate.trim())) {
        setError(`${line.title}: enter the offer rate you will send to the customer.`);
        setSaving(false);
        return;
      }
      if (line.marketRate.trim() && !ratePattern.test(line.marketRate.trim())) {
        setError(`${line.title}: list price must be a valid number.`);
        setSaving(false);
        return;
      }
    }
    if (!lines.length) {
      setError("No line items on this quotation.");
      setSaving(false);
      return;
    }

    const payload = {
      validUntil: fromDatetimeLocalValue(validUntil),
      deliveryTimeDays: deliveryTimeDays.trim() ? Number(deliveryTimeDays) : undefined,
      freightAmount: "0",
      loadingCharges: "0",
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
        qty: line.qty.trim(),
        uom: line.uom.trim() || "PCS",
        listRate: line.marketRate.trim() || undefined,
        rate: line.offerRate.trim(),
        pricingBasis: line.pricingBasis || undefined,
        gstPercent: line.gstPercent,
        // Keep existing value if present; delivery dates are not edited on the quotation card.
        expectedDeliveryDate: line.expectedDeliveryDate.trim() || undefined,
      })),
    };

    try {
      const response = await fetch(`/api/v1/quotations/${quotationId}`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        const message = json?.error?.message ?? "Could not save quotation.";
        setError(message);
        toast.error(message);
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      setSuccess("Prices saved on this lead and quotation.");
      toast.success("Prices saved on this lead and quotation.");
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

  if (error && !lines.length) {
    return <p className="text-sm text-danger">{error}</p>;
  }

  const maxDiscount = quotationMaxDiscountPct();

  return (
    <div className="space-y-4 border-t border-border pt-4">
      <div>
        <h3 className="text-sm font-semibold">Customer pricing</h3>
      </div>

      <div className="space-y-3">
        {lines.map((line, index) => {
          const market = Number(line.marketRate || 0);
          const offer = Number(line.offerRate || 0);
          const disc = market > 0 && offer > 0 ? lineDiscountPct(market, offer) : 0;
          const weight = calculateLeadItemWeightKg({
            configId: line.weightConfigId,
            uom: line.uom,
            quantity: line.qty,
            specs: line.weightSpecs,
          });
          const estimatedWeightKg =
            weight.status === "calculated" ? weight.totalWeightKg : null;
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
            <div key={line.key} className="rounded-lg border border-border bg-card p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium text-sm">{line.title}</p>
                  {line.subtitle ? <p className="text-xs text-muted">{line.subtitle}</p> : null}
                  {estimatedWeightKg ? (
                    <p className="mt-0.5 text-xs text-muted">
                      Est. weight {estimatedWeightKg} kg × offer rate
                      {taxableAmount ? ` = ₹${taxableAmount} + GST` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="text-right text-sm tabular-nums">
                  <p>
                    Final amount{" "}
                    <span className="font-semibold">
                      {finalAmount != null ? `₹${finalAmount}` : "—"}
                    </span>
                  </p>
                  {taxableAmount && finalAmount ? (
                    <p className="text-xs text-muted">
                      Taxable ₹{taxableAmount} + GST {line.gstPercent}%
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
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
                <Field label={`List price (${rateUnit})`}>
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    placeholder="0"
                    value={line.marketRate}
                    disabled={!canEdit}
                    onChange={(e) => updateLine(index, { marketRate: e.target.value })}
                  />
                </Field>
                <Field label={`Offer to customer (${rateUnit})`} required>
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    placeholder="0"
                    value={line.offerRate}
                    disabled={!canEdit}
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
                <p className="mt-2 text-xs text-muted">
                  Quantity is in {formatUomLabel(demandUom)}; list/offer rates are {rateUnit}.
                </p>
              ) : null}
              {market > 0 && offer > 0 && disc > maxDiscount ? (
                <AlertCallout className="mt-2" size="sm">
                  Discount {disc.toFixed(1)}% vs list price — manager approval needed before send.
                </AlertCallout>
              ) : null}
            </div>
          );
        })}
      </div>

      <details className="rounded-lg border border-border/80 bg-muted/10 px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium">Terms & validity</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Valid until">
            <input
              type="datetime-local"
              className={controlClass}
              value={validUntil}
              disabled={!canEdit}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </Field>
          <Field label="GST (header)">
            <input className={controlClass} value={`${gstPercent}%`} disabled readOnly />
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
          <Field label="Notes">
            <textarea className={`${controlClass} min-h-16 py-2`} value={notes} disabled={!canEdit} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </details>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/20 px-3 py-2">
        <p className="text-sm text-muted">
          Quotation total{" "}
          <span className="font-semibold text-foreground">₹{previewTotals.total}</span>
          {needsPricingApproval ? (
            <span className="ml-2 text-xs font-medium text-warning">
              · request senior price approval before send
            </span>
          ) : null}
          {deepDiscount ? (
            <span className="ml-2 text-xs font-medium text-warning">
              · discount over {quotationMaxDiscountPct()}%
            </span>
          ) : null}
        </p>
        {canEdit ? (
          <Button pending={saving} onClick={() => void saveDraft()}>
            Save prices on lead
          </Button>
        ) : null}
      </div>

      <FormFeedback error={error} success={success} />
    </div>
  );
}
