import Link from "next/link";
import { prisma } from "@/db";
import { CreateDialog } from "@/components/create-dialog";
import { PriceBookCreateForm } from "@/modules/inventory-commercial/forms";
import { PageHeader, EmptyState } from "@/components/ui";
import { requirePage } from "@/lib/access";

export default async function PriceBooksPage() {
  const session = await requirePage("sales.view");
  const plantId = session.plantIds[0];
  const [books, customers, catalogProducts] = await Promise.all([
    prisma.priceBook.findMany({ where: { plantId: { in: session.plantIds } }, include: { customer: true, _count: { select: { entries: true } } }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    prisma.customer.findMany({ where: { plantId: { in: session.plantIds } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    plantId ? prisma.product.findMany({ where: { plantId, isActive: true }, select: { id: true, sku: true, name: true, baseUnit: { select: { symbol: true } }, allowedUoms: { where: { isActive: true, unit: { isActive: true } }, select: { isDefault: true, unit: { select: { symbol: true } } }, orderBy: [{ isDefault: "desc" }, { unit: { symbol: "asc" } }] } }, orderBy: [{ name: "asc" }, { sku: "asc" }] }) : Promise.resolve([]),
  ]);
  const products = catalogProducts.map((product) => ({ id: product.id, label: `${product.sku} · ${product.name}`, uoms: product.allowedUoms.length ? product.allowedUoms.map((row) => ({ symbol: row.unit.symbol, isDefault: row.isDefault })) : [{ symbol: product.baseUnit?.symbol ?? "KG", isDefault: true }] }));
  return <div className="space-y-5"><PageHeader title="Price Books" detail="Maintain customer and quantity tier prices separately from your product catalog." action={session.permissions.has("sales.manage") ? <CreateDialog label="Create price book" title="Create price book"><PriceBookCreateForm customers={customers} products={products} /></CreateDialog> : undefined} />
    {books.length ? <div className="overflow-hidden rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead className="bg-muted/20"><tr><th className="p-3">Name</th><th className="p-3">Customer</th><th className="p-3">Validity</th><th className="p-3">Products / tiers</th><th className="p-3">Status</th></tr></thead><tbody>{books.map((book) => <tr key={book.id} className="border-t border-border"><td className="p-3"><Link className="font-medium text-accent hover:underline" href={`/inventory/price-books/${book.id}`}>{book.name}</Link><div className="text-xs text-muted">{book.description}</div></td><td className="p-3">{book.customer?.name ?? "All customers"}</td><td className="p-3">{book.validFrom?.toLocaleDateString() ?? "Any"} – {book.validUntil?.toLocaleDateString() ?? "Open"}</td><td className="p-3">{book._count.entries}</td><td className="p-3">{book.active ? "Active" : "Inactive"}</td></tr>)}</tbody></table></div> : <EmptyState title="No price books yet" detail="Create a price book to set customer or quantity based prices. Existing product rates are not changed." />}
  </div>;
}
