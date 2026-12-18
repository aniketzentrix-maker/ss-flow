"use client";

import { useState } from "react";
import { usePost } from "@/components/use-post";
import { splitSchema } from "@/modules/inventory/split";

export function SplitForm({ batchId, balances }: {
  batchId: string;
  balances: { locationId: string; location: string; available: string }[];
}) {
  const [count, setCount] = useState(2);
  const [validation, setValidation] = useState("");
  const { post, pending, error, success } = usePost();
  if (!balances.length) return <p>No available stock measured in KG at this location.</p>;
  const control = "mt-1 block w-full rounded-lg border border-border bg-card p-2";
  return <form className="space-y-4 rounded-xl border border-border bg-card p-5 text-sm" onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = splitSchema.safeParse({
      ...Object.fromEntries(form), batchId,
      outputs: Array.from({length: count}, (_, i) => ({
        kg: form.get("kg"+i), width: form.get("width"+i), length: form.get("length"+i),
      })),
    });
    if (!parsed.success) return setValidation(parsed.error.issues[0].message);
    setValidation("");
    if (window.confirm("Deduct the input and send all output batches to QC?")) {
      void post("/api/v1/inventory/split", parsed.data, "/inventory/batches/" + batchId + "?tab=overview");
    }
  }}>
    <h2 className="font-semibold">Cut material into traceable batches</h2>
    <label className="block">Source location<select className={control} name="locationId">
      {balances.map(b => <option key={b.locationId} value={b.locationId}>{b.location} / {b.available} kg available</option>)}
    </select></label>
    <div className="grid gap-3 md:grid-cols-3">
      {["input","scrap","loss"].map(key => <label key={key} className="capitalize">{key} (kg)
        <input name={key} className={control} inputMode="decimal" required defaultValue={key === "input" ? "" : "0"} />
      </label>)}
    </div>
    <p className="text-muted">Leave dimensions blank to keep the source measurements. Outputs stay on hold until QC passes.</p>
    {Array.from({length:count},(_,i) => <fieldset key={i} className="grid gap-3 md:grid-cols-3">
      <label>Output {i+1} (kg)<input className={control} name={"kg"+i} required /></label>
      <label>Width (mm)<input className={control} name={"width"+i} /></label>
      <label>Length (mm)<input className={control} name={"length"+i} /></label>
    </fieldset>)}
    <div className="flex gap-4 text-accent">
      {count < 12 && <button type="button" onClick={() => setCount(count+1)}>+ Add output</button>}
      {count > 1 && <button type="button" onClick={() => setCount(count-1)}>Remove last output</button>}
    </div>
    <label className="block">Reason / work reference<input className={control} name="reason" required minLength={3} /></label>
    {(validation || error) && <p role="alert" className="text-red-600">{validation || error}</p>}
    {success && <p role="status">{success}</p>}
    <button disabled={pending || Boolean(success)} className="rounded-lg bg-accent px-4 py-2 text-white">Post split</button>
  </form>;
}
