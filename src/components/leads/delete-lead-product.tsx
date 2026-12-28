"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { savePricing } from "./save-pricing";

export function DeleteLeadProduct({ leadId, updatedAt, itemId, pricingVersion, label }: {
  leadId: string; updatedAt: string; itemId: string; pricingVersion: string; label: string;
}) {
  const router = useRouter();
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const key = useRef("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);

  async function remove() {
    if (!reason.trim() || pending || deleted) return;
    setPending(true);
    setError("");
    try {
      const response = await savePricing("/api/v1/leads/" + leadId + "/items-delete", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": key.current },
        body: JSON.stringify({ itemId, pricingVersion, updatedAt, reason: reason.trim() }),
      });
      if (!response) return;
      const body = await response.json();
      if (!response.ok) {
        setError(body.error?.message || "Could not delete this product. Refresh and try again.");
        return;
      }
      setDeleted(true);
      dialog.current?.close();
      toast.success("Product deleted from the lead.");
      router.refresh();
    } catch {
      setError("Could not confirm deletion. Refresh the lead to check before trying again.");
    } finally {
      setPending(false);
    }
  }

  return <>
    <button type="button" disabled={deleted} aria-label={"Delete " + label}
      className="inline-flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
      onClick={() => {
        key.current = crypto.randomUUID();
        setError("");
        setReason("");
        dialog.current?.showModal();
      }}>
      <Trash2 size={15} /> Delete item
    </button>
    <dialog ref={dialog} aria-labelledby={heading} onCancel={e => { if (pending) e.preventDefault(); }}
      className="fixed inset-0 m-auto w-[min(28rem,94vw)] rounded-xl bg-card p-5 text-left text-foreground shadow-xl backdrop:bg-black/40">
      <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); void remove(); }}>
        <h2 id={heading} className="text-lg font-semibold">Delete product from lead?</h2>
        <p className="break-words font-medium">{label}</p>
        <p>This will remove the product from this lead and linked draft quotations. Your name, the time and your reason will be recorded. This cannot be undone.</p>
        <label className="grid gap-1 font-medium">Reason for deletion (required)
          <textarea required maxLength={500} rows={3} disabled={pending} value={reason}
            onChange={e => setReason(e.target.value)} placeholder="Why is this product being removed?"
            className="w-full rounded-md border border-border bg-transparent p-2 font-normal" />
        </label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" disabled={pending} className="btn-ghost" onClick={() => dialog.current?.close()}>Cancel</button>
          <button disabled={pending || !reason.trim() || deleted} className="rounded-md bg-red-700 px-4 py-2 font-medium text-white disabled:opacity-50">
            {pending ? "Deleting…" : "Delete product"}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
