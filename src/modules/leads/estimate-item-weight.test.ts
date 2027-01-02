import assert from "node:assert/strict";
import test from "node:test";
import { MM_PER_FT } from "@/lib/domain/ss-metals-weight-formulas";
import {
  calculateLeadItemWeightKg,
  estimateEditedLeadItemWeightKg,
  estimateLeadItemWeightKg,
  formatPerPieceWeightLabel,
} from "@/modules/leads/estimate-item-weight";

test("kg uom without formula dims uses quantity as weight", () => {
  assert.equal(
    estimateLeadItemWeightKg({ configId: "coil", uom: "KG", quantity: "500", specs: {} }),
    "500",
  );
});

test("KG quantity remains total weight even when dimensions are present", () => {
  const one = estimateLeadItemWeightKg({
    configId: "rod",
    uom: "KG",
    quantity: "1",
    specs: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(one, "1");

  const ten = estimateLeadItemWeightKg({
    configId: "rod",
    uom: "KG",
    quantity: "10",
    specs: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(ten, "10");
});

test("KG with quantity 1000 uses quantity with or without dimensions", () => {
  const withDimensions = calculateLeadItemWeightKg({
    configId: "sheet",
    uom: "KG",
    quantity: "1000",
    specs: { thickness: "0.4", width: "0.5", length: "2500" },
  });
  const withoutDimensions = calculateLeadItemWeightKg({
    configId: "sheet",
    uom: "KG",
    quantity: "1000",
    specs: {},
  });
  assert.deepEqual(withDimensions, { status: "calculated", totalWeightKg: "1000" });
  assert.deepEqual(withoutDimensions, withDimensions);
});

test("MT quantity converts to kilograms", () => {
  assert.deepEqual(
    calculateLeadItemWeightKg({ configId: "sheet", uom: "MT", quantity: "1", specs: {} }),
    { status: "calculated", totalWeightKg: "1000" },
  );
});

test("PCS sheet uses dimensions and reports incomplete or invalid dimensions", () => {
  const input = {
    configId: "sheet",
    uom: "PCS",
    quantity: "1000",
    specs: { thickness: "0.4", width: "0.5", length: "2500" },
  };
  assert.deepEqual(calculateLeadItemWeightKg(input), {
    status: "calculated",
    unitWeightKg: "0.004",
    totalWeightKg: "3.925",
  });
  const invalidSpecs: Record<string, string>[] = [
    {},
    { thickness: "0.4", width: "0.5" },
    { thickness: "0", width: "0.5", length: "2500" },
    { thickness: "-0.4", width: "0.5", length: "2500" },
    { thickness: "NaN", width: "0.5", length: "2500" },
    { thickness: "Infinity", width: "0.5", length: "2500" },
    { thickness: "0.4", width: "-0.5", length: "2500" },
    { thickness: "0.4", width: "NaN", length: "2500" },
    { thickness: "0.4", width: "Infinity", length: "2500" },
    { thickness: "0.4", width: "0.5", length: "-2500" },
    { thickness: "0.4", width: "0.5", length: "NaN" },
    { thickness: "0.4", width: "0.5", length: "Infinity" },
  ];
  for (const specs of invalidSpecs) {
    assert.equal(calculateLeadItemWeightKg({ ...input, specs }).status, "incomplete");
  }
});

test("editing sheet dimensions recalculates weight using the changed values", () => {
  const weight = estimateEditedLeadItemWeightKg({
    configId: "sheet",
    uom: "PCS",
    quantity: "1000",
    baseSpecs: { thickness: "0.4", width: "0.5", length: "2500" },
    fields: { width: "1000" },
  });
  assert.equal(weight, "7850");
});

test("edited raw dimensions invalidate stale converted thickness and width values", () => {
  const weight = estimateEditedLeadItemWeightKg({
    configId: "sheet",
    uom: "PCS",
    quantity: "1000",
    baseSpecs: {
      thickness: "0.8",
      thicknessConvertedMm: "0.8",
      width: "0.5",
      widthConvertedMm: "1000",
      length: "2500",
    },
    fields: { thickness: "0.4", width: "0.5", length: "2500" },
  });
  assert.equal(weight, "7850");
});

test("changing from PCS to KG recalculates without retaining piece weight", () => {
  const specs = { thickness: "0.4", width: "0.5", length: "2500" };
  assert.equal(estimateLeadItemWeightKg({ configId: "sheet", uom: "PCS", quantity: "1000", specs }), "3.925");
  assert.equal(estimateLeadItemWeightKg({ configId: "sheet", uom: "KG", quantity: "1000", specs }), "1000");
});

test("round rod 0.3 mm × 230 mm × qty 10 is formula based", () => {
  // D²×0.0019 × (230/304.8) × 10 = 0.000171 × 0.75459… × 10 ≈ 0.00129 → formatKg 0.001
  const kg = estimateLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "10",
    specs: { diameter: "0.3", length: "230" },
  });
  assert.ok(kg);
  const n = Number(kg);
  assert.ok(n > 0 && n < 0.01);
  assert.notEqual(kg, "10");
});

test("sheet plate weight from brochure 7.85 density", () => {
  // 1000×2000×0.8 → 12.56 kg × 2 pcs = 25.12
  const kg = estimateLeadItemWeightKg({
    configId: "sheet",
    uom: "PCS",
    quantity: "2",
    specs: { thickness: "0.8", width: "1000", length: "2000" },
  });
  assert.equal(kg, "25.12");
});

test("circle from diameter and thickness uses Size² × 4 × T", () => {
  // 254 mm (=10 in) × 1 mm → 10×10×4×1 = 400 g = 0.4 kg
  const kg = estimateLeadItemWeightKg({
    configId: "circle",
    uom: "PCS",
    quantity: "1",
    specs: { diameter: "254", thickness: "1" },
  });
  assert.equal(kg, "0.4");
});

test("laser cut circle uses the same Size² × 4 × T formula", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "laser_cut_circle",
    uom: "PCS",
    quantity: "2",
    specs: { diameter: "254", thickness: "1" },
  });
  assert.equal(kg, "0.8");
});

