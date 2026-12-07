import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeFinalAmountInclusiveOfGst,
  computeLineAmount,
  computeLineAmountForUom,
  computeQuotationTotals,
  computeTaxableFromWeight,
  lineDiscountPct,
  quotationNeedsDiscountApproval,
  quotationNeedsPricingApproval,
} from "./pricing";

describe("quotation pricing", () => {
  it("computes discount percent from list and offered rate", () => {
    assert.equal(lineDiscountPct(100, 90), 10);
    assert.equal(lineDiscountPct(100, 100), 0);
  });

  it("flags approval when discount exceeds default limit", () => {
    process.env.QUOTATION_MAX_DISCOUNT_PCT = "5";
    assert.equal(
      quotationNeedsDiscountApproval([{ listRate: "100", rate: "94" }]),
      true,
    );
    assert.equal(
      quotationNeedsDiscountApproval([{ listRate: "100", rate: "96" }]),
      false,
    );
    delete process.env.QUOTATION_MAX_DISCOUNT_PCT;
  });

  it("computes line amount", () => {
    assert.equal(computeLineAmount("10", "25.5"), "255.00");
  });

  it("prefers estimated weight × offer rate for line amount", () => {
    assert.equal(computeTaxableFromWeight("3.925", "22"), "86.35");
    assert.equal(
      computeLineAmountForUom({
        qty: "1000",
        rate: "22",
        quantityUom: "PCS",
        pricingBasis: "PER_KG",
        totalWeightKg: "3.925",
      }),
      "86.35",
    );
    // Even when qty is already in kg, estimated weight wins when provided.
    assert.equal(
      computeLineAmountForUom({
        qty: "1000",
        rate: "22",
        quantityUom: "KG",
        pricingBasis: "PER_KG",
        totalWeightKg: "950",
      }),
      "20900.00",
    );
    assert.equal(computeFinalAmountInclusiveOfGst("1000", "18"), "1180.00");
  });

  it("falls back to quantity UOM conversion when weight is missing", () => {
    assert.equal(
      computeLineAmountForUom({ qty: "1", rate: "22", quantityUom: "MT", pricingBasis: "PER_KG" }),
      "22000.00",
    );
    assert.equal(
      computeLineAmountForUom({ qty: "1000", rate: "22", quantityUom: "KG", pricingBasis: "PER_KG" }),
      "22000.00",
    );
  });

  it("requires admin approval for any offer rate", () => {
    assert.equal(quotationNeedsPricingApproval([{ rate: "100" }]), true);
    assert.equal(quotationNeedsPricingApproval([{ rate: "0" }]), true);
    assert.equal(quotationNeedsPricingApproval([{ rate: "" }]), false);
    assert.equal(quotationNeedsPricingApproval([]), false);
  });

  it("applies per-line GST slabs of 5% and 18%", () => {
    const totals = computeQuotationTotals({
      lines: [
        { amount: "1000", gstPercent: "5" },
        { amount: "1000", gstPercent: "18" },
      ],
      freightAmount: "0",
      loadingCharges: "0",
      gstPercent: "18",
    });
    assert.equal(totals.subtotal, "2000.00");
    assert.equal(totals.taxBreakup.gstAmount, "230.00");
    assert.equal(totals.total, "2230.00");
    assert.equal(totals.taxBreakup.bySlab?.["5"], "50.00");
    assert.equal(totals.taxBreakup.bySlab?.["18"], "180.00");
  });
});
