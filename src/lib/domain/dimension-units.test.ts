import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogNumberDisplayParts,
  cmInputToMm,
  dimensionsDisplayParts,
  inchInputToMm,
  inchDimensionDisplayParts,
  lengthDisplayToken,
  linearInputToMm,
  thicknessDisplayParts,
} from "@/lib/domain/dimension-units";

test("inch to mm", () => {
  assert.equal(inchInputToMm("8"), 203.2);
  assert.equal(inchInputToMm('8.5"'), 215.9);
});

test("cm to mm and linear input", () => {
  assert.equal(cmInputToMm("45.72"), 457.2);
  assert.equal(linearInputToMm("18", "inch"), 457.2);
  assert.equal(linearInputToMm("45.72", "cm"), 457.2);
  assert.equal(linearInputToMm("457.2", "mm"), 457.2);
});

test("required dimensions display respects mm / cm / inch", () => {
  assert.equal(
    dimensionsDisplayParts({
      dimensionsInputUnit: "inch",
      dimensionsInch: "18",
      dimensions: "457.2",
    })?.converted,
    "18 inch",
  );
  assert.equal(
    dimensionsDisplayParts({
      dimensionsInputUnit: "cm",
      dimensionsCm: "45.72",
      dimensions: "457.2",
    })?.converted,
    "45.72 cm",
  );
  assert.equal(
    dimensionsDisplayParts({
      dimensionsInputUnit: "mm",
      dimensions: "457.2",
    })?.converted,
    "457.2 mm",
  );
});

test("thickness display with gauge shows only gauge", () => {
  const parts = thicknessDisplayParts({
    thicknessInputUnit: "gauge",
    thicknessGauge: "20",
    thicknessConvertedMm: "0.9",
    thickness: "0.9",
  });
  assert.equal(parts?.converted, "Gauge 20");
  assert.equal(parts?.entered, undefined);
});

test("thickness display from mm shows only mm", () => {
  const parts = thicknessDisplayParts({
    thicknessInputUnit: "mm",
    thickness: "0.5",
    thicknessGauge: "26",
  });
  assert.equal(parts?.converted, "0.5 mm");
  assert.equal(parts?.entered, undefined);
});

test("diameter display with inch shows only inches", () => {
  const parts = inchDimensionDisplayParts("diameter", {
    diameterInputUnit: "inch",
    diameterInch: "8",
    diameterConvertedMm: "203.2",
    diameter: "203.2",
  });
  assert.equal(parts?.converted, "8 inch");
  assert.equal(parts?.entered, undefined);
});

test("diameter display with mm shows only mm", () => {
  const parts = inchDimensionDisplayParts("diameter", {
    diameterInputUnit: "mm",
    diameter: "203.2",
  });
  assert.equal(parts?.converted, "203.2 mm");
  assert.equal(parts?.entered, undefined);
});

test("rod length display with inch shows only inches", () => {
  const parts = inchDimensionDisplayParts("length", {
    lengthInputUnit: "inch",
    lengthInch: "20",
    lengthConvertedMm: "508",
    length: "508",
  });
  assert.equal(parts?.converted, "20 inch");
  assert.equal(parts?.entered, undefined);
});

test("farma length uses catalog inch when no input-unit meta", () => {
  const parts = inchDimensionDisplayParts(
    "length",
    { length: "14.5" },
    { catalogUnit: "inch" },
  );
  assert.equal(parts?.converted, "14.5 inch");
  assert.equal(lengthDisplayToken({ length: "14.5" }, { catalogUnit: "inch" }), "14.5 inch");
});

test("catalog breadth keeps fixed unit label", () => {
  assert.equal(
    catalogNumberDisplayParts("10", "inch")?.converted,
    "10 inch",
  );
  assert.equal(catalogNumberDisplayParts("180", "mm")?.converted, "180 mm");
});