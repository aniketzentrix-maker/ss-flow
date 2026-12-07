"use client";

import { useForm } from "react-hook-form";
import { FormFeedback } from "@/components/form-feedback";
import { Button, Field, controlClass } from "@/components/ui";
import { usePost } from "@/components/use-post";
import { formatQty } from "@/lib/format";

export type SalesOrderBomLine = {
  productId: string;
  productName: string;
  productCode: string;
  qtyOrdered: string;
  uom: string;
  productType: string;
  category: string;
};

export function SalesOrderBomCard({
  orderId,
  orderNumber,
  lines,
  materials,
  canManageBom,
}: {
  orderId: string;
  orderNumber: string;
  lines: SalesOrderBomLine[];
  materials: { id: string; name: string; code: string; uom: string }[];
  canManageBom: boolean;
}) {
  if (!lines.length) return null;

  return (
    <section className="space-y-4 rounded-xl border border-warning/40 bg-warning/5 p-4 md:p-5">
      <div>
        <h2 className="font-semibold text-foreground">BOM required before approve</h2>
        <p className="mt-1 text-sm text-muted">
          These manufactured lines on {orderNumber} need an active bill of materials. Create the BOM
          here, then approve the order.
        </p>
      </div>
      <div className="space-y-4">
        {lines.map((line) => (
          <article
            key={line.productId}
            className="rounded-xl border border-border bg-card p-4 shadow-sm"
          >
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">Product</dt>
                <dd className="mt-1 text-sm font-semibold">{line.productName}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">SKU / code</dt>
                <dd className="mt-1 text-sm">{line.productCode || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">
                  Order quantity
                </dt>
                <dd className="mt-1 text-sm">{formatQty(line.qtyOrdered, line.uom)}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted">Type</dt>
                <dd className="mt-1 text-sm">
                  {line.productType.replaceAll("_", " ")} · {line.category}
                </dd>
              </div>
            </dl>

            {canManageBom ? (
              materials.length ? (
                <div className="mt-4 border-t border-border pt-4">
                  <p className="mb-3 text-sm font-medium">Create BOM for this product</p>
                  <SalesOrderBomCreateForm
                    productId={line.productId}
                    orderId={orderId}
                    materials={materials}
                  />
                </div>
              ) : (
                <p className="mt-4 text-sm text-danger">
                  No active raw/consumable materials found to use as BOM components. Add a purchase
                  material first.
                </p>
              )
            ) : (
              <p className="mt-4 text-sm text-muted">
                You need <span className="font-medium">production.manage</span> permission to create
                a BOM here. Ask a production user, or open the product BOM page if you have access.
              </p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function SalesOrderBomCreateForm({
  productId,
  orderId,
  materials,
}: {
  productId: string;
  orderId: string;
  materials: { id: string; name: string; code: string; uom: string }[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      scrapRate: "0.05",
      materialId: materials[0]?.id ?? "",
      qtyPer: "0.05",
      lossPct: "0",
      lineType: "metal_sheet" as "metal_sheet" | "consumable" | "subassembly",
    },
  });

  return (
    <form
      className="grid gap-3 md:grid-cols-2 lg:grid-cols-3"
      onSubmit={form.handleSubmit((values) =>
        post(
          `/api/v1/bom/${productId}`,
          {
            scrapRate: values.scrapRate,
            items: [
              {
                materialId: values.materialId,
                qtyPer: values.qtyPer,
                lossPct: values.lossPct || "0",
                lineType: values.lineType,
                uom: materials.find((row) => row.id === values.materialId)?.uom || "KG",
              },
            ],
          },
          {
            redirectTo: `/sales/${orderId}`,
            successMessage: "BOM created. You can approve the sales order now.",
          },
        ),
      )}
    >
      <Field label="Raw / component material" required>
        <select className={controlClass} required {...form.register("materialId")}>
          {materials.map((material) => (
            <option key={material.id} value={material.id}>
              {material.code ? `${material.code} · ` : ""}
              {material.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Qty per finished unit" required>
        <input
          className={controlClass}
          required
          inputMode="decimal"
          placeholder="e.g. 0.05"
          {...form.register("qtyPer")}
        />
      </Field>
      <Field label="Scrap rate" required>
        <input
          className={controlClass}
          required
          inputMode="decimal"
          placeholder="0.05"
          {...form.register("scrapRate")}
        />
      </Field>
      <Field label="Loss %">
        <input
          className={controlClass}
          inputMode="decimal"
          placeholder="0"
          {...form.register("lossPct")}
        />
      </Field>
      <Field label="Line type">
        <select className={controlClass} {...form.register("lineType")}>
          <option value="metal_sheet">Metal sheet</option>
          <option value="consumable">Consumable</option>
          <option value="subassembly">Subassembly</option>
        </select>
      </Field>
      <div className="flex items-end md:col-span-2 lg:col-span-1">
        <Button pending={pending} className="w-full">
          Create BOM
        </Button>
      </div>
      <div className="md:col-span-2 lg:col-span-3">
        <FormFeedback error={error} success={success} />
      </div>
    </form>
  );
}
