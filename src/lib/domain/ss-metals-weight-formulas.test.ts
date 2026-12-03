import assert from "node:assert/strict";
import test from "node:test";
import {
  MM_PER_FT,
  circleWeightKg,
  kgFromPerFt,
  pipeRoundKgPerFt,
  roundWireRodKgPerFt,
  sheetBlankWeightKg,
  sheetPlateWeightKg,
  squareWireRodKgPerFt,
} from "./ss-metals-weight-formulas";

test("round wire/rod 10 mm × 12 ft matches Wire Rod chart 2.28 kg", () => {
  const kg = kgFromPerFt(roundWireRodKgPerFt(10), 12 * MM_PER_FT);
  assert.equal(Number(kg.toFixed(2)), 2.28);
});

test("square wire/rod 10 mm × 12 ft matches Wire Rod chart 2.88 kg", () => {
  const kg = kgFromPerFt(squareWireRodKgPerFt(10, 10), 12 * MM_PER_FT);
  assert.equal(Number(kg.toFixed(2)), 2.88);
});

test("round wire/rod 4 mm × 12 ft matches chart 0.36 kg", () => {
  const kg = kgFromPerFt(roundWireRodKgPerFt(4), 12 * MM_PER_FT);
  assert.equal(Number(kg.toFixed(2)), 0.36);
});

test("circle formula: Size(in)² × 3.976 × T → kg", () => {
  // 10 inch diameter = 254 mm, T = 1 mm → 10×10×3.976×1 = 397.6 g = 0.3976 kg
  const kg = circleWeightKg(254, 1);
  assert.ok(Math.abs(kg - 0.3976) < 1e-6);
});

test("sheet blank / plate uses 7.85 density with metre sizes", () => {
  // 1000 mm × 2000 mm × 0.8 mm → 1 × 2 × 7.85 × 0.8 = 12.56 kg
  assert.equal(sheetBlankWeightKg(1000, 2000, 0.8), 12.56);
  assert.equal(sheetPlateWeightKg(1000, 2000, 0.8), 12.56);
});

test("pipe round kg/ft formula", () => {
  // OD 25.4, T 1.2 → (25.4-1.2)×1.2×0.00756 = 0.2195424 kg/ft
  assert.equal(Number(pipeRoundKgPerFt(25.4, 1.2).toFixed(4)), 0.2195);
});
