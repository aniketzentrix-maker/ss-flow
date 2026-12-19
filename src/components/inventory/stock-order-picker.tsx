"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { controlClass } from "@/components/ui";

export function StockOrderPicker({ orders, selected }: {
  orders: { id: string; label: string }[];
  selected?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <label className="grid gap-2 rounded-xl border border-border bg-card p-4 text-sm font-medium">
      Purchase Order ID
      <select className={controlClass} value={selected ?? ""} disabled={pending || !orders.length}
        onChange={event => {
          const id = event.target.value;
          startTransition(() => router.replace("/receipts/new?order=" + id, { scroll: false }));
        }}>
        <option value="" disabled>{orders.length ? "Select PO ID" : "No open purchase orders"}</option>
        {orders.map(order => <option key={order.id} value={order.id}>{order.label}</option>)}
      </select>
      <span className="text-sm font-normal text-muted" role="status">
        {pending ? "Loading order..." : "Approved, sent and partially received purchase orders are available."}
      </span>
    </label>
  );
}
