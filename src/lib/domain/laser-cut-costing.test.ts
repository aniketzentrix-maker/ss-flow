import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateByProductCredit,
  calculateLaserCutCosting,
  calculateSheetWeightKg,
  calculateSheetWeightKgFromDensityFactor,
  calculateTimePerSheetMin,
  DEFAULT_STEEL_DENSITY_KG_M3,
  emptyLaserCostingPersistedState,
  extractLaserCostingFromSpecs,
  mergeLaserCostingIntoSpecs,
  mmToSheetSizeDisplay,
  persistedStateToInput,
  roundWeightFarma,
  sheetSizeDisplayToMm,
  stripLaserCostingFromSpecs,
  type LaserCutCostingInput,
} from "@/lib/domain/laser-cut-costing";

/** Key Ring Excel golden inputs (reconstructed workbook). */
const KEY_RING: LaserCutCostingInput = {
  sheetWidthMm: 1270,
  sheetLengthMm: 2500,
  sheetThicknessMm: 2.5,
  densityKgM3: DEFAULT_STEEL_DENSITY_KG_M3,
  sheetWeightKg: null,
  sheetWeightSource: "calculated",
  piecesPerSheet: 1490,
  utilizationPct: 49,
  timePerPieceSec: 30,
  materialPricePerKg: 152,
  scrapPricePerKg: 65,
  cuttingRatePerMin: 25,
  cuttingChargePerPiece: null,
  recoveryPct: 60,
  additionalCostPerSheet: 0,
  byProducts: [],
  orderQuantity: null,
};

test("sheet size unit helpers convert mm ↔ inch without drift", () => {
  assert.equal(sheetSizeDisplayToMm(50, "inch"), 1270);
  assert.ok(Math.abs(mmToSheetSizeDisplay(1270, "inch") - 50) < 1e-9);
  assert.equal(sheetSizeDisplayToMm(1270, "mm"), 1270);
  assert.equal(mmToSheetSizeDisplay(1270, "mm"), 1270);
});

test("sheet weight: density kg/m³ matches 7.885 factor formula", () => {
  const fromKgM3 = calculateSheetWeightKg(1270, 2500, 2.5, 7885);
  const fromFactor = calculateSheetWeightKgFromDensityFactor(1270, 2500, 2.5, 7.885);
  assert.ok(Math.abs(fromKgM3 - fromFactor) < 1e-9);
  assert.ok(Math.abs(fromKgM3 - 62.5871875) < 1e-6);
});

test("weight Farma: ≥.5 rounds up; below .5 keeps 3 dp", () => {
  assert.equal(roundWeightFarma(0.5), 1);
  assert.equal(roundWeightFarma(0.4), 0.4);
  assert.equal(roundWeightFarma(62.5871875), 63);
  assert.equal(roundWeightFarma(12.4), 12.4);
  assert.equal(roundWeightFarma(12.499), 12.499);
});

test("time per sheet = pcs × sec / 60", () => {
  assert.equal(calculateTimePerSheetMin(1490, 30), 745);
});

test("Key Ring golden: cutting, scrap, net/sheet, net/pc, net/kg", () => {
  const result = calculateLaserCutCosting(KEY_RING);
  assert.equal(result.status, "calculated");
  const b = result.breakdown;

  // Density 7.885 → 62.587 → Farma round-up (≥.5) → 63 kg.
  assert.equal(b.sheetWeightKg, 63);
  assert.equal(b.timePerSheetMin, 745);
  assert.equal(b.cuttingCost, 18625);

  // Scrap / material use Excel whole-rupee ROUND
  assert.ok(b.scrapCredit != null);
  assert.equal(b.scrapCredit, Math.round(b.sheetWeightKg! * 0.4 * 65));

  assert.ok(b.materialCost != null);
  assert.equal(b.materialCost, Math.round(b.sheetWeightKg! * 152));

  assert.ok(b.subtotal != null);
  assert.equal(b.subtotal, b.materialCost! + b.cuttingCost!);

  assert.ok(b.netSheetCost != null);
  assert.equal(b.netSheetCost, b.subtotal! - b.scrapCredit!);

  assert.ok(b.netCostPerPiece != null);
  assert.ok(Math.abs(b.netCostPerPiece - b.netSheetCost! / 1490) < 0.01);

  // Yield-adjusted ₹/kg uses recovery % (utz = recovery).
  assert.ok(b.netCostPerKgYieldAdjusted != null);
  const expectedPerKg = b.netSheetCost! / (b.sheetWeightKg! * 0.6);
  assert.ok(Math.abs(b.netCostPerKgYieldAdjusted - expectedPerKg) < 0.02);
});

