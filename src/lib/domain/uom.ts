import { fromMilli, toMilli } from "@/lib/domain/qty";

const MASS_IN_KG: Record<string, bigint> = {
  KG: 1n,
  KGS: 1n,
  KILOGRAM: 1n,
  KILOGRAMS: 1n,
  MT: 1000n,
  T: 1000n,
  TON: 1000n,
  TONNE: 1000n,
  TONNES: 1000n,
};

export function normalizeUom(value: string) {
  const unit = value.trim().toUpperCase().replace(/\s+/g, " ");
  if (
    unit === "KGS" ||
    unit === "KILOGRAM" ||
    unit === "KILOGRAMS" ||
    unit === "KILO" ||
    unit === "KILOS"
  ) {
    return "KG";
  }
  if (
    unit === "T" ||
    unit === "MT" ||
    unit === "TON" ||
    unit === "TONS" ||
    unit === "TONNE" ||
    unit === "TONNES" ||
    unit === "METRIC TON" ||
    unit === "METRIC TONS" ||
    unit === "METRIC TONNE" ||
    unit === "METRIC TONNES"
  ) {
    return "MT";
  }
  if (unit === "PC" || unit === "PCS" || unit === "PIECE" || unit === "PIECES") return "PCS";
  if (unit === "MTR" || unit === "METER" || unit === "METERS" || unit === "METRE" || unit === "METRES") {
    return "M";
  }
  if (unit === "INCH" || unit === "INCHES" || unit === "\"") return "IN";
  if (unit === "FOOT" || unit === "FEET") return "FT";
  if (unit === "G" || unit === "GM" || unit === "GRAM" || unit === "GRAMS") return "G";
  if (unit === "MM" || unit === "MILLIMETER" || unit === "MILLIMETERS" || unit === "MILLIMETRE" || unit === "MILLIMETRES") {
    return "MM";
  }
  if (unit === "CM" || unit === "CENTIMETER" || unit === "CENTIMETERS" || unit === "CENTIMETRE" || unit === "CENTIMETRES") {
    return "CM";
  }
  if (unit === "L" || unit === "LTR" || unit === "LITRE" || unit === "LITRES" || unit === "LITER" || unit === "LITERS") {
    return "L";
  }
  return unit.replace(/\s+/g, "_");
}

/** Short UOM label for UI, forms, tables, and docs (kg, pcs — not “Kilogram”). */
export function formatUomLabel(value: string | null | undefined) {
  const raw = (value ?? "").trim();
  if (!raw) return "—";
  const unit = normalizeUom(raw);
  if (unit === "MT") return "MT";
  if (unit === "KG") return "kg";
  if (unit === "PCS") return "pcs";
  if (unit === "FT") return "ft";
  if (unit === "IN") return "in";
  if (unit === "M") return "m";
  if (unit === "G") return "g";
  if (unit === "MM") return "mm";
  if (unit === "CM") return "cm";
  if (unit === "L") return "L";
  // Prefer known short forms; otherwise show compact lowercase symbol text.
  if (/^[A-Z0-9_]+$/.test(unit) && unit.length <= 6) return unit.toLowerCase();
  return raw.toLowerCase();
}

/** Price-per-unit label using the product's pricing UOM, e.g. ₹/kg or ₹/pcs */
export function formatRatePerUom(value: string | null | undefined) {
  return `₹/${formatUomLabel(value || "UOM")}`;
}

/**
 * Context-aware rate label for quotation / lead pricing.
 * Prefer pricing basis (PER_KG / PER_PIECE / PER_MT) over demand quantity UOM —
 * qty may be pcs while the offer rate is still ₹/kg.
 */
export function formatRateLabel(input: {
  pricingBasis?: string | null;
  /** Catalog / intentional rate UOM when basis is unset */
  rateUom?: string | null;
  /** Demand / line quantity UOM — last resort only */
  quantityUom?: string | null;
}) {
  const basis = (input.pricingBasis ?? "").trim().toUpperCase();
  if (basis === "PER_KG") return formatRatePerUom("KG");
  if (basis === "PER_PIECE" || basis === "PER_PCS") return formatRatePerUom("PCS");
  if (basis === "PER_MT") return formatRatePerUom("MT");

  const rateUom = (input.rateUom ?? "").trim();
  if (rateUom) return formatRatePerUom(rateUom);

  const quantityUom = (input.quantityUom ?? "").trim();
  if (quantityUom) return formatRatePerUom(quantityUom);

  return "₹";
}

/** Amount label with currency marker. */
export function formatAmountLabel(label = "Amount") {
  return `${label} (₹)`;
}

/** Convert only identical units or mass units. Count-to-weight needs a separately measured quantity. */
export function convertQuantity(value: string, fromUom: string, toUom: string): string | null {
  const from = normalizeUom(fromUom);
  const to = normalizeUom(toUom);
  const quantity = toMilli(value);
  if (from === to) return fromMilli(quantity);

  const fromKg = MASS_IN_KG[from];
  const toKg = MASS_IN_KG[to];
  if (!fromKg || !toKg) return null;

  const numerator = quantity * fromKg;
  if (numerator % toKg !== 0n) return null;
  return fromMilli(numerator / toKg);
}

export function isMassUom(value: string) {
  return MASS_IN_KG[normalizeUom(value)] !== undefined;
}

/** Convert a demand quantity to the price UOM without guessing cross-dimension conversions. */
export function quantityInRateUom(
  quantity: string,
  quantityUom: string,
  rateUom: string,
  totalWeightKg?: string | null,
): number | null {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const from = normalizeUom(quantityUom);
  const to = normalizeUom(rateUom);
  if (from === to) return qty;
  const fromKg = MASS_IN_KG[from];
  const toKg = MASS_IN_KG[to];
  if (fromKg && toKg) return (qty * Number(fromKg)) / Number(toKg);
  if (from === "PCS" && to === "KG") {
    const weight = Number(totalWeightKg);
    return Number.isFinite(weight) && weight > 0 ? weight : null;
  }
  return null;
}
