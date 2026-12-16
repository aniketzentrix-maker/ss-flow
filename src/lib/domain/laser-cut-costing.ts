/**
 * Laser Cut Farma — lead-level costing engine (pure, deterministic).
 *
 * Recovery %:
 *   ScrapCredit = SheetWeight × (1 − Recovery) × ScrapPricePerKg
 * Utilization %:
 *   NetPerKg = NetSheet / (preciseWeight3dp × Utilization)
 * Net / pc is independent of utilization.
 *
 * Calculation version — bump when formulas change.
 */
export const LASER_COSTING_CALC_VERSION = 12;

/** Reserved lead-item specifications key (nested JSON object). */
export const LASER_COSTING_SPEC_KEY = "_laserCosting";

/** Laser Farma sheet density factor (g/cm³). */
export const LASER_SHEET_DENSITY_FACTOR = 7.885;

/** Default laser sheet density (kg/m³). 7885 ≡ 7.885 g/cm³. */
export const DEFAULT_STEEL_DENSITY_KG_M3 = 7885;

export const DEFAULT_LASER_COSTING_DEFAULTS = {
  densityKgM3: DEFAULT_STEEL_DENSITY_KG_M3,
  recoveryPct: 60,
  cuttingRatePerMin: 25,
  scrapPricePerKg: 65,
} as const;

export type LaserWeightSource = "calculated" | "manual" | "inventory";

/** Sheet width/length entry unit. Values are always persisted in mm. */
export type LaserSheetSizeUnit = "mm" | "inch";

export const MM_PER_INCH = 25.4;

export type LaserCostingStatus = "not_started" | "incomplete" | "calculated" | "invalid";

/** Convert a stored mm dimension to the selected display unit. */
export function mmToSheetSizeDisplay(mm: number, unit: LaserSheetSizeUnit): number {
  return unit === "inch" ? mm / MM_PER_INCH : mm;
}

/** Convert a user-entered width/length value into mm for persistence. */
export function sheetSizeDisplayToMm(value: number, unit: LaserSheetSizeUnit): number {
  return unit === "inch" ? value * MM_PER_INCH : value;
}

export type LaserByProductRateBasis = "per_piece" | "per_kg" | "flat";

export type LaserByProductInput = {
  id: string;
  description: string;
  quantity: number | null;
  uom: string;
  weightKg: number | null;
  rate: number | null;
  rateBasis: LaserByProductRateBasis;
};

export type LaserCutCostingInput = {
  sheetWidthMm: number | null;
  sheetLengthMm: number | null;
  sheetThicknessMm: number | null;
  densityKgM3: number | null;
  /** When set with source manual|inventory, overrides calculated sheet weight. */
  sheetWeightKg: number | null;
  sheetWeightSource: LaserWeightSource;
  piecesPerSheet: number | null;
  utilizationPct: number | null;
  timePerPieceSec: number | null;
  materialPricePerKg: number | null;
  scrapPricePerKg: number | null;
  cuttingRatePerMin: number | null;
  /**
   * Flat cutting charge per finished piece (₹/pc).
   * When set, cutting = qty × ₹/pc (order mode) or pcsPerSheet × ₹/pc (sheet mode),
   * and time-based rate inputs are not required.
   */
  cuttingChargePerPiece: number | null;
  /** Usable fraction 0–100 for scrap credit (Excel Recovery). */
  recoveryPct: number | null;
  additionalCostPerSheet: number | null;
  byProducts: LaserByProductInput[];
  /**
   * Lead item order quantity (pcs). When set, total costing uses:
   * sheets = ceil(qty / pcsPerSheet),
   * material = sheetKg × sheets × ₹/kg,
   * cutting = qty × ₹/pc  (if cuttingChargePerPiece set)
   *         or (qty × sec/pc / 60) × ₹/min,
   * scrap = totalKg × (1 − recovery) × scrap ₹/kg,
   * total = material + cutting − scrap.
   */
  orderQuantity: number | null;
};

