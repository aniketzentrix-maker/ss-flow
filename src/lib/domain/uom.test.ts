import assert from "node:assert/strict";
import test from "node:test";
import {
  convertQuantity,
  formatRateLabel,
  formatRatePerUom,
  formatUomLabel,
  isMassUom,
  normalizeUom,
} from "./uom";

test("mass conversion uses 1 MT = 1000 KG without changing quantity meaning", () => {
  assert.equal(convertQuantity("1.250", "MT", "KG"), "1250.000");
  assert.equal(convertQuantity("2500", "kg", "T"), "2.500");
  assert.equal(convertQuantity("1", "KG", "T"), "0.001");
});

test("incompatible units and conversions beyond supported precision are rejected", () => {
  assert.equal(convertQuantity("1", "PCS", "KG"), null);
  assert.equal(convertQuantity("0.001", "KG", "MT"), null);
  assert.equal(isMassUom("SHEET"), false);
});

test("formatUomLabel shows short units for tonne aliases", () => {
  assert.equal(formatUomLabel("T"), "MT");
  assert.equal(formatUomLabel("MT"), "MT");
  assert.equal(formatUomLabel("tonne"), "MT");
  assert.equal(formatUomLabel("Metric Tonnes"), "MT");
  assert.equal(formatUomLabel("KG"), "kg");
  assert.equal(formatUomLabel("Kilogram"), "kg");
  assert.equal(formatUomLabel("PCS"), "pcs");
  assert.equal(formatUomLabel("Pieces"), "pcs");
  assert.equal(formatUomLabel("litres"), "L");
  assert.equal(formatUomLabel("mm"), "mm");
});

test("normalizeUom canonicalizes tonne aliases to MT", () => {
  assert.equal(normalizeUom("T"), "MT");
  assert.equal(normalizeUom("tonne"), "MT");
  assert.equal(normalizeUom("MT"), "MT");
});

test("formatRatePerUom builds short currency-per-unit labels", () => {
  assert.equal(formatRatePerUom("KG"), "₹/kg");
  assert.equal(formatRatePerUom("PCS"), "₹/pcs");
  assert.equal(formatRatePerUom("MT"), "₹/MT");
});

test("formatRateLabel prefers pricing basis over quantity UOM", () => {
  assert.equal(
    formatRateLabel({ pricingBasis: "PER_KG", quantityUom: "PCS" }),
    "₹/kg",
  );
  assert.equal(
    formatRateLabel({ pricingBasis: "PER_PIECE", quantityUom: "KG" }),
    "₹/pcs",
  );
  assert.equal(
    formatRateLabel({ pricingBasis: "PER_MT", quantityUom: "KG" }),
    "₹/MT",
  );
  assert.equal(
    formatRateLabel({ rateUom: "KG", quantityUom: "PCS" }),
    "₹/kg",
  );
  assert.equal(formatRateLabel({ quantityUom: "MT" }), "₹/MT");
  assert.equal(formatRateLabel({}), "₹");
});
