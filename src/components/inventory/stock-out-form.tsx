"use client";

import { useState } from "react";
import { Button, Field, controlClass } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import { formatQty } from "@/lib/format";

type Choice = {
  id: string; materialId: string; name: string; batch: string; available: string; uom: string;
};

export function StockOutForm({ choices }: { choices: Choice[] }) {
  const { post, pending, success, error } = usePost();
  const [material, setMaterial] = useState("");
  const [balance, setBalance] = useState("");
  const materials = new Map(choices.map(row => [row.materialId, row.name]));
  const batches = choices.filter(row => row.materialId === material);
  const selected = batches.find(row => row.id === balance);
  if (!choices.length) return <p>No stock is available from confirmed purchase order receipts.</p>;
  return (
    <form className="space-y-4" onSubmit={event => {
      event.preventDefault();
      if (!selected || pending) return;
      const data = new FormData(event.currentTarget);
      if (!window.confirm("Issue " + data.get("qty") + " " + selected.uom + " to " + data.get("destination") + "?")) return;
      void post("/api/v1/inventory/outward", { ...Object.fromEntries(data), balanceId: selected.id },
        { redirectTo: "/inventory/outward", successMessage: "Stock issued." });
    }}>
      <Field label="Material" required>
        <select className={controlClass} required value={material} onChange={event => {
          setMaterial(event.target.value);
          setBalance("");
        }}>
          <option value="">Select material</option>
          {[...materials].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <Field label="Batch" required>
        <select className={controlClass} required disabled={!material} value={balance} onChange={event => setBalance(event.target.value)}>
          <option value="">Select batch</option>
          {batches.map(row => <option key={row.id} value={row.id}>{row.batch}</option>)}
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Available quantity">
          <input className={controlClass} readOnly value={selected ? formatQty(selected.available, selected.uom) : ""} />
        </Field>
        <Field label="Issue quantity" required>
          <input key={balance} className={controlClass} type="number" name="qty" required disabled={!selected}
            min="0.001" step="0.001" max={selected?.available} />
        </Field>
      </div>
      <Field label="Issue to" required>
        <select className={controlClass} name="destination" required defaultValue="">
          <option value="">Select destination</option>
          <optgroup label="Departments">
            <option value="RM">RM</option>
            <option value="SL">SL</option>
            <option value="ACC">ACC</option>
            <option value="Laser">Laser</option>
          </optgroup>
          <optgroup label="Other destinations">
            <option value="Customer">Customer</option>
            <option value="Other">Other</option>
          </optgroup>
        </select>
      </Field>
      <Field label="Remarks" detail="Add the job, person, or reason for this issue."><textarea className={controlClass} name="remarks" maxLength={500} /></Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending} disabled={!selected}>Issue stock</Button>
    </form>
  );
}