export type LaserCutCostingBreakdown = {
  sheetWeightKg: number | null;
  sheetWeightSource: LaserWeightSource;
  timePerSheetMin: number | null;
  materialCost: number | null;
  cuttingCost: number | null;
  additionalCost: number | null;
  subtotal: number | null;
  scrapCredit: number | null;
  byProductCredit: number | null;
  netSheetCost: number | null;
  netCostPerPiece: number | null;
  /** Net sheet ÷ (preciseWeight × utilization%) — uses 3-dp formula weight, not Farma-rounded. */
  netCostPerKgYieldAdjusted: number | null;
  /** Formula / exact weight at 3 dp (for Per kg cost only). */
  preciseSheetWeightKg: number | null;
  /** Yield kg = preciseSheetWeightKg × utilization% (Per kg cost denominator). */
  recoveredKg: number | null;
  /** Order qty used for total costing (null = per-sheet Excel mode). */
  orderQuantity: number | null;
  sheetsRequired: number | null;
  /** Sheet kg × sheets required for the order. */
  totalMaterialKg: number | null;
  /** Scrap kg = totalMaterialKg × (1 − recovery). */
  scrapKg: number | null;
  /** Total cutting minutes for the order qty. */
  totalCuttingMin: number | null;
  /** Order total: material + cutting − scrap (− by-product). */
  totalCosting: number | null;
};

export type LaserCutCostingResult = {
  status: LaserCostingStatus;
  missing: string[];
  errors: string[];
  breakdown: LaserCutCostingBreakdown;
  calcVersion: number;
};

