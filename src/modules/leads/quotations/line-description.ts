import { inchDimensionDisplayParts } from "@/lib/domain/dimension-units";
import { resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";

type SpecRecord = Record<string, unknown>;

function parseSpecs(value: unknown): SpecRecord {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as SpecRecord;
  return {};
}

function specString(value: unknown) {
  if (value == null || value === "") return "";
  return String(value).trim();
}

function isWeakDescription(text: string | null | undefined) {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return true;
  return (
    t === "hello" ||
    t === "test" ||
    t === "requested material" ||
    t === "requested item" ||
    t === "to be specified" ||
    t.length < 3
  );
}

export type LeadItemLineSource = {
  itemDescription?: string | null;
  specifications?: unknown;
  sizeOrCapacity?: string | null;
  mfgGrade?: string | null;
  gaugeThicknessMm?: { toString(): string } | null;
  product?: { name?: string | null; code?: string | null; grade?: string | null } | null;
  parentProduct?: { name?: string | null; sku?: string | null } | null;
  productVariant?: { displayName?: string | null; sku?: string | null } | null;
};

/** Keep only the base product name (e.g. "Circle"), not grade/finish/thickness suffixes. */
function productBaseName(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s*·\s*/)[0]?.trim() || trimmed;
}

/** Primary product / material title for quotation lines — product name only. */
export function buildLeadItemLineTitle(item: LeadItemLineSource): string {
  const specs = parseSpecs(item.specifications);
  const parentName =
    item.parentProduct?.name?.trim() || specString(specs.productName);
  if (parentName) return productBaseName(parentName);

  const productName = item.product?.name?.trim();
  if (productName) return productBaseName(productName);

  const variantName =
    specString(specs.variantDisplayName) ||
    item.productVariant?.displayName?.trim() ||
    "";
  if (variantName) return productBaseName(variantName);

  if (!isWeakDescription(item.itemDescription)) {
    return productBaseName(item.itemDescription!.trim());
  }

  return "Requested material";
}

function farmaSize(item: LeadItemLineSource, specs: SpecRecord) {
  if (!specs.length && !specs.breadth) return "";
  const config = resolveProductFieldConfig({
    sku: item.parentProduct?.sku || specString(specs.productSku),
    name: item.parentProduct?.name || specString(specs.productName) || item.product?.name,
  });
  if (config?.id !== "farma" && !specs.breadthInputUnit && !specs.lengthEnteredMm) return "";
  const dimension = (key: string) =>
    inchDimensionDisplayParts(key, specs, { catalogUnit: "inch" })?.converted;
  const length = dimension("length");
  const breadth = dimension("breadth");
  if (length && breadth) return `${length} × ${breadth}`;
  return length ? `L ${length}` : breadth ? `B ${breadth}` : "";
}

/** Spec subtitle (grade, thickness, dimensions, finish). */
export function buildLeadItemLineSpecSummary(item: LeadItemLineSource): string {
  const specs = parseSpecs(item.specifications);
  const parts: string[] = [];

  const grade = specString(item.mfgGrade ?? specs.grade ?? item.product?.grade);
  if (grade) parts.push(`Grade ${grade}`);

  const thickness = specString(
    specs.thicknessConvertedMm ?? specs.thickness ?? item.gaugeThicknessMm?.toString(),
  );
  if (thickness) {
    const gauge = specString(specs.thicknessGauge);
    const asGauge = specs.thicknessInputUnit === "gauge" && gauge;
    parts.push(asGauge ? `${gauge} SWG → ${thickness} mm` : `${thickness} mm`);
  }

  const widthMm = specString(specs.widthConvertedMm ?? specs.width);
  const widthGauge = specString(specs.widthGauge);
  const widthAsGauge = specs.thicknessInputUnit === "gauge" && widthGauge;
  const length = specString(specs.length);
  const diameterKeys = ["diameter", "wireDiameterMm", "innerDiameterMm", "outerDiameterMm"] as const;
  const diameterKey = diameterKeys.find(
    (key) => specString(specs[key]) || specs[`${key}InputUnit`] === "inch",
  );
  const diameter = diameterKey ? specString(specs[diameterKey]) : "";
  const dimensions = farmaSize(item, specs);
  if (dimensions) parts.push(dimensions);
  else if (widthMm && length) {
    parts.push(
      widthAsGauge
        ? `${widthGauge} SWG → ${widthMm} × ${length} mm`
        : `${widthMm} × ${length} mm`,
    );
  } else if (widthMm) {
    parts.push(widthAsGauge ? `W ${widthGauge} SWG → ${widthMm} mm` : `W ${widthMm} mm`);
  } else if (length) parts.push(`L ${length} mm`);
  else if (diameter && diameterKey) {
    const inch = specString(specs[`${diameterKey}Inch`]);
    const asInch = specs[`${diameterKey}InputUnit`] === "inch" && inch;
    parts.push(asInch ? `Ø ${inch}" → ${diameter} mm` : `Ø ${diameter} mm`);
  }

  const finish = specString(specs.finish);
  if (finish) parts.push(String(finish));

  const size = specString(item.sizeOrCapacity ?? specs.size);
  if (size && !parts.some((p) => p.includes(size))) parts.push(size);

  const sku =
    item.productVariant?.sku?.trim() ||
    item.parentProduct?.sku?.trim() ||
    item.product?.code?.trim() ||
    specString(specs.productSku ?? specs.sku);
  if (sku) parts.push(`SKU ${sku}`);

  return parts.join(" · ");
}