test("Key Ring with Excel weight 62.6 → material/scrap whole ₹, net/pc ~17.79", () => {
  const result = calculateLaserCutCosting({
    ...KEY_RING,
    sheetWeightKg: 62.6,
    sheetWeightSource: "manual",
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.breakdown.sheetWeightKg, 62.6);
  // 62.6 × 152 = 9515.2 → Excel ROUND → 9515 (sheet sometimes shows 9513; math is 9515)
  assert.equal(result.breakdown.materialCost, 9515);
  assert.equal(result.breakdown.cuttingCost, 18625);
  // 62.6 × 0.4 × 65 = 1627.6 → ROUND → 1628
  assert.equal(result.breakdown.scrapCredit, 1628);
  // Net = 9515 + 18625 - 1628 = 26512
  assert.equal(result.breakdown.netSheetCost, 26512);
  assert.ok(Math.abs(result.breakdown.netCostPerPiece! - 26512 / 1490) < 0.01);
  assert.ok(Math.abs(result.breakdown.netCostPerPiece! - 17.79) < 0.05);
});

test("recovery % drives scrap credit and net ₹/kg together", () => {
  const base = calculateLaserCutCosting(KEY_RING);
  const highRecovery = calculateLaserCutCosting({ ...KEY_RING, recoveryPct: 80 });

  // Higher recovery → less scrap credit → higher net/pc
  assert.ok(highRecovery.breakdown.scrapCredit! < base.breakdown.scrapCredit!);
  assert.ok(highRecovery.breakdown.netCostPerPiece! > base.breakdown.netCostPerPiece!);

  // Same recovery also lowers Net ₹/kg (more recovered kg in denominator)
  assert.ok(
    highRecovery.breakdown.netCostPerKgYieldAdjusted! <
      base.breakdown.netCostPerKgYieldAdjusted!,
  );
});

test("Per kg uses recovered weight (weight × recovery%), not full sheet kg", () => {
  // Screenshot case: 20 kg, 80% recovery, net ₹7950 → ÷ 16 kg = ₹496.88 (not ÷ 20 = ₹397.5)
  const result = calculateLaserCutCosting({
    sheetWidthMm: null,
    sheetLengthMm: null,
    sheetThicknessMm: null,
    densityKgM3: DEFAULT_STEEL_DENSITY_KG_M3,
    sheetWeightKg: 20,
    sheetWeightSource: "manual",
    piecesPerSheet: 340,
    utilizationPct: null,
    timePerPieceSec: 15,
    materialPricePerKg: 300,
    scrapPricePerKg: 150,
    cuttingRatePerMin: 30,
    cuttingChargePerPiece: null,
    recoveryPct: 80,
    additionalCostPerSheet: 0,
    byProducts: [],
    orderQuantity: null,
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.breakdown.netSheetCost, 7950);
  assert.equal(result.breakdown.recoveredKg, 16);
  assert.equal(result.breakdown.netCostPerKgYieldAdjusted, 496.88);
  assert.notEqual(result.breakdown.netCostPerKgYieldAdjusted, 397.5);
});

test("by-product credit reduces net sheet cost", () => {
  const withCredit = calculateLaserCutCosting({
    ...KEY_RING,
    byProducts: [
      {
        id: "1",
        description: "Centre circles",
        quantity: 100,
        uom: "PCS",
        weightKg: null,
        rate: 2,
        rateBasis: "per_piece",
      },
    ],
  });
  const base = calculateLaserCutCosting(KEY_RING);
  assert.equal(withCredit.breakdown.byProductCredit, 200);
  assert.equal(
    withCredit.breakdown.netSheetCost,
    Math.round((base.breakdown.netSheetCost! - 200) * 100) / 100,
  );
});

test("by-product per_kg and flat bases", () => {
  assert.equal(
    calculateByProductCredit({
      id: "a",
      description: "x",
      quantity: null,
      uom: "KG",
      weightKg: 10,
      rate: 5,
      rateBasis: "per_kg",
    }),
    50,
  );
  assert.equal(
    calculateByProductCredit({
      id: "b",
      description: "y",
      quantity: null,
      uom: "LOT",
      weightKg: null,
      rate: 150,
      rateBasis: "flat",
    }),
    150,
  );
});

test("missing inputs → incomplete; empty → not_started", () => {
  const empty = calculateLaserCutCosting({
    sheetWidthMm: null,
    sheetLengthMm: null,
    sheetThicknessMm: null,
    densityKgM3: 7885,
    sheetWeightKg: null,
    sheetWeightSource: "calculated",
    piecesPerSheet: null,
    utilizationPct: null,
    timePerPieceSec: null,
    materialPricePerKg: null,
    scrapPricePerKg: null,
    cuttingRatePerMin: null,
    cuttingChargePerPiece: null,
    recoveryPct: null,
    additionalCostPerSheet: 0,
    byProducts: [],
    orderQuantity: null,
  });
  assert.equal(empty.status, "not_started");

  const partial = calculateLaserCutCosting({
    ...KEY_RING,
    piecesPerSheet: null,
  });
  assert.equal(partial.status, "incomplete");
  assert.ok(partial.missing.some((m) => /pieces/i.test(m)));
  assert.equal(partial.breakdown.netCostPerPiece, null);
});

test("invalid recovery / zero pieces / negative net", () => {
  assert.equal(
    calculateLaserCutCosting({ ...KEY_RING, recoveryPct: 150 }).status,
    "invalid",
  );
  assert.equal(
    calculateLaserCutCosting({ ...KEY_RING, piecesPerSheet: 0 }).status,
    "invalid",
  );
  const neg = calculateLaserCutCosting({
    ...KEY_RING,
    materialPricePerKg: 1,
    cuttingRatePerMin: 0,
    scrapPricePerKg: 1000,
    recoveryPct: 0, // 100% scrap credit
  });
  assert.equal(neg.status, "invalid");
  assert.ok(neg.errors.some((e) => /negative/i.test(e)));
});

test("recovery 0% → net/kg null; positive recovery → net/kg set", () => {
  const zeroRecovery = calculateLaserCutCosting({ ...KEY_RING, recoveryPct: 0 });
  // recovery 0 is valid for scrap (100% scrap) but Net ₹/kg needs recovery > 0
  // recovery 0 may make net negative from high scrap — use tiny scrap price
  const result = calculateLaserCutCosting({
    ...KEY_RING,
    recoveryPct: 0,
    scrapPricePerKg: 0,
  });
  assert.equal(result.status, "calculated");
  assert.equal(result.breakdown.netCostPerKgYieldAdjusted, null);
  assert.ok(result.breakdown.netCostPerPiece != null);

  const withRecovery = calculateLaserCutCosting(KEY_RING);
  assert.ok(withRecovery.breakdown.netCostPerKgYieldAdjusted != null);
  void zeroRecovery;
});

test("order total costing: material + qty cutting − scrap from recovery", () => {
  // Sheet 1250×2120×0.6 × 7.885 → 12.537 → Farma round-up → 13 kg; recovery 74%
  // qty 57 / 12 pcs/sheet → 5 sheets; cutting = 57×20/60 = 19 min × ₹20
  const result = calculateLaserCutCosting({
    sheetWidthMm: 1250,
    sheetLengthMm: 2120,
    sheetThicknessMm: 0.6,
    densityKgM3: DEFAULT_STEEL_DENSITY_KG_M3,
    sheetWeightKg: null,
    sheetWeightSource: "calculated",
    piecesPerSheet: 12,
    utilizationPct: null,
    timePerPieceSec: 20,
    materialPricePerKg: 200,
    scrapPricePerKg: 65,
    cuttingRatePerMin: 20,
    cuttingChargePerPiece: null,
    recoveryPct: 74,
    additionalCostPerSheet: 0,
    byProducts: [],
    orderQuantity: 57,
  });
  assert.equal(result.status, "calculated");
  const b = result.breakdown;
  assert.equal(b.sheetsRequired, 5);
  assert.equal(b.orderQuantity, 57);
  assert.equal(b.sheetWeightKg, 13);
  assert.ok(b.totalMaterialKg != null && Math.abs(b.totalMaterialKg - b.sheetWeightKg! * 5) < 0.01);
  assert.ok(b.scrapKg != null && Math.abs(b.scrapKg - b.totalMaterialKg! * 0.26) < 0.01);
  assert.equal(b.totalCuttingMin, 19);
  assert.equal(b.cuttingCost, 380);
  assert.ok(b.materialCost != null && Math.abs(b.materialCost - b.totalMaterialKg! * 200) < 0.02);
  assert.ok(b.scrapCredit != null && Math.abs(b.scrapCredit - b.scrapKg! * 65) < 0.02);
  assert.ok(b.totalCosting != null);
  assert.equal(
    b.totalCosting,
    Math.round((b.materialCost! + b.cuttingCost! - b.scrapCredit!) * 100) / 100,
  );
  assert.ok(b.netCostPerPiece != null && Math.abs(b.netCostPerPiece - b.totalCosting! / 57) < 0.01);
});

test("Excel Farma mode: independent per-sheet → net/pc (no order qty)", () => {
  // Key Ring style: Excel chart weight 62.6 kg drives material value
  const result = calculateLaserCutCosting({
    ...KEY_RING,
    sheetWeightKg: 62.6,
    sheetWeightSource: "manual",
    orderQuantity: null,
  });
  assert.equal(result.status, "calculated");
  const b = result.breakdown;
  assert.equal(b.orderQuantity, null);
  assert.equal(b.sheetsRequired, null);
  assert.equal(b.timePerSheetMin, 745);
  assert.equal(b.cuttingCost, 18625);
  assert.equal(b.materialCost, 9515);
  assert.equal(b.scrapCredit, 1628);
  assert.equal(b.netSheetCost, 26512);
  assert.ok(Math.abs(b.netCostPerPiece! - 17.79) < 0.05);
});

test("specs merge / strip / extract for persistence", () => {
  const state = emptyLaserCostingPersistedState();
  state.sheetWidthMm = "1270";
  state.status = "incomplete";
  const merged = mergeLaserCostingIntoSpecs({ grade: "SS 304", thickness: "2.5" }, state);
  assert.equal((merged as { grade: string }).grade, "SS 304");
  assert.ok(extractLaserCostingFromSpecs(merged));
  const stripped = stripLaserCostingFromSpecs(merged);
  assert.equal(extractLaserCostingFromSpecs(stripped), null);
  assert.equal((stripped as { grade: string }).grade, "SS 304");

  const input = persistedStateToInput(state);
  assert.equal(input.sheetWidthMm, 1270);
});
