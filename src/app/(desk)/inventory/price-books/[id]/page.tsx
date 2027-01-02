import { notFound } from "next/navigation";
import { prisma } from "@/db";
import { PageHeader } from "@/components/ui";
import { PriceBookEntryForm } from "@/modules/inventory-commercial/forms";
import { requirePage } from "@/lib/access";

export default async function PriceBookDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage("sales.view"); const { id } = await params;
  const book = await prisma.priceBook.findFirst({ where: { id, plantId: { in: session.plantIds } }, include: { customer: true, entries: { include: { material: true }, orderBy: [{ material: { name: "asc" } }, { minQty: "asc" }] } } });
  if (!book) notFound();
  const catalogProducts = await prisma.product.findMany({ where: { plantId: book.plantId, isActive: true }, select: { id: true, sku: true, name: true, baseUnit: { select: { symbol: true } }, allowedUoms: { where: { isActive: true, unit: { isActive: true } }, select: { isDefault: true, unit: { select: { symbol: true } } }, orderBy: [{ isDefault: "desc" }, { unit: { symbol: "asc" } }] } }, orderBy: [{ name: "asc" }, { sku: "asc" }] });
  const products = catalogProducts.map((product) => ({ id: product.id, label: `${product.sku} · ${product.name}`, uoms: product.allowedUoms.length ? product.allowedUoms.map((row) => ({ symbol: row.unit.symbol, isDefault: row.isDefault })) : [{ symbol: product.baseUnit?.symbol ?? "KG", isDefault: true }] }));
  return <div className="space-y-5"><PageHeader title={book.name} detail={`${book.customer?.name ?? "All customers"} · ${book.currency} · ${book.active ? "Active" : "Inactive"}`} />
    <section className="rounded-xl border border-border bg-card p-4"><h2 className="mb-3 font-semibold">Price tiers</h2>{book.entries.length ? <div className="mb-5 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">Product</th><th className="p-2">Quantity range</th><th className="p-2">UOM</th><th className="p-2">Unit price</th><th className="p-2">Discount</th></tr></thead><tbody>{book.entries.map((entry) => <tr className="border-t border-border" key={entry.id}><td className="p-2">{entry.material.code} · {entry.material.name}</td><td className="p-2">{entry.minQty.toString()} – {entry.maxQty?.toString() ?? "∞"}</td><td className="p-2">{entry.uom}</td><td className="p-2">₹{entry.unitPrice.toFixed(2)}</td><td className="p-2">{entry.discountPct.toString()}%</td></tr>)}</tbody></table></div> : <p className="mb-5 text-sm text-muted">No tiers added yet.</p>}
      {session.permissions.has("sales.manage") && book.active && products.length ? <><h3 className="mb-2 text-sm font-medium">Add product price tier</h3><PriceBookEntryForm bookId={book.id} products={products} /></> : null}
    </section>
  </div>;
}
