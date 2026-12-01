"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Package } from "lucide-react";
import { StatusBadge } from "@/components/status-badge";
import { formatQty, labelFor, money, toneFor } from "@/lib/format";

type PastOrderItem = {
  id: string;
  qtyOrdered: string | number;
  unitPrice: string | number;
  taxPct: string | number;
  discountPct: string | number;
  uom: string;
  product: { id: string; name: string };
};

type PastOrder = {
  id: string;
  number: string;
  status: string;
  priority: string;
  orderDate: string;
  requiredDeliveryDate: string | null;
  promisedDate: string | null;
  poNumber: string | null;
  advanceAmount: string | number | null;
  items: PastOrderItem[];
};

function formatDateOnly(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(value));
}

function lineAmount(item: PastOrderItem) {
  const qty = Number(item.qtyOrdered) || 0;
  const price = Number(item.unitPrice) || 0;
  const discount = Number(item.discountPct) || 0;
  const tax = Number(item.taxPct) || 0;
  const afterDiscount = qty * price * (1 - discount / 100);
  return afterDiscount * (1 + tax / 100);
}

function orderTotal(order: PastOrder) {
  return order.items.reduce((sum, item) => sum + lineAmount(item), 0);
}

export function CustomerPastOrders({
  customerId,
  customerLabel,
}: {
  customerId: string;
  customerLabel?: string;
}) {
  const [orders, setOrders] = useState<PastOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!customerId) {
      setOrders([]);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setOrders([]);

    void (async () => {
      try {
        const response = await fetch(
          `/api/v1/sales/orders?customerId=${encodeURIComponent(customerId)}`,
          { signal: controller.signal },
        );
        const json = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(json?.error?.message ?? "Could not load past orders.");
        }
        setOrders(Array.isArray(json?.data) ? (json.data as PastOrder[]) : []);
      } catch (err) {
        if (controller.signal.aborted) return;
        setOrders([]);
        setError(err instanceof Error ? err.message : "Could not load past orders.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [customerId]);

  if (!customerId) return null;

  return (
    <div className="mt-4 rounded-xl border border-border bg-surface-muted/40 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold tracking-tight">Past orders</h3>
          <p className="text-xs text-muted">
            {customerLabel
              ? `Recent sales history for ${customerLabel}`
              : "Recent sales history for this customer"}
          </p>
        </div>
        {!loading && !error && orders.length > 0 ? (
          <span className="text-xs text-muted">
            {orders.length} recent {orders.length === 1 ? "order" : "orders"}
          </span>
        ) : null}
      </div>

      {loading ? (
        <p className="mt-3 text-sm text-muted">Loading past orders…</p>
      ) : null}

      {error ? (
        <p className="mt-3 text-sm text-danger">{error}</p>
      ) : null}

      {!loading && !error && orders.length === 0 ? (
        <p className="mt-3 text-sm text-muted">No previous sales orders for this customer.</p>
      ) : null}

      {!loading && !error && orders.length > 0 ? (
        <ul className="mt-3 space-y-3">
          {orders.map((order) => {
            const total = orderTotal(order);
            return (
              <li
                key={order.id}
                className="rounded-lg border border-border bg-card p-3.5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/sales/${order.id}`}
                        className="text-sm font-semibold text-info hover:underline"
                      >
                        {order.number}
                      </Link>
                      <StatusBadge
                        label={labelFor(order.status)}
                        tone={toneFor(order.status)}
                      />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Ordered {formatDateOnly(order.orderDate)}
                      <span className="mx-1.5 text-border">·</span>
                      Priority {labelFor(order.priority)}
                      {order.poNumber?.trim() ? (
                        <>
                          <span className="mx-1.5 text-border">·</span>
                          PO {order.poNumber.trim()}
                        </>
                      ) : null}
                    </p>
                  </div>
                  {total > 0 ? (
                    <p className="shrink-0 text-sm font-semibold tabular-nums">
                      {money(total)}
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 border-t border-border/80 pt-3">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
                    <Package className="size-3.5" aria-hidden />
                    Products
                  </p>
                  <ul className="space-y-1">
                    {order.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm"
                      >
                        <span className="font-medium">{item.product.name}</span>
                        <span className="text-muted tabular-nums">
                          {formatQty(item.qtyOrdered, item.uom)}
                          {Number(item.unitPrice) > 0 ? (
                            <span className="ml-2">@ {money(item.unitPrice)}</span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>

                <dl className="mt-3 grid gap-2 border-t border-border/80 pt-3 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-muted">Required delivery</dt>
                    <dd className="mt-0.5 font-medium">
                      {formatDateOnly(order.requiredDeliveryDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Promised</dt>
                    <dd className="mt-0.5 font-medium">
                      {formatDateOnly(order.promisedDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted">Advance</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">
                      {order.advanceAmount != null && Number(order.advanceAmount) > 0
                        ? money(order.advanceAmount)
                        : "—"}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
