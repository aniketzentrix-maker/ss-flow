"use client";

import { useEffect, useState } from "react";
import { AlertCallout } from "@/components/alert-callout";
import { CreateDialog } from "@/components/create-dialog";
import { FormFeedback } from "@/components/form-feedback";
import { Button, Field, controlClass } from "@/components/ui";
import { usePost } from "@/components/use-post";
import { useConfirmModal } from "@/components/confirmation-modal";
import { formatUomLabel } from "@/lib/domain/uom";
import { leadOrderTypeLabel } from "@/modules/leads/order-type";
import {
  leadStatusDescription,
  leadStatusLabel,
  manualLeadStatusOptions,
  type LeadStatus,
} from "@/modules/leads/status";
import { lostReasonOptions } from "@/modules/leads/lost-reason";

const VERIFY_CHECKS = [
  {
    key: "quantityConfirmed",
    label: "Quantity & UOM confirmed",
    detail: "Order quantity and unit of measure are commercially workable",
  },
] as const;

export function LeadDetailActions({
  leadId,
  status,
  orderType = "READY_STOCK",
  productStock,
  showFulfillmentPreview = false,
  canVerify,
  canConvert,
  canManage,
  customer,
  items,
  products,
  promisedDate,
  requiredDeliveryDate,
  promisedDeliveryDate,
  competitorName: initialCompetitorName = "",
  competitorRate: initialCompetitorRate = "",
  autoOpenSalesOrder = false,
}: {
  leadId: string;
  status: string;
  orderType?: string;
  productStock?: Record<string, number>;
  showFulfillmentPreview?: boolean;
  canVerify: boolean;
  canConvert: boolean;
  canManage: boolean;
  customer: { name: string; contact: string; phone: string; email: string | null; address: string | null; linked: string | null };
  items: {
    id: string;
    productId: string | null;
    parentProductId?: string | null;
    productName: string;
    quantity: string;
    uom: string;
    targetPrice: string;
    configuredPrice: string;
    specifications: Record<string, unknown>;
  }[];
  products: { id: string; name: string; uom: string; categoryId: string; minOrderQty?: string | null }[];
  promisedDate?: string;
  requiredDeliveryDate?: string;
  promisedDeliveryDate?: string;
  competitorName?: string;
  competitorRate?: string;
  autoOpenSalesOrder?: boolean;
}) {
  const verifyPost = usePost();
  const rejectPost = usePost();
  const statusPost = usePost();
  const convertPost = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();
  const [checks, setChecks] = useState({
    quantityConfirmed: false,
  });
  const [verifyNotes, setVerifyNotes] = useState("");
  const [qualifiedLocally, setQualifiedLocally] = useState(false);
  /** UI choices only — Follow-up saves as Contacted; Lost marks lost. */
  const availableStatuses = (["FOLLOW_UP", "LOST"] as const).filter((value) => {
    if (value === "LOST") {
      return status !== "LOST" && status !== "REJECTED" && status !== "CONVERTED";
    }
    // Follow-up action keeps/moves the lead to Contacted
    return (
      status === "CONTACTED" ||
      status === "NEW" ||
      status === "FOLLOW_UP" ||
      status === "ON_HOLD" ||
      status === "VERIFICATION_PENDING" ||
      manualLeadStatusOptions(status, orderType).includes("CONTACTED") ||
      manualLeadStatusOptions(status, orderType).includes("FOLLOW_UP")
    );
  });
  const [newStatus, setNewStatus] = useState<string>("FOLLOW_UP");
  const [statusReason, setStatusReason] = useState("");
  const [lostReasonCode, setLostReasonCode] = useState("");
  const [competitorName, setCompetitorName] = useState(initialCompetitorName);
  const [competitorRate, setCompetitorRate] = useState(initialCompetitorRate);
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [reviewOpen, setReviewOpen] = useState(false);
  const [productSelections, setProductSelections] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      items
        .filter((item) => item.productId && products.some((product) => product.id === item.productId))
        .map((item) => [item.id, item.productId!]),
    ),
  );
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((item) => [item.id, item.targetPrice || item.configuredPrice || ""])),
  );
  const initialRequired = requiredDeliveryDate ?? (promisedDate || "");
  const initialPromised = promisedDeliveryDate ?? "";
  const [quotationOptions, setQuotationOptions] = useState<
    { id: string; quotationNumber: string; version: number; status: string }[]
  >([]);
  const [acceptedQuotationId, setAcceptedQuotationId] = useState("");
  const stockByProduct = productStock ?? {};
  const quantityConfirmed = checks.quantityConfirmed;
  const showConvert = canConvert || qualifiedLocally;
  const selectedStatus = ((availableStatuses as readonly string[]).includes(newStatus)
    ? newStatus
    : availableStatuses[0] ?? "") as LeadStatus | "";
  const isFollowUpStage = selectedStatus === "FOLLOW_UP";
  const isLostStage = selectedStatus === "LOST";
  const stageReasonReady =
    !isLostStage ||
    (Boolean(lostReasonCode) && (lostReasonCode !== "OTHER" || statusReason.trim().length > 0));
  const legacyVerificationStage = status === "VERIFICATION_PENDING";
  const preQualified = ["NEW", "CONTACTED", "FOLLOW_UP", "ON_HOLD", "VERIFICATION_PENDING"].includes(status);
  const selectedQuotation = quotationOptions.find((row) => row.id === acceptedQuotationId) ?? null;
  // Free-spec lines (parent product + lead price) can convert without a pre-linked MaterialMaster —
  // convert API auto-links/creates the sales product from lead specs.
  const blockedProductLines = items.filter((item) => {
    if (productSelections[item.id] || item.productId) return false;
    const unitPrice = prices[item.id] || item.targetPrice || item.configuredPrice || "";
    const hasFreeSpec = Boolean(item.parentProductId) && Boolean(unitPrice) && Number(unitPrice) > 0;
    return !hasFreeSpec;
  });
  const canConfirmConvert =
    Boolean(acceptedQuotationId) && blockedProductLines.length === 0 && items.length > 0;
  const isPromisedLatePreview = Boolean(
    initialRequired && initialPromised && initialPromised > initialRequired,
  );

  function datetimeLocalValue(date: Date) {
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function setFollowUpToday() {
    setNextFollowUpAt(datetimeLocalValue(new Date()));
  }

  useEffect(() => {
    if (!reviewOpen) return;
    void (async () => {
      const res = await fetch(`/api/v1/leads/${leadId}/quotations`);
      const json = await res.json().catch(() => null);
      const list = (json?.data ?? []) as typeof quotationOptions;
      const eligible = list
        .filter((row) => row.status === "SENT" || row.status === "ACCEPTED")
        .sort((a, b) => b.version - a.version);
      setQuotationOptions(eligible);
      if (eligible.length) setAcceptedQuotationId(eligible[0].id);
      else setAcceptedQuotationId("");
    })();
  }, [reviewOpen, leadId]);

  useEffect(() => {
    if (!acceptedQuotationId) return;
    void (async () => {
      const res = await fetch(`/api/v1/quotations/${acceptedQuotationId}`);
      const json = await res.json().catch(() => null);
      const quote = json?.data;
      if (!quote?.items) return;
      const nextPrices: Record<string, string> = {};
      const nextProducts: Record<string, string> = {};
      for (const line of quote.items as { leadItemId: string | null; rate: string; productId: string | null }[]) {
        if (line.leadItemId && line.rate) nextPrices[line.leadItemId] = line.rate;
        if (line.leadItemId && line.productId) nextProducts[line.leadItemId] = line.productId;
      }
      setPrices((current) => ({ ...current, ...nextPrices }));
      setProductSelections((current) => ({ ...current, ...nextProducts }));
    })();
  }, [acceptedQuotationId]);

  return (
    <>
      {/* Step 1 — simple stage update: Follow-up or Lost */}
      {canManage && status !== "CONVERTED" && availableStatuses.length > 0 ? (
        <CreateDialog label="Update lead stage" title="Update lead stage">
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">Update lead stage</h2>
                <p className="mt-0.5 text-sm text-muted">
                  Current stage:{" "}
                  <span className="font-medium text-foreground">{leadStatusLabel(status)}</span>
                  {leadStatusDescription(status) ? ` — ${leadStatusDescription(status)}` : ""}.
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(12rem,1fr)_auto] sm:items-end">
              <Field label="Next stage">
                <select
                  className={controlClass}
                  value={selectedStatus}
                  onChange={(event) => setNewStatus(event.target.value)}
                >
                  {availableStatuses.map((value) => (
                    <option key={value} value={value}>
                      {leadStatusLabel(value)}
                    </option>
                  ))}
                </select>
              </Field>
              {isFollowUpStage ? (
                <div className="flex flex-wrap gap-2 sm:justify-end">
                  <Button type="button" tone="ghost" onClick={setFollowUpToday}>
                    Today
                  </Button>
                  <Button
                    pending={statusPost.pending}
                    disabled={!nextFollowUpAt.trim()}
                    onClick={() =>
                      void statusPost.post(
                        `/api/v1/leads/${leadId}/status`,
                        {
                          // Working stage stays Contacted; follow-up is the next action + date.
                          status: "CONTACTED",
                          reason: statusReason || undefined,
                          lostReasonNote: statusReason || undefined,
                          nextFollowUpAt: nextFollowUpAt || undefined,
                        },
                        { successMessage: "Contacted · follow-up saved." },
                      )
                    }
                  >
                    Save follow-up
                  </Button>
                </div>
              ) : null}
            </div>

            {isFollowUpStage ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Next follow-up" required>
                  <input
                    type="datetime-local"
                    className={controlClass}
                    value={nextFollowUpAt}
                    onChange={(event) => setNextFollowUpAt(event.target.value)}
                  />
                </Field>
                <Field label="Note">
                  <input
                    className={controlClass}
                    value={statusReason}
                    onChange={(event) => setStatusReason(event.target.value)}
                    placeholder="Note"
                  />
                </Field>
              </div>
            ) : null}

            <FormFeedback error={statusPost.error} success={statusPost.success} />
            {preQualified && canVerify && !isLostStage ? (
              <AlertCallout size="sm">
                Confirm <strong>Quantity &amp; UOM</strong> in <strong>Verify requirement</strong>, then
                create the sales order.
              </AlertCallout>
            ) : null}
          </section>
          {isLostStage ? (
            <section className="space-y-3 rounded-xl border border-border bg-card p-4">
              <h2 className="font-semibold">Reject enquiry</h2>
              <p className="text-sm text-muted">
                Mark this enquiry as lost when the customer will not proceed.
              </p>
              <Field label="Structured reason" required>
                <select
                  className={controlClass}
                  value={lostReasonCode}
                  onChange={(event) => setLostReasonCode(event.target.value)}
                >
                  <option value="">Select reason</option>
                  {lostReasonOptions("LOST").map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={lostReasonCode === "OTHER" ? "Details" : "Additional note"}
                required={lostReasonCode === "OTHER"}
              >
                <textarea
                  className={`${controlClass} min-h-20`}
                  value={statusReason}
                  onChange={(event) => setStatusReason(event.target.value)}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Competitor name">
                  <input
                    className={controlClass}
                    value={competitorName}
                    onChange={(event) => setCompetitorName(event.target.value)}
                  />
                </Field>
                <Field label="Competitor rate">
                  <input
                    className={controlClass}
                    inputMode="decimal"
                    value={competitorRate}
                    onChange={(event) => setCompetitorRate(event.target.value)}
                  />
                </Field>
              </div>
              <FormFeedback error={rejectPost.error} success={rejectPost.success} />
              <Button
                tone="danger"
                pending={rejectPost.pending}
                disabled={!stageReasonReady}
                onClick={() => {
                  confirm({
                    title: "Mark lead as lost?",
                    message: "You're about to mark this lead as lost.",
                    consequence: (
                      <>
                        <strong className="font-semibold text-slate-800 dark:text-slate-100">
                          Status updated to Lost.
                        </strong>{" "}
                        The reason will be permanently saved in the lead activity history.
                      </>
                    ),
                    confirmText: "Mark as lost",
                    cancelText: "Cancel",
                    tone: "danger",
                    onConfirm: () =>
                      rejectPost.post(
                        `/api/v1/leads/${leadId}/status`,
                        {
                          status: "LOST",
                          lostReasonCode: lostReasonCode || undefined,
                          lostReasonNote: statusReason || undefined,
                          competitorName: competitorName || undefined,
                          competitorRate: competitorRate || undefined,
                        },
                        { successMessage: "Lead marked as lost." },
                      ),
                  });
                }}
              >
                Mark as lost
              </Button>
            </section>
          ) : null}

        </CreateDialog>
      ) : null}
      {canVerify || showConvert ? (
        <CreateDialog label={canVerify ? "Sales Order · Verify requirement" : "Create Sales Order"} title={canVerify ? "Verify requirement" : "Create Sales Order"} defaultOpen={autoOpenSalesOrder}>
        {canVerify ? (
          <section
            className={`space-y-3 rounded-xl border p-4 ${
              legacyVerificationStage
                ? "border-amber-400 bg-amber-50/40 dark:bg-amber-950/20"
                : "border-amber-300 bg-card"
            }`}
          >
            <div>
              <h2 className="font-semibold">Verify requirement</h2>
              <p className="mt-0.5 text-sm text-muted">
                Confirm quantity and UOM. Once checked, you can create the <strong>Sales Order</strong>.
              </p>
            </div>
            <div className="rounded-lg border border-border/70 bg-background/60 px-3 py-2.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">Lead quantity &amp; UOM</p>
              {items.length === 0 ? (
                <p className="mt-1.5 text-sm text-muted">No requested items on this lead.</p>
              ) : (
                <ul className="mt-1.5 space-y-1.5">
                  {items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
                      <span className="min-w-0 truncate font-medium">{item.productName}</span>
                      <span className="shrink-0 tabular-nums font-semibold">
                        Qty {item.quantity} · {formatUomLabel(item.uom)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="grid gap-2.5 text-sm">
              {VERIFY_CHECKS.map(({ key, label, detail }) => (
                <label
                  key={key}
                  className="flex items-start gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-[var(--success)]"
                    checked={checks[key]}
                    onChange={(event) =>
                      setChecks((current) => ({ ...current, [key]: event.target.checked }))
                    }
                  />
                  <span>
                    <span className="font-medium">{label}</span>
                    <span className="mt-0.5 block text-xs text-muted">{detail}</span>
                  </span>
                </label>
              ))}
            </div>
            <Field label="Verification notes">
              <textarea
                className={`${controlClass} min-h-20`}
                value={verifyNotes}
                onChange={(event) => setVerifyNotes(event.target.value)}
                placeholder="Any clarification agreed with the customer"
              />
            </Field>
            <FormFeedback error={verifyPost.error} success={verifyPost.success} />
            {quantityConfirmed ? (
              <Button
                pending={verifyPost.pending}
                onClick={() => {
                  void (async () => {
                    if (!showConvert) {
                      const result = await verifyPost.post(
                        `/api/v1/leads/${leadId}/verify`,
                        { checks, verificationNotes: verifyNotes || undefined },
                        { successMessage: "Lead marked as qualified." },
                      );
                      if (!result) return;
                      setQualifiedLocally(true);
                    }
                    setReviewOpen(true);
                  })();
                }}
              >
                Create Sales Order
              </Button>
            ) : null}
          </section>
        ) : null}

        {showConvert ? (
          <section className="space-y-3 rounded-xl border border-emerald-300 bg-card p-4">
            <div>
              <h2 className="font-semibold">Create Sales Order</h2>
              <p className="text-sm text-muted">
                Preview lead data only — sales order fields are mapped automatically from this lead and its
                sent quotation ({leadOrderTypeLabel(orderType)}).
              </p>
            </div>
            {!reviewOpen ? (
              <Button onClick={() => setReviewOpen(true)}>Create Sales Order</Button>
            ) : null}
            {reviewOpen ? (
              <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-4" aria-label="Preview sales order from lead">
                <div>
                  <h3 className="font-semibold">Sales order preview (from lead)</h3>
                  <p className="mt-0.5 text-sm text-muted">
                    No extra fields to fill. Confirm to create the sales order with this mapped data.
                  </p>
                </div>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-muted">Customer</dt>
                    <dd>{customer.name}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Contact</dt>
                    <dd>
                      {customer.contact} · {customer.phone}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Email</dt>
                    <dd>{customer.email || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Address</dt>
                    <dd>{customer.address || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Customer record</dt>
                    <dd>{customer.linked || "Will reuse a matching customer or create one"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Order type</dt>
                    <dd>{leadOrderTypeLabel(orderType)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Required delivery (from lead)</dt>
                    <dd>{initialRequired || "Not specified"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">Promised delivery (from lead)</dt>
                    <dd>{initialPromised || "Not specified"}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-muted">Quotation (auto)</dt>
                    <dd>
                      {selectedQuotation
                        ? `${selectedQuotation.quotationNumber} v${selectedQuotation.version} (${selectedQuotation.status})`
                        : "No sent / accepted quotation found on this lead"}
                    </dd>
                  </div>
                </dl>
                {isPromisedLatePreview ? (
                  <p className="rounded-lg border border-red-700 bg-red-600 p-3 text-sm text-white">
                    Notice: Promised date ({initialPromised}) is later than customer&apos;s required date (
                    {initialRequired}).
                  </p>
                ) : null}
                {!quotationOptions.length ? (
                  <AlertCallout>
                    Create a quotation, get senior price approval, and mark it sent on this lead — then convert.
                  </AlertCallout>
                ) : null}
                {blockedProductLines.length ? (
                  <AlertCallout>
                    {blockedProductLines.length} line(s) still need a product and positive unit price
                    before the sales order can be created.
                  </AlertCallout>
                ) : null}
                <div className="space-y-3">
                  {items.map((item) => {
                    const selectedProductId = productSelections[item.id] || item.productId || "";
                    const available = selectedProductId ? stockByProduct[selectedProductId] ?? 0 : 0;
                    const qty = Number(item.quantity);
                    const product = products.find((row) => row.id === selectedProductId);
                    const moq = product?.minOrderQty ? Number(product.minOrderQty) : null;
                    const unitPrice = prices[item.id] || item.targetPrice || item.configuredPrice || "";
                    const isFreeSpec =
                      !selectedProductId &&
                      Boolean(item.parentProductId) &&
                      Boolean(unitPrice) &&
                      Number(unitPrice) > 0;
                    const inStockHint =
                      selectedProductId && qty > 0 ? available >= qty : null;
                    return (
                      <div key={item.id} className="rounded-md border border-border bg-card p-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-medium">{item.productName}</p>
                            <p className="text-xs text-muted">
                              {item.quantity} {formatUomLabel(item.uom)}
                              {product
                                ? ` · ${product.name}`
                                : isFreeSpec
                                  ? " · From lead specification"
                                  : " · No sales product linked"}
                              {selectedProductId
                                ? ` · Stock ${available.toLocaleString("en-IN")} ${formatUomLabel(product?.uom ?? item.uom)}`
                                : ""}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              inStockHint === true
                                ? "bg-success-soft text-success"
                                : inStockHint === false
                                  ? "bg-warning-soft text-warning"
                                  : isFreeSpec
                                    ? "bg-info/10 text-info"
                                    : "bg-neutral-soft text-neutral"
                            }`}
                          >
                            {inStockHint === true
                              ? "Likely in stock"
                              : inStockHint === false
                                ? "Likely must produce"
                                : isFreeSpec
                                  ? "Lead specs"
                                  : "Product pending"}
                          </span>
                        </div>
                        <dl className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                          <div>
                            <dt className="text-muted">Unit price</dt>
                            <dd className="font-medium">{unitPrice ? `₹${unitPrice}` : "—"}</dd>
                          </div>
                          <div>
                            <dt className="text-muted">Sales product</dt>
                            <dd className="font-medium">
                              {product?.name || (isFreeSpec ? "Auto from lead" : "—")}
                            </dd>
                          </div>
                        </dl>
                        {moq != null && qty < moq ? (
                          <p className="mt-1 text-xs font-medium text-warning">Below MOQ ({moq})</p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <FormFeedback error={convertPost.error} success={convertPost.success} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    pending={convertPost.pending}
                    disabled={!canConfirmConvert}
                    onClick={() =>
                      void convertPost.post(
                        `/api/v1/leads/${leadId}/convert`,
                        {
                          promisedDate: initialPromised || undefined,
                          quotationId: acceptedQuotationId,
                          lines: items.map((item) => ({
                            leadItemId: item.id,
                            productId:
                              productSelections[item.id] || item.productId || undefined,
                            unitPrice: prices[item.id] || undefined,
                          })),
                        },
                        { successMessage: "Sales Order created from lead data." },
                      )
                    }
                  >
                    Confirm and Create Sales Order
                  </Button>
                  <Button tone="ghost" disabled={convertPost.pending} onClick={() => setReviewOpen(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        ) : null}
        </CreateDialog>
      ) : null}
      {showFulfillmentPreview && !showConvert && products.length > 0 ? (
        <CreateDialog secondary label="Fulfillment preview" title="Fulfillment preview">
          <section className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div>
              <h2 className="font-semibold">Stock & MOQ (quotation)</h2>
              <p className="text-sm text-muted">
                Indicative availability before conversion. Sales order will use products already linked on the lead / quotation.
              </p>
            </div>
            <ul className="space-y-2 text-sm">
              {items.map((item) => {
                const productId =
                  productSelections[item.id] ??
                  (item.productId && products.some((p) => p.id === item.productId)
                    ? item.productId
                    : "");
                const product = productId ? products.find((p) => p.id === productId) : undefined;
                const qty = Number(item.quantity) || 0;
                const available = productId ? (stockByProduct[productId] ?? 0) : 0;
                const moq = product?.minOrderQty ? Number(product.minOrderQty) : null;
                const belowMoq = moq != null && qty > 0 && qty < moq;
                const inStockHint = productId && qty > 0 ? available >= qty : null;
                return (
                  <li
                    key={item.id}
                    className="rounded-lg border border-border/70 bg-background/60 px-3 py-2"
                  >
                    <p className="font-medium">{item.productName}</p>
                    <p className="text-xs text-muted">
                      {item.quantity} {formatUomLabel(item.uom)}
                      {product ? ` · ${product.name}` : " · No stock SKU linked yet"}
                    </p>
                    {productId ? (
                      <p className="mt-1 text-xs">
                        Available {available} {formatUomLabel(product?.uom ?? item.uom)} ·{" "}
                        {inStockHint === true ? (
                          <span className="font-medium text-success">Likely in stock</span>
                        ) : inStockHint === false ? (
                          <span className="font-medium text-warning">Likely must produce / backorder</span>
                        ) : null}
                        {belowMoq ? (
                          <span className="ml-2 font-medium text-warning">
                            Below MOQ ({moq} {formatUomLabel(product?.uom)})
                          </span>
                        ) : null}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </CreateDialog>
      ) : null}

      {ConfirmDialog}
    </>
  );
}