export type LaserCostingPersistedState = {
  calcVersion: number;
  status: LaserCostingStatus;
  grade?: string | null;
  /** UI unit for width/length entry. Dimensions remain stored as mm. */
  sheetSizeUnit: LaserSheetSizeUnit;
  sheetWidthMm: string;
  sheetLengthMm: string;
  sheetThicknessMm: string;
  densityKgM3: string;
  sheetWeightKg: string;
  sheetWeightSource: LaserWeightSource;
  piecesPerSheet: string;
  utilizationPct: string;
  utilizationSource: "manual" | "calculated";
  timePerPieceSec: string;
  materialPricePerKg: string;
  scrapPricePerKg: string;
  cuttingRatePerMin: string;
  /** Flat cutting charge ₹ per piece (optional; overrides time × ₹/min when set). */
  cuttingChargePerPiece: string;
  recoveryPct: string;
  additionalCostPerSheet: string;
  byProducts: Array<{
    id: string;
    description: string;
    quantity: string;
    uom: string;
    weightKg: string;
    rate: string;
    rateBasis: LaserByProductRateBasis;
  }>;
  /** Last successful breakdown snapshot (display restore). */
  breakdown?: LaserCutCostingBreakdown | null;
  updatedAt?: string;
};

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundWeight(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Sheet weight rounding:
 * - fractional part ≥ 0.5 → round up to next whole kg (e.g. 0.5 → 1, 62.587 → 63)
 * - fractional part < 0.5 → keep as-is at 3 decimal kg (e.g. 0.4 → 0.4)
 */
export function roundWeightFarma(value: number): number {
  if (!Number.isFinite(value)) return value;
  const whole = Math.trunc(value);
  const frac = Math.abs(value - whole);
  if (frac >= 0.5 - 1e-12) {
    return value >= 0 ? whole + 1 : whole - 1;
  }
  return roundWeight(value);
}

/** @deprecated Prefer roundWeightFarma — kept for callers expecting 1-decimal commercial. */
export function roundWeightCommercial(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/**
 * Excel Farma whole-rupee money (orange cells).
 * Half-up toward +∞ for positive values, matching Excel ROUND(n, 0).
 */
export function roundMoneyExcel(value: number): number {
  return Math.round(value + Number.EPSILON);
}

export function roundTime(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function parseOptionalNumber(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/** Sheet weight from mm dimensions and density kg/m³. */
export function calculateSheetWeightKg(
  widthMm: number,
  lengthMm: number,
  thicknessMm: number,
  densityKgM3: number,
): number {
  return (widthMm * lengthMm * thicknessMm * densityKgM3) / 1_000_000_000;
}

/** Equivalent using g/cm³ factor (7.885 for laser Farma) — same as densityKgM3 / 1000. */
export function calculateSheetWeightKgFromDensityFactor(
  widthMm: number,
  lengthMm: number,
  thicknessMm: number,
  densityFactorGPerCm3: number,
): number {
  return (widthMm * lengthMm * thicknessMm * densityFactorGPerCm3) / 1_000_000;
}

export function calculateTimePerSheetMin(piecesPerSheet: number, timePerPieceSec: number): number {
  return (piecesPerSheet * timePerPieceSec) / 60;
}

export function calculateByProductCredit(row: LaserByProductInput): number | null {
  if (!isFiniteNumber(row.rate) || row.rate < 0) return null;
  if (row.rateBasis === "flat") return roundMoney(row.rate);
  if (row.rateBasis === "per_piece") {
    if (!isFiniteNumber(row.quantity) || row.quantity < 0) return null;
    return roundMoney(row.quantity * row.rate);
  }
  // per_kg
  if (!isFiniteNumber(row.weightKg) || row.weightKg < 0) return null;
  return roundMoney(row.weightKg * row.rate);
}

export function emptyLaserCostingPersistedState(
  defaults?: Partial<typeof DEFAULT_LASER_COSTING_DEFAULTS>,
): LaserCostingPersistedState {
  const d = { ...DEFAULT_LASER_COSTING_DEFAULTS, ...defaults };
  return {
    calcVersion: LASER_COSTING_CALC_VERSION,
    status: "not_started",
    sheetSizeUnit: "mm",
    sheetWidthMm: "",
    sheetLengthMm: "",
    sheetThicknessMm: "",
    densityKgM3: String(d.densityKgM3),
    sheetWeightKg: "",
    sheetWeightSource: "calculated",
    piecesPerSheet: "",
    utilizationPct: "",
    utilizationSource: "manual",
    timePerPieceSec: "",
    materialPricePerKg: "",
    scrapPricePerKg: String(d.scrapPricePerKg),
    cuttingRatePerMin: String(d.cuttingRatePerMin),
    cuttingChargePerPiece: "",
    recoveryPct: String(d.recoveryPct),
    additionalCostPerSheet: "",
    byProducts: [],
    breakdown: null,
  };
}

export function persistedStateToInput(
  state: LaserCostingPersistedState,
  options?: { orderQuantity?: number | null },
): LaserCutCostingInput {
  return {
    sheetWidthMm: parseOptionalNumber(state.sheetWidthMm),
    sheetLengthMm: parseOptionalNumber(state.sheetLengthMm),
    sheetThicknessMm: parseOptionalNumber(state.sheetThicknessMm),
    densityKgM3: parseOptionalNumber(state.densityKgM3),
    sheetWeightKg: parseOptionalNumber(state.sheetWeightKg),
    sheetWeightSource: state.sheetWeightSource,
    piecesPerSheet: parseOptionalNumber(state.piecesPerSheet),
    utilizationPct: parseOptionalNumber(state.utilizationPct),
    timePerPieceSec: parseOptionalNumber(state.timePerPieceSec),
    materialPricePerKg: parseOptionalNumber(state.materialPricePerKg),
    scrapPricePerKg: parseOptionalNumber(state.scrapPricePerKg),
    cuttingRatePerMin: parseOptionalNumber(state.cuttingRatePerMin),
    cuttingChargePerPiece: parseOptionalNumber(state.cuttingChargePerPiece),
    recoveryPct: parseOptionalNumber(state.recoveryPct),
    additionalCostPerSheet: parseOptionalNumber(state.additionalCostPerSheet) ?? 0,
    byProducts: (state.byProducts ?? []).map((row) => ({
      id: row.id,
      description: row.description,
      quantity: parseOptionalNumber(row.quantity),
      uom: row.uom || "PCS",
      weightKg: parseOptionalNumber(row.weightKg),
      rate: parseOptionalNumber(row.rate),
      rateBasis: row.rateBasis,
    })),
    orderQuantity:
      options?.orderQuantity != null && Number.isFinite(options.orderQuantity)
        ? options.orderQuantity
        : null,
  };
}

function emptyBreakdown(source: LaserWeightSource): LaserCutCostingBreakdown {
  return {
    sheetWeightKg: null,
    sheetWeightSource: source,
    timePerSheetMin: null,
    materialCost: null,
    cuttingCost: null,
    additionalCost: null,
    subtotal: null,
    scrapCredit: null,
    byProductCredit: null,
    netSheetCost: null,
    netCostPerPiece: null,
    netCostPerKgYieldAdjusted: null,
    preciseSheetWeightKg: null,
    recoveredKg: null,
    orderQuantity: null,
    sheetsRequired: null,
    totalMaterialKg: null,
    scrapKg: null,
    totalCuttingMin: null,
    totalCosting: null,
  };
}

/** Cutting minutes for an order: qty × sec/pc ÷ 60. */
export function calculateOrderCuttingMin(orderQuantity: number, timePerPieceSec: number): number {
  return (orderQuantity * timePerPieceSec) / 60;
}

/** Sheets needed to cover order qty at the given nest density. */
export function calculateSheetsRequired(orderQuantity: number, piecesPerSheet: number): number {
  return Math.ceil(orderQuantity / piecesPerSheet);
}

/**
 * Run the full laser-cut costing calculation.
 * Missing required inputs → status incomplete (not zero-filled).
 */
export function calculateLaserCutCosting(input: LaserCutCostingInput): LaserCutCostingResult {
  const missing: string[] = [];
  const errors: string[] = [];
  const source = input.sheetWeightSource;

  const requirePositive = (value: number | null, label: string, into: "missing" | "errors" = "missing") => {
    if (value == null) {
      (into === "missing" ? missing : errors).push(label);
      return false;
    }
    if (!(value > 0)) {
      errors.push(`${label} must be greater than zero`);
      return false;
    }
    return true;
  };

  const requireNonNegative = (value: number | null, label: string) => {
    if (value == null) {
      missing.push(label);
      return false;
    }
    if (value < 0) {
      errors.push(`${label} cannot be negative`);
      return false;
    }
    return true;
  };

  // Dimensions + density required when weight is calculated.
  if (source === "calculated") {
    requirePositive(input.sheetWidthMm, "Sheet width (mm)");
    requirePositive(input.sheetLengthMm, "Sheet length (mm)");
    requirePositive(input.sheetThicknessMm, "Sheet thickness (mm)");
    requirePositive(input.densityKgM3, "Density (kg/m³)");
  } else {
    requirePositive(input.sheetWeightKg, "Sheet weight (kg)");
  }

  requirePositive(input.piecesPerSheet, "Pieces per sheet");
  requireNonNegative(input.materialPricePerKg, "Material price per kg");
  requireNonNegative(input.scrapPricePerKg, "Scrap price per kg");
  requireNonNegative(input.timePerPieceSec, "Cutting time per piece (sec)");
  requireNonNegative(input.cuttingRatePerMin, "Laser cutting rate per minute");

  if (input.recoveryPct == null) missing.push("Scrap recovery %");
  else if (input.recoveryPct < 0 || input.recoveryPct > 100) {
    errors.push("Scrap recovery % must be between 0 and 100");
  }

  if (input.utilizationPct != null && (input.utilizationPct < 0 || input.utilizationPct > 100)) {
    errors.push("Utilization % must be between 0 and 100");
  }

  if (input.additionalCostPerSheet != null && input.additionalCostPerSheet < 0) {
    errors.push("Additional cost per sheet cannot be negative");
  }

  const useOrderQty = input.orderQuantity != null;
  if (useOrderQty) {
    requirePositive(input.orderQuantity, "Order quantity");
  }

  const touched =
    [
      input.sheetWidthMm,
      input.sheetLengthMm,
      input.sheetThicknessMm,
      input.sheetWeightKg,
      input.piecesPerSheet,
      input.timePerPieceSec,
      input.materialPricePerKg,
      input.scrapPricePerKg,
      input.cuttingRatePerMin,
      input.cuttingChargePerPiece,
      input.recoveryPct,
      input.utilizationPct,
      input.orderQuantity,
    ].some((v) => v != null) || input.byProducts.some((row) => row.description.trim() || row.rate != null);

  if (!touched && missing.length) {
    return {
      status: "not_started",
      missing: [],
      errors: [],
      breakdown: emptyBreakdown(source),
      calcVersion: LASER_COSTING_CALC_VERSION,
    };
  }

  if (errors.length) {
    return {
      status: "invalid",
      missing,
      errors,
      breakdown: emptyBreakdown(source),
      calcVersion: LASER_COSTING_CALC_VERSION,
    };
  }

  if (missing.length) {
    return {
      status: "incomplete",
      missing,
      errors,
      breakdown: emptyBreakdown(source),
      calcVersion: LASER_COSTING_CALC_VERSION,
    };
  }

  // All required fields present — compute.
  // preciseSheetWeightKg: exact W×L×T×density at 3 dp (Per kg cost only).
  // sheetWeightKg: Farma-rounded (material / scrap / net per pc) when calculated.
  const hasDimensions =
    input.sheetWidthMm != null &&
    input.sheetLengthMm != null &&
    input.sheetThicknessMm != null &&
    input.densityKgM3 != null &&
    input.sheetWidthMm > 0 &&
    input.sheetLengthMm > 0 &&
    input.sheetThicknessMm > 0 &&
    input.densityKgM3 > 0;

  const formulaWeightRaw = hasDimensions
    ? calculateSheetWeightKg(
        input.sheetWidthMm!,
        input.sheetLengthMm!,
        input.sheetThicknessMm!,
        input.densityKgM3!,
      )
    : null;
  const preciseSheetWeightKg = roundWeight(
    formulaWeightRaw != null
      ? formulaWeightRaw
      : input.sheetWeightKg != null
        ? input.sheetWeightKg
        : 0,
  );

  let sheetWeightKg: number;
  if (source === "calculated" && formulaWeightRaw != null) {
    sheetWeightKg = roundWeightFarma(formulaWeightRaw);
  } else {
    sheetWeightKg = roundWeight(input.sheetWeightKg!);
  }

  const recoveryFraction = input.recoveryPct! / 100;
  const additionalCost = roundMoney(input.additionalCostPerSheet ?? 0);
  const timePerSheetMin = roundTime(
    calculateTimePerSheetMin(input.piecesPerSheet!, input.timePerPieceSec!),
  );

  let orderQuantity: number | null = null;
  let sheetsRequired: number | null = null;
  let totalMaterialKg: number | null = null;
  let scrapKg: number | null = null;
  let totalCuttingMin: number | null = null;
  let materialCost: number;
  let cuttingCost: number;
  let scrapCredit: number;

  if (useOrderQty) {
    // Optional order roll-up (not used by the independent laser panel).
    orderQuantity = input.orderQuantity!;
    sheetsRequired = calculateSheetsRequired(orderQuantity, input.piecesPerSheet!);
    totalMaterialKg = roundWeight(sheetWeightKg * sheetsRequired);
    scrapKg = roundWeight(totalMaterialKg * (1 - recoveryFraction));
    totalCuttingMin = roundTime(
      calculateOrderCuttingMin(orderQuantity, input.timePerPieceSec!),
    );
    materialCost = roundMoney(totalMaterialKg * input.materialPricePerKg!);
    cuttingCost = roundMoney(totalCuttingMin * input.cuttingRatePerMin!);
    scrapCredit = roundMoney(scrapKg * input.scrapPricePerKg!);
  } else {
    // Excel Farma mode — per sheet → per pc (independent of order qty).
    // Whole-rupee material/scrap matches Farma orange cells (e.g. 62.6×152 → 9515).
    materialCost = roundMoneyExcel(sheetWeightKg * input.materialPricePerKg!);
    cuttingCost = roundMoneyExcel(timePerSheetMin * input.cuttingRatePerMin!);
    scrapCredit = roundMoneyExcel(
      sheetWeightKg * (1 - recoveryFraction) * input.scrapPricePerKg!,
    );
    scrapKg = roundWeight(sheetWeightKg * (1 - recoveryFraction));
    totalMaterialKg = sheetWeightKg;
    totalCuttingMin = timePerSheetMin;
  }

  const subtotal = useOrderQty
    ? roundMoney(materialCost + cuttingCost + additionalCost)
    : roundMoneyExcel(materialCost + cuttingCost + additionalCost);

  let byProductCredit = 0;
  for (const row of input.byProducts) {
    if (!row.description.trim() && row.rate == null) continue;
    const credit = calculateByProductCredit(row);
    if (credit == null) {
      return {
        status: "invalid",
        missing: [],
        errors: [`Invalid by-product credit for "${row.description || "row"}"`],
        breakdown: emptyBreakdown(source),
        calcVersion: LASER_COSTING_CALC_VERSION,
      };
    }
    byProductCredit = roundMoney(byProductCredit + credit);
  }

  const totalCosting = useOrderQty
    ? roundMoney(subtotal - scrapCredit - byProductCredit)
    : roundMoneyExcel(subtotal - scrapCredit - byProductCredit);
  const netSheetCost = totalCosting;
  if (netSheetCost < 0) {
    return {
      status: "invalid",
      missing: [],
      errors: ["Net sheet cost is negative — check scrap / by-product credits"],
      breakdown: {
        sheetWeightKg,
        sheetWeightSource: source,
        timePerSheetMin,
        materialCost,
        cuttingCost,
        additionalCost,
        subtotal,
        scrapCredit,
        byProductCredit,
        netSheetCost,
        netCostPerPiece: null,
        netCostPerKgYieldAdjusted: null,
        preciseSheetWeightKg: null,
        recoveredKg: null,
        orderQuantity,
        sheetsRequired,
        totalMaterialKg,
        scrapKg,
        totalCuttingMin,
        totalCosting,
      },
      calcVersion: LASER_COSTING_CALC_VERSION,
    };
  }

  // Net / pc uses existing sheet costs (Farma-rounded weight for material/scrap).
  const netCostPerPiece = roundMoney(
    useOrderQty ? netSheetCost / orderQuantity! : netSheetCost / input.piecesPerSheet!,
  );

  // Per kg = net sheet ÷ (precise 3-dp weight × utilization%) — never Farma-rounded kg.
  // Net / pc is unchanged (uses sheet costs only).
  let netCostPerKgYieldAdjusted: number | null = null;
  let recoveredKg: number | null = null;
  if (input.utilizationPct != null && input.utilizationPct > 0 && preciseSheetWeightKg > 0) {
    recoveredKg = roundWeight(preciseSheetWeightKg * (input.utilizationPct / 100));
    if (recoveredKg > 0) {
      netCostPerKgYieldAdjusted = roundMoney(netSheetCost / recoveredKg);
    }
  }

  return {
    status: "calculated",
    missing: [],
    errors: [],
    breakdown: {
      sheetWeightKg,
      sheetWeightSource: source,
      timePerSheetMin,
      materialCost,
      cuttingCost,
      additionalCost,
      subtotal,
      scrapCredit,
      byProductCredit,
      netSheetCost,
      netCostPerPiece,
      netCostPerKgYieldAdjusted,
      preciseSheetWeightKg: preciseSheetWeightKg > 0 ? preciseSheetWeightKg : null,
      recoveredKg,
      orderQuantity,
      sheetsRequired,
      totalMaterialKg,
      scrapKg,
      totalCuttingMin,
      totalCosting,
    },
    calcVersion: LASER_COSTING_CALC_VERSION,
  };
}

export function extractLaserCostingFromSpecs(
  specifications: Record<string, unknown> | null | undefined,
): LaserCostingPersistedState | null {
  if (!specifications || typeof specifications !== "object") return null;
  const raw = specifications[LASER_COSTING_SPEC_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const state = raw as LaserCostingPersistedState;
  // Migrate older saved payloads that predate cuttingChargePerPiece / sheetSizeUnit.
  if (state.cuttingChargePerPiece == null) {
    state.cuttingChargePerPiece = "";
  }
  if (state.sheetSizeUnit !== "mm" && state.sheetSizeUnit !== "inch") {
    state.sheetSizeUnit = "mm";
  }
  return state;
}

export function stripLaserCostingFromSpecs(
  specifications: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...specifications };
  delete next[LASER_COSTING_SPEC_KEY];
  return next;
}

export function mergeLaserCostingIntoSpecs(
  specifications: Record<string, unknown>,
  costing: LaserCostingPersistedState | null | undefined,
): Record<string, unknown> {
  const base = stripLaserCostingFromSpecs(specifications);
  if (!costing) return base;
  return { ...base, [LASER_COSTING_SPEC_KEY]: costing };
}

export function laserCostingStatusLabel(status: LaserCostingStatus): string {
  switch (status) {
    case "not_started":
      return "Not started";
    case "incomplete":
      return "Incomplete";
    case "calculated":
      return "Calculated";
    case "invalid":
      return "Invalid";
    default:
      return status;
  }
}
