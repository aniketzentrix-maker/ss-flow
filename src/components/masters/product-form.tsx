"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, controlClass } from "@/components/ui";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import type { BusinessKind } from "@/lib/domain/business-categories";

type InitialProduct = {
  businessKind: BusinessKind;
  name: string;
  sku: string;
  baseUnitSymbol: string;
  allowedUomSymbols?: string[];
  gstPercent?: string;
  description: string;
};

export function ProductCreateForm({ units, productId, initial }: {
  units: { symbol: string; name: string }[];
  productId?: string;
  initial?: InitialProduct;
}) {
  const router = useRouter();
  const { post, pending, error, success } = usePost();
  const [base, setBase] = useState(initial?.baseUnitSymbol || units.find(u => u.symbol === "KG")?.symbol || units[0]?.symbol || "");
  const [extra, setExtra] = useState((initial?.allowedUomSymbols ?? []).filter(s => s !== base));
  return (
    <form className="grid gap-5 md:grid-cols-2" onSubmit={async event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const url = "/api/v1/masters/catalog-products";
      const saved = await post<{ id: string }>(productId ? url + "/" + productId : url, {
        name: data.get("name"), businessKind: data.get("businessKind"),
        baseUnitSymbol: base, allowedUomSymbols: [base, ...extra.filter(s => s !== base)],
        gstPercent: data.get("gstPercent"), description: data.get("description"),
      }, { silent: true });
      if (saved?.id) router.push("/products/catalog/" + saved.id);
    }}>
      <Field label="Business category" required>
        <select name="businessKind" className={controlClass} defaultValue={initial?.businessKind ?? ""} required>
          <option value="">Select category</option>
          <option value="trading">Trading</option>
          <option value="manufactured">Manufactured</option>
        </select>
      </Field>
      <Field label="Product name" required>
        <input className={controlClass} name="name" defaultValue={initial?.name} placeholder="Coil" required minLength={2} maxLength={150} />
      </Field>
      <Field label="Default unit">
        <select className={controlClass} value={base} onChange={event => setBase(event.target.value)} required>
          {units.map(u => <option key={u.symbol} value={u.symbol}>{u.symbol} / {u.name}</option>)}
        </select>
      </Field>
      <Field label="GST">
        <select className={controlClass} name="gstPercent" defaultValue={initial?.gstPercent ?? "18"}>
          <option value="5">5%</option><option value="18">18%</option>
        </select>
      </Field>
      <details className="rounded-xl border border-border p-4 md:col-span-2">
        <summary className="cursor-pointer text-sm font-medium">Additional units and notes (optional)</summary>
        <div className="my-4 flex flex-wrap gap-4">
          {units.map(({symbol}) => <label key={symbol} className="flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={base === symbol} checked={base === symbol || extra.includes(symbol)}
              onChange={e => setExtra(e.target.checked ? [...extra, symbol] : extra.filter(s => s !== symbol))} />
            {symbol}
          </label>)}
        </div>
        <Field label="Description"><textarea className={controlClass} name="description" defaultValue={initial?.description} /></Field>
      </details>
      <div className="space-y-3 md:col-span-2">
        <p className="text-sm text-muted">{initial ? "Product code " + initial.sku : "Product code is generated on save."} Manage grades, finishes and sizes in the catalog masters.</p>
        <FormFeedback error={error || (!units.length ? "Add an active unit in the Units master first." : null)} success={success} />
        <Button pending={pending} disabled={!units.length}>{productId ? "Save changes" : "Create product"}</Button>
      </div>
    </form>
  );
}
