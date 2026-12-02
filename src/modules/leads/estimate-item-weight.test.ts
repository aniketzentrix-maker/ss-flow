import assert from "node:assert/strict";
import test from "node:test";
import { MM_PER_FT } from "@/lib/domain/ss-metals-weight-formulas";
import {
  estimateEditedLeadItemWeightKg,
  estimateLeadItemWeightKg,
} from "@/modules/leads/estimate-item-weight";

test("kg uom without formula dims uses quantity as weight", () => {
  assert.equal(
    estimateLeadItemWeightKg({ configId: "coil", uom: "KG", quantity: "500", specs: {} }),
    "500",
  );
});

test("rod with dims uses brochure formula even when UOM is KG", () => {
  // 10 mm × 12 ft = 2.28 kg/piece × qty 1 → 2.28 (not quantity passthrough of "10")
  const one = estimateLeadItemWeightKg({
    configId: "rod",
    uom: "KG",
    quantity: "1",
    specs: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(one, "2.28");

  const ten = estimateLeadItemWeightKg({
    configId: "rod",
    uom: "KG",
    quantity: "10",
    specs: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(ten, "22.8");
  assert.notEqual(ten, "10");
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

test("circle from diameter and thickness uses brochure formula", () => {
  // 254 mm (=10 in) × 1 mm → 0.3976 kg → formatKg 0.398
  const kg = estimateLeadItemWeightKg({
    configId: "circle",
    uom: "PCS",
    quantity: "1",
    specs: { diameter: "254", thickness: "1" },
  });
  assert.equal(kg, "0.398");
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

test("pipe uses (OD-T)×T×0.0075 per ft", () => {
  // (25.4-1.2)×1.2×0.0075 × 20 ft = 0.2178 × 20 = 4.356 → 4.356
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
  assert.equal(kg, "4.356");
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
  assert.equal(createCircle, "0.795");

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
  assert.equal(pipe, "4.356");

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

test("edit helper: quantity change scales formula weight; UOM KG still uses formula when dims present", () => {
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
  assert.equal(kgUom, "11.4");
  assert.notEqual(kgUom, "5");

  const pcsAgain = estimateEditedLeadItemWeightKg({
    configId: "rod",
    uom: "PCS",
    quantity: "5",
    baseSpecs: {},
    fields: { diameter: "10", length: String(12 * MM_PER_FT) },
  });
  assert.equal(pcsAgain, kgUom);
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
