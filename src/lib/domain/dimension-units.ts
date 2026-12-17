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
export const CM_TO_MM = 10;

/** Spec keys that support mm / inch entry on the lead form (catalog value stored in mm). */
export const INCH_CONVERTIBLE_SPEC_KEYS = new Set([
  "diameter",
  "wireDiameterMm",
  "innerDiameterMm",
  "outerDiameterMm",
  "length",
]);

/** Free-form required dimensions with mm / cm / inch toggle (canonical store = mm). */
export const LINEAR_UNIT_TOGGLE_SPEC_KEYS = new Set(["dimensions"]);

export type LinearDimensionInputUnit = "mm" | "cm" | "inch";

export function dimensionMetaKeys(specKey: string) {
  return {
    inputUnit: `${specKey}InputUnit`,
    enteredInch: `${specKey}Inch`,
    enteredCm: `${specKey}Cm`,
    convertedMm: `${specKey}ConvertedMm`,
  };
}

export function isLinearUnitToggleSpecKey(key: string) {
  return LINEAR_UNIT_TOGGLE_SPEC_KEYS.has(key);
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

export function parsePositiveNumber(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

/** Farma catalog and weight formulas use inches regardless of the entry unit. */
export function farmaInches(mm: string): string {
  const value = Number(mm);
  if (!Number.isFinite(value) || value <= 0) return "";
  const inches = Math.round((value / INCH_TO_MM) * 10000) / 10000;
  return inches > 0 && Number.isFinite(inches) ? String(inches) : "";
}

export function cmToMm(cm: number): number {
  return Math.round(cm * CM_TO_MM * 1000) / 1000;
}

export function cmInputToMm(raw: string): number | null {
  const cm = parsePositiveNumber(raw);
  if (cm == null) return null;
  return cmToMm(cm);
}

export function parseLinearDimensionUnit(
  raw: string | null | undefined,
): LinearDimensionInputUnit {
  const unit = (raw ?? "").trim().toLowerCase();
  if (unit === "cm" || unit === "inch") return unit;
  return "mm";
}

/** Convert a single positive length in the given unit to mm. */
export function linearInputToMm(
  raw: string,
  unit: LinearDimensionInputUnit,
): number | null {
  if (unit === "inch") return inchInputToMm(raw);
  if (unit === "cm") return cmInputToMm(raw);
  const mm = parsePositiveNumber(raw);
  return mm == null ? null : Math.round(mm * 1000) / 1000;
}

/** Display Required dimensions in the unit chosen on the lead form. */
export function dimensionsDisplayParts(
  specs: SpecBag,
): { converted?: string } | null {
  const meta = dimensionMetaKeys("dimensions");
  const unit = parseLinearDimensionUnit(specStr(specs, meta.inputUnit));
  if (unit === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? { converted: `${inchRaw} inch` } : null;
  }
  if (unit === "cm") {
    const cmRaw = specStr(specs, meta.enteredCm);
    return cmRaw ? { converted: `${cmRaw} cm` } : null;
  }
  const mm = specStr(specs, "dimensions");
  return mm ? { converted: `${mm} mm` } : null;
}

export function dimensionsDisplayText(specs: SpecBag): string {
  return dimensionsDisplayParts(specs)?.converted || "—";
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
  options?: { catalogUnit?: string | null },
): { entered?: string; converted?: string } | null {
  const meta = dimensionMetaKeys(specKey);
  const unit = specStr(specs, meta.inputUnit);
  const enteredMm = specStr(specs, `${specKey}EnteredMm`);
  if (unit === "mm" && enteredMm) return { converted: `${enteredMm} mm` };
  if (unit === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? { converted: `${inchRaw} inch` } : null;
  }
  // Catalog-native inch fields (e.g. Farma length) store the inch value in the main key.
  const catalogUnit = (options?.catalogUnit ?? "").trim().toLowerCase();
  if (catalogUnit === "inch") {
    const inchRaw = specStr(specs, specKey);
    return inchRaw ? { converted: `${inchRaw} inch` } : null;
  }
  const mm = specStr(specs, specKey);
  return mm ? { converted: `${mm} mm` } : null;
}

/** Plain numeric dimension with a fixed catalog unit (e.g. Farma breadth in inch). */
export function catalogNumberDisplayParts(
  value: unknown,
  catalogUnit?: string | null,
): { converted: string } | null {
  if (value == null || value === "") return null;
  const raw = String(value).trim();
  if (!raw) return null;
  const unit = (catalogUnit ?? "").trim();
  return { converted: unit ? `${raw} ${unit}` : raw };
}

/** Width token for dimension summaries. Gauge when that unit was selected, otherwise the mm number. */
export function widthDisplayToken(specs: SpecBag): string {
  if (specStr(specs, THICKNESS_INPUT_UNIT_SPEC_KEY) === "gauge") {
    return gaugeDisplay(specStr(specs, WIDTH_GAUGE_SPEC_KEY)) ?? "";
  }
  return specStr(specs, "width");
}

/** Length token for dimension summaries. Inches when that unit was selected, otherwise the mm number. */
export function lengthDisplayToken(
  specs: SpecBag,
  options?: { catalogUnit?: string | null },
): string {
  const meta = dimensionMetaKeys("length");
  const enteredMm = specStr(specs, "lengthEnteredMm");
  if (specs.lengthInputUnit === "mm" && enteredMm) return `${enteredMm} mm`;
  if (specStr(specs, meta.inputUnit) === "inch") {
    const inchRaw = specStr(specs, meta.enteredInch);
    return inchRaw ? `${inchRaw} inch` : "";
  }
  const catalogUnit = (options?.catalogUnit ?? "").trim().toLowerCase();
  const raw = specStr(specs, "length");
  if (!raw) return "";
  if (catalogUnit === "inch") return `${raw} inch`;
  return raw;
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