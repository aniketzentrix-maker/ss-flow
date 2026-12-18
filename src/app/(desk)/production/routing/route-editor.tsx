"use client";

import { useState } from "react";
import { usePost } from "@/components/use-post";

type Product = {
  id: string; code: string; name: string;
  route?: { id: string; name: string; operations: { name: string; machineType: string | null }[] };
};
const control = "mt-1 block w-full rounded-lg border border-border bg-card p-2";

export function RouteEditor({ products }: { products: Product[] }) {
  const [selected, setSelected] = useState(products[0]?.id);
  const product = products.find(p => p.id === selected);
  if (!product) return <p>No active manufactured materials found.</p>;
  return <section className="space-y-5 rounded-xl border border-border bg-card p-5 text-sm">
    <label className="block">Product
      <select className={control} value={selected} onChange={event => setSelected(event.target.value)}>
        {products.map(p => <option key={p.id} value={p.id}>{p.code} / {p.name}</option>)}
      </select>
    </label>
    <Steps key={product.id + product.route?.id} product={product} />
  </section>;
}

function Steps({ product }: { product: Product }) {
  const { post, pending, error, success } = usePost();
  const [steps, setSteps] = useState(product.route?.operations.map(row => ({
    name: row.name, machineType: row.machineType || "",
  })) || []);
  return <form className="space-y-4" onSubmit={event => {
    event.preventDefault();
    if (!window.confirm("Activate this sequence for future releases of " + product.code + "?")) return;
    void post("/api/v1/production/routing", {
      productId: product.id, name: new FormData(event.currentTarget).get("name"), operations: steps,
    });
  }}>
    <label className="block">Route name<input className={control} required name="name" defaultValue={product.route?.name} /></label>
    {steps.map((step,i) => <div className="grid items-end gap-3 md:grid-cols-3" key={i}>
      {(["name","machineType"] as const).map(field => <label key={field}>
        {field === "name" ? "Stage " + (i+1) : "Machine type"}
        <input className={control} required={field === "name"} value={step[field]} onChange={event =>
          setSteps(steps.map((row,n) => n === i ? { ...row, [field]: event.target.value } : row))} />
      </label>)}
      <div className="flex gap-4 p-2 text-accent">
        {i > 0 && <button type="button" onClick={() => {
          const next = [...steps];
          next.splice(i,1);
          next.splice(i-1,0,step);
          setSteps(next);
        }}>Move up</button>}
        <button type="button" onClick={() => setSteps(steps.filter((_,n) => n !== i))}>Remove</button>
      </div>
    </div>)}
    {error && <p role="alert">{error}</p>}
    {success && <p role="status">{success}</p>}
    <div className="flex gap-5">
      <button type="button" className="text-accent" disabled={steps.length >= 40} onClick={() => setSteps([...steps,{ name:"", machineType:"" }])}>+ Add stage</button>
      <button disabled={pending || !steps.length} className="rounded-lg bg-accent px-4 py-2 text-white disabled:opacity-50">Activate route</button>
    </div>
  </form>;
}
