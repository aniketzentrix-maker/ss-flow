/**
 * SS Metals brochure weight formulas (weight chart constants).
 * Source: Brochure_ss_metals.pdf — used for Est. weight when UOM = PCS.
 *
 * | Product | Formula | Result | Inputs |
 * |---------|---------|--------|--------|
 * | Sheet Circle / Laser Cut Circle | Size² × 4 × T | g/piece | Size inches, T mm (or gauge→mm) |
 * | Sheet Blank / Sheet / Farma | S1 × S2 × 7.85 × T | kg/piece | S1,S2 metres, T mm |
 * | Round Wire/Rod | D² × 0.0019 | kg/ft | D mm |
 * | Rect/Square Wire/Rod | L × B × 0.0024 | kg/ft | L,B mm cross-section |
 * | Pipe Round | (OD − T) × T × 0.00756 | kg/ft | OD,T mm |
 */

export const MM_PER_FT = 304.8;
export const MM_PER_INCH = 25.4;
export const MM_PER_METRE = 1000;

/** Round wire/rod: Diameter × Diameter × 0.0019 → kg per ft (D in mm). */
export const ROUND_WIRE_ROD_KG_PER_FT_FACTOR = 0.0019;

/** Rectangle/square wire/rod: Length × Breadth × 0.0024 → kg per ft (cross-section mm). */
export const SQUARE_WIRE_ROD_KG_PER_FT_FACTOR = 0.0024;

/** Sheet circle / laser cut circle: Size × Size × 4 × Thickness → grams per piece (Size inches, T mm). */
export const CIRCLE_GM_FACTOR = 4;

/** Sheet blank / plate / farma: Size1 × Size2 × 7.85 × thickness (sizes metres, T mm → kg). */
export const STEEL_DENSITY_FACTOR = 7.85;

/** Pipe round: (OD − Thickness) × Thickness × 0.00756 → kg per ft (OD, T in mm). */
export const PIPE_ROUND_KG_PER_FT_FACTOR = 0.00756;

export function lengthMmToFt(lengthMm: number): number {
  return lengthMm / MM_PER_FT;
}

export function mmToInches(mm: number): number {
  return mm / MM_PER_INCH;
}

export function mmToMetres(mm: number): number {
  return mm / MM_PER_METRE;
}

export function roundWireRodKgPerFt(diameterMm: number): number {
  return diameterMm * diameterMm * ROUND_WIRE_ROD_KG_PER_FT_FACTOR;
}

export function squareWireRodKgPerFt(sideAMm: number, sideBMm: number): number {
  return sideAMm * sideBMm * SQUARE_WIRE_ROD_KG_PER_FT_FACTOR;
}

/** Circle weight in kg per piece. Diameter may be entered in mm; brochure Size is inches. */
export function circleWeightKg(diameterMm: number, thicknessMm: number): number {
  const sizeIn = mmToInches(diameterMm);
  const grams = sizeIn * sizeIn * CIRCLE_GM_FACTOR * thicknessMm;
  return grams / 1000;
}

/** Sheet blank: S1 × S2 × 7.85 × T (S in metres, T in mm) → kg per piece. */
export function sheetBlankWeightKg(size1Mm: number, size2Mm: number, thicknessMm: number): number {
  return mmToMetres(size1Mm) * mmToMetres(size2Mm) * STEEL_DENSITY_FACTOR * thicknessMm;
}

/** Trading sheet plate — same density family as blank. */
export function sheetPlateWeightKg(widthMm: number, lengthMm: number, thicknessMm: number): number {
  return sheetBlankWeightKg(widthMm, lengthMm, thicknessMm);
}

export function pipeRoundKgPerFt(odMm: number, thicknessMm: number): number {
  return (odMm - thicknessMm) * thicknessMm * PIPE_ROUND_KG_PER_FT_FACTOR;
}

/** Total kg from a per-ft rate and piece length in mm. */
export function kgFromPerFt(kgPerFt: number, lengthMm: number): number {
  return kgPerFt * lengthMmToFt(lengthMm);
}