test("square_rod uses L×B×0.0024", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "square_rod",
    uom: "PCS",
    quantity: "1",
    specs: { sizeMm: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(kg, "2.88");
});

test("pipe uses (OD-T)×T×0.00756 per ft", () => {
  // (25.4-1.2)×1.2×0.00756 × 20 ft = 0.2195424 × 20 = 4.390848 → 4.391
  const kg = estimateLeadItemWeightKg({
    configId: "pipe",
    uom: "PCS",
    quantity: "1",
    specs: {
      outerDiameterMm: "25.4",
      thickness: "1.2",
      length: String(20 * MM_PER_FT),
    },
  });
  assert.equal(kg, "4.391");
});

test("farma PCS uses sheet-blank formula with L×B in inches", () => {
  // 11.5" × 7" × 0.9 mm × 100 pcs → (0.2921×0.1778×7.85×0.9)×100 ≈ 36.692
  const result = calculateLeadItemWeightKg({
    configId: "farma",
    uom: "PCS",
    quantity: "100",
    specs: { thickness: "0.9", length: "11.5", breadth: "7" },
  });
  assert.equal(result.status, "calculated");
  if (result.status !== "calculated") return;
  assert.equal(result.totalWeightKg, "36.692");
  assert.equal(result.unitWeightKg, "0.367");
  assert.equal(formatPerPieceWeightLabel(result.unitWeightKg), "367 g / pc");
});

test("Laser Cut Farma totals use the unrounded disc weight for 10,000 pieces", () => {
  const dimensionInputs: Record<string, string>[] = [
    { dimensionsInputUnit: "inch", dimensionsInch: "8" },
    { dimensionsInputUnit: "cm", dimensionsCm: "20.32" },
    { dimensionsInputUnit: "mm", dimensions: "203.2" },
  ];
  for (const dimensions of dimensionInputs) {
    const result = calculateLeadItemWeightKg({
      configId: "laser_cut_farma", uom: "PCS", quantity: "10000",
      specs: { thickness: "0.35", cutProfile: "Circular Disc", ...dimensions },
    });
    assert.equal(result.totalWeightKg, "896");
  }
});

test("laser cut farma PCS uses Required dimensions (mm) as circle diameter", () => {
  // 18" = 457.2 mm, T 0.6 → Size²×4×T g = 324×4×0.6 = 777.6 g = 0.7776 kg
  const fromMm = calculateLeadItemWeightKg({
    configId: "laser_cut_farma",
    uom: "PCS",
    quantity: "57",
    specs: { thickness: "0.6", dimensions: "457.2", dimensionsInputUnit: "mm" },
  });
  assert.equal(fromMm.status, "calculated");
  if (fromMm.status !== "calculated") return;
  assert.equal(fromMm.unitWeightKg, "0.778");
  assert.equal(fromMm.totalWeightKg, "44.323");

  const fromInch = calculateLeadItemWeightKg({
    configId: "laser_cut_farma",
    uom: "PCS",
    quantity: "1",
    specs: {
      thickness: "0.6",
      dimensionsInputUnit: "inch",
      dimensionsInch: "18",
      dimensions: "457.2",
    },
  });
  assert.equal(fromInch.status, "calculated");
  if (fromInch.status !== "calculated") return;
  assert.equal(fromInch.unitWeightKg, "0.778");

  const fromPair = calculateLeadItemWeightKg({
    configId: "laser_cut_farma",
    uom: "PCS",
    quantity: "1",
    specs: { thickness: "0.8", dimensions: "1000x2000" },
  });
  assert.equal(fromPair.status, "calculated");
  if (fromPair.status !== "calculated") return;
  assert.equal(fromPair.unitWeightKg, "12.56");
});

test("blank uses sheet blank formula", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "blank",
    uom: "PCS",
    quantity: "1",
    specs: { thickness: "0.8", width: "1000", length: "2000" },
  });
  assert.equal(kg, "12.56");
});

