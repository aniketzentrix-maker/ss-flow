import { gaugeInputToThicknessMm } from "@/lib/domain/sheet-gauge";
import { inchInputToMm } from "@/lib/domain/dimension-units";
import {
  circleWeightKg,
  kgFromPerFt,
  pipeRoundKgPerFt,
  roundWireRodKgPerFt,
  sheetBlankWeightKg,
  sheetPlateWeightKg,
  squareWireRodKgPerFt,
} from "@/lib/domain/ss-metals-weight-formulas";

function parsePositive(raw: string | undefined | null): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function thicknessMm(specs: Record<string, string>): number | null {
  return (
    parsePositive(specs.thicknessConvertedMm) ??
    parsePositive(specs.thickness) ??
    (specs.thicknessInputUnit === "gauge" && specs.thicknessGauge
      ? gaugeInputToThicknessMm(specs.thicknessGauge)
      : null)
  );
}

function widthMm(specs: Record<string, string>): number | null {
  return (
    parsePositive(specs.widthConvertedMm) ??
    parsePositive(specs.width) ??
    (specs.thicknessInputUnit === "gauge" && specs.widthGauge
      ? gaugeInputToThicknessMm(specs.widthGauge)
      : null)
  );
}

function diameterFromKey(specs: Record<string, string>, key: string): number | null {
  if (specs[`${key}InputUnit`] === "inch") {
    const converted = parsePositive(specs[`${key}ConvertedMm`]);
    if (converted != null) return converted;
    const inch = specs[`${key}Inch`];
    if (inch) {
      const mm = inchInputToMm(inch);
      if (mm != null) return mm;
    }
  }
  return parsePositive(specs[key]);
}

function diameterMm(specs: Record<string, string>): number | null {
  const keys = ["diameter", "wireDiameterMm", "outerDiameterMm", "innerDiameterMm"] as const;
  for (const key of keys) {
    const d = diameterFromKey(specs, key);
    if (d != null) return d;
  }
  return null;
}

function formatKg(kg: number): string {
  const rounded = Math.round(kg * 1000) / 1000;
  return String(rounded)
    .replace(/(\.\d*?)0+$/, "$1")
    .replace(/\.$/, "");
}

function isPcsUom(uom: string) {
  return uom === "PCS" || uom === "PC" || uom === "PIECE" || uom === "PIECES";
}

function isKgUom(uom: string) {
  return uom === "KG" || uom === "KGS";
}

function isFtUom(uom: string) {
  return uom === "FT" || uom === "FEET" || uom === "FOOT";
}

function isSquareCrossSection(specs: Record<string, string>): boolean {
  const raw = (specs.crossSection ?? specs.profile ?? "").trim().toLowerCase();
  return /square|rect/.test(raw);
}

function pieceLengthMm(specs: Record<string, string>): number | null {
  return parsePositive(specs.length) ?? parsePositive(specs.cutLengthMm);
}

function roundRodUnitKg(specs: Record<string, string>): number | null {
  const d =
    diameterFromKey(specs, "diameter") ??
    diameterFromKey(specs, "wireDiameterMm") ??
    parsePositive(specs.sizeMm);
  const len = pieceLengthMm(specs);
  if (d == null || len == null) return null;
  return kgFromPerFt(roundWireRodKgPerFt(d), len);
}

function squareRodUnitKg(specs: Record<string, string>): number | null {
  const sideA =
    parsePositive(specs.sizeMm) ??
    parsePositive(specs.width) ??
    diameterFromKey(specs, "diameter") ??
    diameterFromKey(specs, "wireDiameterMm");
  const sideB =
    parsePositive(specs.breadth) ??
    parsePositive(specs.sizeMm) ??
    parsePositive(specs.width) ??
    sideA;
  const len = pieceLengthMm(specs);
  if (sideA == null || sideB == null || len == null) return null;
  return kgFromPerFt(squareWireRodKgPerFt(sideA, sideB), len);
}

export type EstimateLeadItemWeightInput = {
  configId: string | null;
  uom: string;
  quantity: string;
  specs: Record<string, string>;
};

/**
 * Estimated line weight in kg for CRM / logistics hints.
 * Brochure formulas win whenever product dims are complete (even if UOM is KG).
 * Returns null when dimensions are insufficient.
 */
