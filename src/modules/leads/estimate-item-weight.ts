import { gaugeInputToThicknessMm } from "@/lib/domain/sheet-gauge";
import { cmInputToMm, inchInputToMm } from "@/lib/domain/dimension-units";
import { normalizeUom } from "@/lib/domain/uom";
import {
  MM_PER_INCH,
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

/**
 * Required dimensions for Laser Cut Farma — canonical store is mm
 * (mm / cm / inch toggle on the lead form).
 */
function requiredDimensionsMm(specs: Record<string, string>): number | null {
  const fromMain =
    parsePositive(specs.dimensionsConvertedMm) ?? parsePositive(specs.dimensions);
  if (fromMain != null) return fromMain;

  const unit = (specs.dimensionsInputUnit ?? "").trim().toLowerCase();
  if (unit === "inch" && specs.dimensionsInch) {
    return inchInputToMm(specs.dimensionsInch);
  }
  if (unit === "cm" && specs.dimensionsCm) {
    return cmInputToMm(specs.dimensionsCm);
  }
  return null;
}

/** Parse "100x150" / "100 × 150" style pairs already expressed in mm. */
function parseDimensionsPairMm(raw: string | undefined | null): { a: number; b: number } | null {
  if (raw == null || !String(raw).trim()) return null;
  const match = String(raw)
    .trim()
    .match(/^(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)$/i);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) return null;
  return { a, b };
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

export type LeadItemWeightCalculation =
  | {
      status: "calculated";
      totalWeightKg: string;
      /** Per-piece (or per-ft for FT wire) weight in kg when formula-based. */
      unitWeightKg?: string | null;
    }
  | {
      status: "incomplete";
      totalWeightKg: null;
      unitWeightKg?: null;
      message: string;
    };

/** Human label for per-piece weight (grams when under 1 kg). */
export function formatPerPieceWeightLabel(unitWeightKg: string | null | undefined): string | null {
  if (unitWeightKg == null || !String(unitWeightKg).trim()) return null;
  const kg = Number(unitWeightKg);
  if (!Number.isFinite(kg) || kg <= 0) return null;
  if (kg < 1) {
    const grams = Math.round(kg * 1000);
    return `${grams} g / pc`;
  }
  return `${formatKg(kg)} kg / pc`;
}

export function requiresDimensionsForPieceWeight(configId: string | null) {
  return [
    "sheet",
    "blank",
    "farma",
    "laser_cut_farma",
    "circle",
    "laser_cut_circle",
    "rod",
    "round_rod",
    "square_rod",
    "wire",
    "pipe",
  ].includes(configId ?? "");
}

function sheetDimensions(specs: Record<string, string>) {
  const thickness = thicknessMm(specs);
  const width = widthMm(specs);
  const length = parsePositive(specs.length);
  if (thickness != null && width != null && length != null) {
    return { thickness, width, length };
  }
  return null;
}

/** Central UOM-aware conversion to total kilograms. */
export function calculateLeadItemWeightKg(
  input: EstimateLeadItemWeightInput,
): LeadItemWeightCalculation {
  const qty = parsePositive(input.quantity);
  if (qty == null) {
    return { status: "incomplete", totalWeightKg: null, message: "Enter a valid quantity greater than zero." };
  }

  const uom = normalizeUom(input.uom);
  if (uom === "KG") return { status: "calculated", totalWeightKg: formatKg(qty) };
  if (uom === "MT") {
    const totalWeightKg = qty * 1000;
    if (!Number.isFinite(totalWeightKg)) {
      return { status: "incomplete", totalWeightKg: null, message: "The total weight is outside the supported range." };
    }
    return { status: "calculated", totalWeightKg: formatKg(totalWeightKg) };
  }

  const config = input.configId;
  const specs = input.specs;
  if (uom === "PCS" && ["sheet", "blank"].includes(config ?? "")) {
    const dims = sheetDimensions(specs);
    if (!dims) {
      return {
        status: "incomplete",
        totalWeightKg: null,
        unitWeightKg: null,
        message: "Enter positive, finite thickness, width, and length to calculate sheet weight.",
      };
    }
    const unitKg = sheetPlateWeightKg(dims.width, dims.length, dims.thickness);
    return {
      status: "calculated",
      unitWeightKg: formatKg(unitKg),
      totalWeightKg: formatKg(unitKg * qty),
    };
  }
  const weight = estimateWithDimensions(input, qty, uom);
  if (weight == null || !Number.isFinite(Number(weight.totalWeightKg))) {
    return {
      status: "incomplete",
      totalWeightKg: null,
      unitWeightKg: null,
      message: "Complete valid product dimensions to calculate weight.",
    };
  }
  return {
    status: "calculated",
    totalWeightKg: weight.totalWeightKg,
    unitWeightKg: weight.unitWeightKg,
  };
}

/**
 * Estimated line weight in kg for CRM / logistics hints.
 * Returns the calculated line weight in kg, or null when required dimensions are incomplete.
 */
export function estimateLeadItemWeightKg(input: EstimateLeadItemWeightInput): string | null {
  const result = calculateLeadItemWeightKg(input);
  return result.status === "calculated" ? result.totalWeightKg : null;
}

function estimateWithDimensions(
  input: EstimateLeadItemWeightInput,
  qty: number,
  uom: string,
): { totalWeightKg: string; unitWeightKg: string | null } | null {
  const specs = input.specs;
  const config = input.configId;

  let unitKg: number | null = null;
  let usedBrochureFormula = false;

  if (config === "circle" || config === "laser_cut_circle") {
    // Size² × 4 × thickness → g/pc (Size from diameter mm→inches; thickness mm or gauge→mm).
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
        const perFt = roundWireRodKgPerFt(wireD);
        return {
          unitWeightKg: formatKg(perFt),
          totalWeightKg: formatKg(perFt * qty),
        };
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
  } else if (config === "laser_cut_farma") {
    // Lead form: Required dimensions (mm/cm/inch) + thickness → weight.
    // Single size → circle formula (diameter). "A x B" → sheet-blank (mm × mm).
    const t = thicknessMm(specs);
    if (t != null) {
      const pair = parseDimensionsPairMm(specs.dimensions);
      if (pair) {
        unitKg = sheetBlankWeightKg(pair.a, pair.b, t);
        usedBrochureFormula = true;
      } else {
        const sizeMm = requiredDimensionsMm(specs);
        if (sizeMm != null) {
          unitKg = circleWeightKg(sizeMm, t);
          usedBrochureFormula = true;
        }
      }
    }
  } else if (config === "farma") {
    const t = thicknessMm(specs);
    const w = widthMm(specs);
    const l = parsePositive(specs.length);
    const b = parsePositive(specs.breadth);
    // Farma L×B are entered in inches; Sheet Blank formula needs sizes in metres (via mm).
    if (t != null && l != null && b != null) {
      unitKg = sheetBlankWeightKg(b * MM_PER_INCH, l * MM_PER_INCH, t);
      usedBrochureFormula = true;
    } else if (t != null && w != null && l != null) {
      unitKg = sheetBlankWeightKg(w * MM_PER_INCH, l * MM_PER_INCH, t);
      usedBrochureFormula = true;
    }
  }

  if (usedBrochureFormula && unitKg != null) {
    return {
      unitWeightKg: formatKg(unitKg),
      totalWeightKg: formatKg(unitKg * qty),
    };
  }

  // Fallbacks when brochure formula inputs are incomplete
  const perPieceKg = parsePositive(specs.weightPerPiece);
  if (perPieceKg != null && isPcsUom(uom)) {
    return {
      unitWeightKg: formatKg(perPieceKg),
      totalWeightKg: formatKg(qty * perPieceKg),
    };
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
    const derivedKeys: Partial<Record<keyof LeadItemWeightEditableFields, string[]>> = {
      thickness: ["thicknessConvertedMm", "thicknessInputUnit", "thicknessGauge"],
      width: ["widthConvertedMm", "widthInputUnit", "widthGauge"],
      length: ["lengthConvertedMm", "lengthInputUnit", "lengthInch"],
    };
    if (!trimmed || trimmed !== asSpecString(baseSpecs?.[specKey])) {
      for (const derivedKey of derivedKeys[key] ?? []) delete specs[derivedKey];
    }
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