test("wire cut piece uses round formula", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "wire",
    uom: "PCS",
    quantity: "1",
    specs: { wireDiameterMm: "10", cutLengthMm: String(12 * MM_PER_FT) },
  });
  assert.equal(kg, "2.28");
});

test("wire coil FT uom uses kg per ft × qty", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "wire",
    uom: "FT",
    quantity: "12",
    specs: { wireDiameterMm: "10" },
  });
  assert.equal(kg, "2.28");
});

test("wire square crossSection uses square formula", () => {
  const kg = estimateLeadItemWeightKg({
    configId: "wire",
    uom: "PCS",
    quantity: "1",
    specs: {
      crossSection: "square",
      sizeMm: "10",
      cutLengthMm: String(12 * MM_PER_FT),
    },
  });
  assert.equal(kg, "2.88");
});

test("edit helper: changing round rod diameter recalculates weight", () => {
  const before = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "1",
    baseSpecs: { grade: "304", diameter: "10", length: String(12 * MM_PER_FT) },
    fields: {},
  });
  const after = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "1",
    baseSpecs: { grade: "304", diameter: "10", length: String(12 * MM_PER_FT) },
    fields: { diameter: "20" },
  });
  assert.equal(before, "2.28");
  assert.equal(after, "9.12");
});

test("edit helper: round wire rod and square wire rod dimensions", () => {
  assert.equal(
    estimateEditedLeadItemWeightKg({
      configId: "round_rod",
      uom: "PCS",
      quantity: "1",
      baseSpecs: {},
      fields: { diameter: "10", length: String(12 * MM_PER_FT) },
    }),
    "2.28",
  );
  assert.equal(
    estimateEditedLeadItemWeightKg({
      configId: "square_rod",
      uom: "PCS",
      quantity: "1",
      baseSpecs: {},
      fields: { sizeMm: "10", length: String(12 * MM_PER_FT) },
    }),
    "2.88",
  );
});

test("edit helper: circle, pipe, blank/sheet, quantity and UOM parity with create", () => {
  const circleSpecs = { diameter: "254", thickness: "1", grade: "304", finish: "2B" };
  const createCircle = estimateLeadItemWeightKg({
    configId: "circle",
    uom: "PCS",
    quantity: "2",
    specs: circleSpecs,
  });
  const editCircle = estimateEditedLeadItemWeightKg({
    configId: "circle",
    uom: "PCS",
    quantity: "2",
    baseSpecs: circleSpecs,
    fields: {},
  });
  assert.equal(createCircle, editCircle);
  assert.equal(createCircle, "0.8");

  const pipe = estimateEditedLeadItemWeightKg({
    configId: "pipe",
    uom: "PCS",
    quantity: "1",
    baseSpecs: {},
    fields: {
      outerDiameterMm: "25.4",
      thickness: "1.2",
      length: String(20 * MM_PER_FT),
    },
  });
  assert.equal(pipe, "4.391");

  const sheet = estimateEditedLeadItemWeightKg({
    configId: "sheet",
    uom: "PCS",
    quantity: "1",
    baseSpecs: {},
    fields: { thickness: "0.8", width: "1000", length: "2000" },
  });
  assert.equal(sheet, "12.56");

  const blank = estimateEditedLeadItemWeightKg({
    configId: "blank",
    uom: "PCS",
    quantity: "3",
    baseSpecs: {},
    fields: { thickness: "0.8", width: "1000", length: "2000" },
  });
  assert.equal(blank, "37.68");
});

test("edit helper: quantity changes recalculate; KG UOM remains quantity-based", () => {
  const one = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "1",
    baseSpecs: {},
    fields: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  const five = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "5",
    baseSpecs: {},
    fields: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(one, "2.28");
  assert.equal(five, "11.4");

  const kgUom = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "KG",
    quantity: "5",
    baseSpecs: {},
    fields: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(kgUom, "5");

  const pcsAgain = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "5",
    baseSpecs: {},
    fields: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(pcsAgain, "11.4");
  assert.notEqual(pcsAgain, kgUom);
});

test("edit helper: incomplete dims and coil fallback match create", () => {
  assert.equal(
    estimateEditedLeadItemWeightKg({
      configId: "rod",
      uom: "PCS",
      quantity: "10",
      baseSpecs: {},
      fields: { diameter: "10" },
    }),
    null,
  );
  assert.equal(
    estimateEditedLeadItemWeightKg({
      configId: "coil",
      uom: "KG",
      quantity: "500",
      baseSpecs: {},
      fields: {},
    }),
    "500",
  );
  assert.equal(
    estimateLeadItemWeightKg({
      configId: "coil",
      uom: "KG",
      quantity: "500",
      specs: {},
    }),
    estimateEditedLeadItemWeightKg({
      configId: "coil",
      uom: "KG",
      quantity: "500",
      baseSpecs: {},
      fields: {},
    }),
  );
});