export function buildLeadItemLineDescription(item: LeadItemLineSource): string {
  const title = buildLeadItemLineTitle(item);
  const specs = buildLeadItemLineSpecSummary(item);
  if (specs) return `${title} — ${specs}`;
  return title;
}

/** Display inch sizes as "8 inch" instead of the " symbol. */
function formatInchSizeLabel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const asInchMark = trimmed.match(/^(\d+(?:\.\d+)?)\s*"$/);
  if (asInchMark) return `${asInchMark[1]} inch`;
  if (/^\d+(?:\.\d+)?\s*inch(es)?$/i.test(trimmed)) {
    return trimmed.replace(/\s*inches?$/i, " inch");
  }
  return trimmed;
}

export function buildLeadItemSizeColumn(item: LeadItemLineSource, fallback?: string | null) {
  const specs = parseSpecs(item.specifications);
  const size = specString(item.sizeOrCapacity ?? specs.size ?? fallback);
  if (size) return formatInchSizeLabel(size);

  const dimensions = farmaSize(item, specs);
  if (dimensions) return dimensions;
  const width = specString(specs.widthConvertedMm ?? specs.width);
  const length = specString(specs.length);
  if (width && length) return `${width} × ${length} mm`;
  if (width) return `${width} mm`;
  if (length) {
    const lengthInch = specString(specs.lengthInch);
    if (specs.lengthInputUnit === "inch" && lengthInch) return `${lengthInch} inch`;
    return `${length} mm`;
  }

  const diameterKeys = ["diameter", "wireDiameterMm", "innerDiameterMm", "outerDiameterMm"] as const;
  const diameterKey = diameterKeys.find(
    (key) => specString(specs[key]) || specs[`${key}InputUnit`] === "inch",
  );
  if (diameterKey) {
    const inch = specString(specs[`${diameterKey}Inch`]);
    if (specs[`${diameterKey}InputUnit`] === "inch" && inch) return `${inch} inch`;
    const diameter = specString(specs[diameterKey]);
    if (diameter) return `${diameter} mm`;
  }

  const fallbackLabel = fallback?.trim();
  return fallbackLabel ? formatInchSizeLabel(fallbackLabel) : "—";
}

export function buildLeadItemGradeColumn(item: LeadItemLineSource, fallback?: string | null) {
  const specs = parseSpecs(item.specifications);
  return (
    specString(item.mfgGrade ?? specs.grade ?? item.product?.grade ?? fallback) || "—"
  );
}

export type QuotationLineForDisplay = {
  description?: string | null;
  grade?: string | null;
  size?: string | null;
  product?: LeadItemLineSource["product"];
  leadItem?: LeadItemLineSource | null;
};

/** Resolve PDF/UI line text from linked lead item when available. */
export function quotationLinePresentation(line: QuotationLineForDisplay) {
  const src: LeadItemLineSource | null = line.leadItem
    ? {
        ...line.leadItem,
        product: line.leadItem.product ?? line.product ?? undefined,
      }
    : null;

  if (src) {
    const title = buildLeadItemLineTitle(src);
    const spec = buildLeadItemLineSpecSummary(src);
    return {
      title,
      spec,
      grade: buildLeadItemGradeColumn(src, line.grade),
      size: buildLeadItemSizeColumn(src, line.size),
    };
  }

  const raw = line.description?.trim() || line.product?.name?.trim() || "—";
  const storedSize = line.size?.trim()
    ? formatInchSizeLabel(line.size.trim())
    : "—";
  const dash = raw.indexOf(" — ");
  if (dash > 0) {
    return {
      title: productBaseName(raw.slice(0, dash)),
      spec: raw.slice(dash + 3),
      grade: line.grade?.trim() || "—",
      size: storedSize,
    };
  }

  return {
    title: productBaseName(raw),
    spec: "",
    grade: line.grade?.trim() || "—",
    size: storedSize,
  };
}
