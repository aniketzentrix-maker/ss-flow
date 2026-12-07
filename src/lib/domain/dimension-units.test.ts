import assert from "node:assert/strict";
import test from "node:test";
import {
  inchInputToMm,
  inchDimensionDisplayParts,
  thicknessDisplayParts,
} from "@/lib/domain/dimension-units";

test("inch to mm", () => {
  assert.equal(inchInputToMm("8"), 203.2);
  assert.equal(inchInputToMm('8.5"'), 215.9);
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