export function estimateLeadItemWeightKg(input: EstimateLeadItemWeightInput): string | null {
  const qty = parsePositive(input.quantity);
  if (qty == null) return null;

  const uom = input.uom.trim().toUpperCase();
  const specs = input.specs;
  const config = input.configId;

  let unitKg: number | null = null;
  let usedBrochureFormula = false;

  if (config === "circle") {
    const d = diameterMm(specs);
    const t = thicknessMm(specs);
    if (d != null && t != null) {
      unitKg = circleWeightKg(d, t);
      usedBrochureFormula = true;
    }
  } else if (config === "rod" || config === "round_rod") {
    unitKg = roundRodUnitKg(specs);
    usedBrochureFormula = unitKg != null;
  } else if (config === "square_rod") {
    unitKg = squareRodUnitKg(specs);
    usedBrochureFormula = unitKg != null;
  } else if (config === "wire") {
    if (isSquareCrossSection(specs)) {
      unitKg = squareRodUnitKg(specs);
      usedBrochureFormula = unitKg != null;
    } else {
      const wireD = diameterFromKey(specs, "wireDiameterMm") ?? diameterMm(specs);
      const cutL = parsePositive(specs.cutLengthMm);
      if (wireD != null && cutL != null) {
        unitKg = kgFromPerFt(roundWireRodKgPerFt(wireD), cutL);
        usedBrochureFormula = true;
      } else if (wireD != null && isFtUom(uom)) {
        // Quantity is feet of wire
        return formatKg(roundWireRodKgPerFt(wireD) * qty);
      }
    }
  } else if (config === "blank") {
    const t = thicknessMm(specs);
    const w = widthMm(specs);
    const l = parsePositive(specs.length);
    if (t != null && w != null && l != null) {
      unitKg = sheetBlankWeightKg(w, l, t);
      usedBrochureFormula = true;
    }
  } else if (config === "pipe") {
    const od =
      diameterFromKey(specs, "outerDiameterMm") ??
      diameterFromKey(specs, "diameter") ??
      diameterMm(specs);
    const t = thicknessMm(specs);
    const len = pieceLengthMm(specs);
    if (od != null && t != null && len != null && od > t) {
      unitKg = kgFromPerFt(pipeRoundKgPerFt(od, t), len);
      usedBrochureFormula = true;
    }
  } else if (config === "sheet") {
    const t = thicknessMm(specs);
    const w = widthMm(specs);
    const l = parsePositive(specs.length);
    if (t != null && w != null && l != null) {
      unitKg = sheetPlateWeightKg(w, l, t);
      usedBrochureFormula = true;
    }
  } else if (config === "farma" || config === "laser_cut_farma") {
    const t = thicknessMm(specs);
    const w = widthMm(specs);
    const l = parsePositive(specs.length);
    const b = parsePositive(specs.breadth);
    if (t != null && l != null && b != null) {
      unitKg = sheetPlateWeightKg(b, l, t);
      usedBrochureFormula = true;
    } else if (t != null && w != null && l != null) {
      unitKg = sheetPlateWeightKg(w, l, t);
      usedBrochureFormula = true;
    }
  }

  if (usedBrochureFormula && unitKg != null) {
    return formatKg(unitKg * qty);
  }

  // Fallbacks when brochure formula inputs are incomplete
  const perPieceKg = parsePositive(specs.weightPerPiece);
  if (perPieceKg != null && isPcsUom(uom)) {
    return formatKg(qty * perPieceKg);
  }

  if (isKgUom(uom)) {
    return formatKg(qty);
  }

  return null;
}

/** Editable dimension / spec keys used by Lead Create and Lead Detail Edit. */
export type LeadItemWeightEditableFields = {
  grade?: string | null;
  thickness?: string | null;
  finish?: string | null;
  width?: string | null;
  length?: string | null;
  diameter?: string | null;
  sizeMm?: string | null;
  breadth?: string | null;
  outerDiameterMm?: string | null;
  wireDiameterMm?: string | null;
  cutLengthMm?: string | null;
  crossSection?: string | null;
  weightPerPiece?: string | null;
};

function asSpecString(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return String(value).trim();
}

/**
 * Merge stored lead-item specifications with editable form fields for weight estimation.
 * Editable values win when provided (including explicit clear → empty).
 */
export function buildWeightSpecsFromEditableFields(
  baseSpecs: Record<string, unknown> | null | undefined,
  fields: LeadItemWeightEditableFields,
): Record<string, string> {
  const specs: Record<string, string> = {};
  if (baseSpecs && typeof baseSpecs === "object") {
    for (const [key, value] of Object.entries(baseSpecs)) {
      const str = asSpecString(value);
      if (str) specs[key] = str;
    }
  }

  const assign = (key: keyof LeadItemWeightEditableFields, specKey = key as string) => {
    if (!(key in fields)) return;
    const raw = fields[key];
    // undefined = field not part of this patch; leave baseSpecs value alone
    if (raw === undefined) return;
    const trimmed = raw == null ? "" : String(raw).trim();
    if (!trimmed) delete specs[specKey];
    else specs[specKey] = trimmed;
  };

  assign("grade");
  assign("thickness");
  assign("finish");
  assign("width");
  assign("length");
  assign("diameter");
  assign("sizeMm");
  assign("breadth");
  assign("outerDiameterMm");
  assign("wireDiameterMm");
  assign("cutLengthMm");
  assign("crossSection");
  assign("weightPerPiece");

  return specs;
}

/** Same estimator path Create and Detail Edit use after merging draft fields. */
export function estimateEditedLeadItemWeightKg(input: {
  configId: string | null;
  uom: string;
  quantity: string;
  baseSpecs?: Record<string, unknown> | null;
  fields: LeadItemWeightEditableFields;
}): string | null {
  return estimateLeadItemWeightKg({
    configId: input.configId,
    uom: input.uom,
    quantity: input.quantity,
    specs: buildWeightSpecsFromEditableFields(input.baseSpecs, input.fields),
  });
}
