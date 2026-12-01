"use client";

import { useMemo, useState } from "react";
import { AlertCallout } from "@/components/alert-callout";
import { Button, Field, controlClass } from "@/components/ui";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";

type ReservedBatch = {
  id: string;
  label: string;
  qty: string;
};

type DispatchLine = {
  id: string;
  productId: string;
  productName: string;
  qtyOrdered: string;
  qtyDispatched: string;
  uom: string;
  reservedBatches: ReservedBatch[];
};

export function SalesOrderTradingDispatch({
  orderNumber,
  customerId,
  customerName,
  canDispatch,
  leadAddress,
  orderDeliveryAddress,
  lines,
}: {
  orderId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  canDispatch: boolean;
  leadAddress: string;
  orderDeliveryAddress: string;
  lines: DispatchLine[];
}) {
  const initialAddress = orderDeliveryAddress.trim() || leadAddress.trim();
  const [deliveryAddress, setDeliveryAddress] = useState(initialAddress);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      lines.map((line) => {
        const open = Math.max(0, Number(line.qtyOrdered) - Number(line.qtyDispatched));
        return [line.id, open > 0 ? String(open) : ""];
      }),
    ),
  );
  const [batchByLine, setBatchByLine] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      lines.map((line) => [line.id, line.reservedBatches[0]?.id ?? ""]),
    ),
  );
  const { post, pending, error, success } = usePost();
  const [activeLineId, setActiveLineId] = useState<string | null>(null);

  const openLines = useMemo(
    () =>
      lines.filter((line) => Number(line.qtyOrdered) - Number(line.qtyDispatched) > 0),
    [lines],
  );

  if (!openLines.length) {
    return (
      <section className="rounded-xl border border-border bg-card p-4 md:p-5 space-y-2">
        <h2 className="font-semibold">Dispatch (trading)</h2>
        <p className="text-sm text-muted">
          All open quantity on this sales order is already dispatched.
        </p>
        {orderDeliveryAddress ? (
          <p className="text-sm">
            <span className="text-muted">Last confirmed delivery address · </span>
            {orderDeliveryAddress}
          </p>
        ) : null}
      </section>
    );
  }

  async function dispatchLine(line: DispatchLine) {
    if (!canDispatch) {
      toast.error("You need dispatch permission to ship this order.");
      return;
    }
    const address = deliveryAddress.trim();
    if (!address) {
      toast.error("Enter / confirm the delivery address before dispatch.");
      return;
    }
    const batchId = batchByLine[line.id];
    if (!batchId) {
      toast.error(`No reserved QC-pass batch available for ${line.productName}.`);
      return;
    }
    const qty = (qtyByLine[line.id] ?? "").trim();
    const open = Number(line.qtyOrdered) - Number(line.qtyDispatched);
    if (!qty || !(Number(qty) > 0) || Number(qty) > open) {
      toast.error(`Enter a dispatch qty between 0 and ${open} ${line.uom}.`);
      return;
    }
    setActiveLineId(line.id);
    await post(
      "/api/v1/dispatch",
      {
        customerId,
        batchId,
        qty,
        salesOrderItemId: line.id,
        deliveryAddress: address,
      },
      {
        successMessage: `Dispatched ${qty} ${line.uom} for ${orderNumber}.`,
      },
    );
    setActiveLineId(null);
  }

  return (
    <section className="rounded-xl border border-emerald-300/70 bg-card p-4 md:p-5 space-y-4">
      <div>
        <h2 className="font-semibold">Dispatch (trading stock)</h2>
        <p className="mt-0.5 text-sm text-muted">
          This sales order is ready-stock / trading. Confirm delivery address and dispatch reserved
          batches from here — no separate Dispatch page needed.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          Delivery address
        </p>
        {leadAddress.trim() ? (
          <p className="text-sm">
            <span className="text-muted">From lead · </span>
            {leadAddress.trim()}
          </p>
        ) : (
          <AlertCallout>
            No address was captured on the lead — confirm the delivery address here.
          </AlertCallout>
        )}
        <Field
          label="Confirm / edit delivery address"
          detail="Material will be shipped to this address"
        >
          <textarea
            className={`${controlClass} min-h-20`}
            value={deliveryAddress}
            onChange={(event) => setDeliveryAddress(event.target.value)}
            placeholder="Full delivery address"
            disabled={!canDispatch || pending}
          />
        </Field>
        <p className="text-xs text-muted">
          Customer · <span className="font-medium text-foreground">{customerName}</span>
        </p>
      </div>

      <div className="space-y-3">
        {openLines.map((line) => {
          const open = Math.max(0, Number(line.qtyOrdered) - Number(line.qtyDispatched));
          const linePending = pending && activeLineId === line.id;
          return (
            <div key={line.id} className="rounded-lg border border-border p-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{line.productName}</p>
                  <p className="text-xs text-muted">
                    Ordered {line.qtyOrdered} {line.uom} · Dispatched {line.qtyDispatched} {line.uom} ·
                    Open {open} {line.uom}
                  </p>
                </div>
              </div>
              {line.reservedBatches.length ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Reserved batch">
                    <select
                      className={controlClass}
                      value={batchByLine[line.id] ?? ""}
                      disabled={!canDispatch || pending}
                      onChange={(event) =>
                        setBatchByLine((current) => ({
                          ...current,
                          [line.id]: event.target.value,
                        }))
                      }
                    >
                      {line.reservedBatches.map((batch) => (
                        <option key={batch.id} value={batch.id}>
                          {batch.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={`Dispatch qty (${line.uom})`}>
                    <input
                      className={controlClass}
                      inputMode="decimal"
                      value={qtyByLine[line.id] ?? ""}
                      disabled={!canDispatch || pending}
                      onChange={(event) =>
                        setQtyByLine((current) => ({
                          ...current,
                          [line.id]: event.target.value,
                        }))
                      }
                    />
                  </Field>
                </div>
              ) : (
                <AlertCallout>
                  No reserved QC-pass batch was found for this line. Stock may have been released
                  after approval — re-check inventory and re-approve reservation if needed.
                </AlertCallout>
              )}
              {canDispatch && line.reservedBatches.length ? (
                <Button
                  pending={linePending}
                  disabled={pending}
                  onClick={() => void dispatchLine(line)}
                >
                  Dispatch this line
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>

      <FormFeedback error={error} success={success} />
      {!canDispatch ? (
        <AlertCallout>
          Dispatch permission is required to ship from this page.
        </AlertCallout>
      ) : null}
    </section>
  );
}
