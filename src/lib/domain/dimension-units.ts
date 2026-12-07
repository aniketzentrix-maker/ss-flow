import {
  formatThicknessMm,
  gaugeLabel,
  parseGaugeNumber,
  THICKNESS_CONVERTED_MM_SPEC_KEY,
  THICKNESS_GAUGE_SPEC_KEY,
  THICKNESS_INPUT_UNIT_SPEC_KEY,
  WIDTH_GAUGE_SPEC_KEY,
} from "@/lib/domain/sheet-gauge";

export const INCH_TO_MM = 25.4;

/** Spec keys that support mm / inch entry on the lead form (catalog value stored in mm). */
export const INCH_CONVERTIBLE_SPEC_KEYS = new Set([
  "diameter",
  "wireDiameterMm",
  "innerDiameterMm",
  "outerDiameterMm",
  "length",
]);

export function dimensionMetaKeys(specKey: string) {
  return {
    inputUnit: `${specKey}InputUnit`,
    enteredInch: `${specKey}Inch`,
    convertedMm: `${specKey}ConvertedMm`,
  };
}

export function isInchConvertibleSpecKey(key: string) {
  return INCH_CONVERTIBLE_SPEC_KEYS.has(key);
}

export function parseInchValue(raw: string): number | null {
  const cleaned = raw.trim().replace(/"$/, "").replace(/\s*in(ch(es)?)?$/i, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

export function inchToMm(inches: number): number {
  return Math.round(inches * INCH_TO_MM * 1000) / 1000;
}

export function formatLinearMm(mm: number): string {
  return formatThicknessMm(mm);
}

export function inchInputToMm(raw: string): number | null {
  const inches = parseInchValue(raw);
  if (inches == null) return null;
  return inchToMm(inches);
}

type SpecBag = Record<string, unknown>;

function specStr(specs: SpecBag, key: string) {
  const v = specs[key];
  if (v == null || v === "") return "";
  return String(v).trim();
}

function gaugeDisplay(gaugeRaw: string): string | null {
  if (!gaugeRaw) return null;
  const gaugeNum = parseGaugeNumber(gaugeRaw);
  return gaugeNum != null ? gaugeLabel(gaugeNum) : `Gauge ${gaugeRaw}`;
}

/**
 * Thickness in the unit chosen on the lead form.
 * Gauge stays gauge; mm stays mm. The other unit is not shown.
 */
export function thicknessDisplayText(
  specs: SpecBag,
  fallbackMm?: string | null,
): string {
  const parts = thicknessDisplayParts(specs, fallbackMm);
  return parts?.converted || "—";
}

/** Diameter (or other inch field) in the unit chosen on the lead form. */
export function inchDimensionDisplayText(specKey: string, specs: SpecBag): string {
  const parts = inchDimensionDisplayParts(specKey, specs);
  return parts?.converted || "—";
}

export function thicknessDisplayParts(
  specs: SpecBag,
  fallbackMm?: string | null,
): { entered?: string; converted?: string; note?: string } | null {
  const unit = specStr(specs, THICKNESS_INPUT_UNIT_SPEC_KEY);
  if (unit === "gauge") {
    const label = gaugeDisplay(specStr(specs, THICKNESS_GAUGE_SPEC_KEY));
    return label ? { converted: label } : null;
  }
  const mm =
    specStr(specs, "thickness") ||
    specStr(specs, THICKNESS_CONVERTED_MM_SPEC_KEY) ||
    fallbackMm ||
    "";
  return mm ? { converted: `${mm} mm` } : null;
}

export function inchDimensionDisplayParts(
  specKey: string,
  specs: SpecBag,
): { entered?: string; converted?: string } | null {
  const meta = dimensionMetaKeys(specKey);
  const unit = specStr(specs, meta.inputUnit);
  if (unit === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? { converted: `${inchRaw} inch` } : null;
  }
  const mm = specStr(specs, specKey);
  return mm ? { converted: `${mm} mm` } : null;
}

/** Width token for dimension summaries. Gauge when that unit was selected, otherwise the mm number. */
export function widthDisplayToken(specs: SpecBag): string {
  if (specStr(specs, THICKNESS_INPUT_UNIT_SPEC_KEY) === "gauge") {
    return gaugeDisplay(specStr(specs, WIDTH_GAUGE_SPEC_KEY)) ?? "";
  }
  return specStr(specs, "width");
}

/** Length token for dimension summaries. Inches when that unit was selected, otherwise the mm number. */
export function lengthDisplayToken(specs: SpecBag): string {
  const meta = dimensionMetaKeys("length");
  if (specStr(specs, meta.inputUnit) === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? `${inchRaw} inch` : "";
  }
  return specStr(specs, "length");
}

/** Diameter-like token for dimension summaries, in the unit selected on the lead form. */
export function diameterDisplayToken(specKey: string, specs: SpecBag): string {
  if (!isInchConvertibleSpecKey(specKey)) return specStr(specs, specKey);
  const meta = dimensionMetaKeys(specKey);
  if (specStr(specs, meta.inputUnit) === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? `${inchRaw} inch` : "";
  }
  return specStr(specs, specKey);
}