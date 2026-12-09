import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLeadItemSizeColumn,
  quotationLinePresentation,
} from "@/modules/leads/quotations/line-description";

describe("buildLeadItemSizeColumn", () => {
  it("fills size from inch diameter as '17 inch'", () => {
    const size = buildLeadItemSizeColumn({
      specifications: {
        diameter: "431.8",
        diameterInch: "17",
        diameterInputUnit: "inch",
      },
    });
    assert.equal(size, "17 inch");
  });

  it("normalizes stored inch-mark size like 8\" to '8 inch'", () => {
    const size = buildLeadItemSizeColumn(
      { specifications: {} },
      '8"',
    );
    assert.equal(size, "8 inch");
  });

  it("falls back to mm diameter when inch meta is absent", () => {
    const size = buildLeadItemSizeColumn({
      specifications: { diameter: "50" },
    });
    assert.equal(size, "50 mm");
  });
});

describe("quotationLinePresentation", () => {
  it("still builds title and size for PDF without requiring stored size", () => {
    const line = quotationLinePresentation({
      description: "Circle - DD - 2B - 0.9 mm — Grade DD · Ø 17\" → 431.8 mm",
      grade: "DD",
      size: null,
      leadItem: {
        itemDescription: "Circle - DD - 2B - 0.9 mm",
        specifications: {
          diameter: "431.8",
          diameterInch: "17",
          diameterInputUnit: "inch",
          grade: "DD",
          finish: "2B",
        },
        mfgGrade: "DD",
        parentProduct: { name: "Circle - DD - 2B - 0.9 mm", sku: "CIRCLE-V0EA8CC" },
      },
    });
    assert.equal(line.size, "17 inch");
    assert.match(line.title, /Circle/i);
    assert.ok(line.spec.includes("Grade DD"));
  });
});
