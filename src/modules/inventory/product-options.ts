type CatalogProduct = { productId: string; name: string };

// Only product IDs are valid filter values. Never turn a legacy stock label
// into a product by trimming its grade or dimensions.
export function inventoryProductOptions(products: readonly CatalogProduct[]) {
  const options = new Map<string, string>();
  for (const { productId, name } of products) {
    const label = name.trim();
    if (!productId || !label || /\s\u00b7\s/.test(label)) continue;
    options.set(productId, label);
  }
  return Array.from(options, ([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
