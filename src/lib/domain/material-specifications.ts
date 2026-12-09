export const MATERIAL_SPEC_FIELDS = [
  { key: "grade", label: "Grade", unit: "" },
  { key: "thickness", label: "Thickness", unit: "mm" },
  { key: "width", label: "Width", unit: "mm" },
  { key: "length", label: "Length", unit: "mm" },
  { key: "diameter", label: "Diameter", unit: "mm" },
  { key: "weightPerPiece", label: "Weight per piece", unit: "kg" },
] as const;

export type MaterialSpecKey = (typeof MATERIAL_SPEC_FIELDS)[number]["key"];
export type MaterialSpecValues = Partial<Record<MaterialSpecKey, string | null | undefined>>;

export const TRADING_PRODUCT_TYPES = [
  { value: "coil", label: "Coil" },
  { value: "sheet", label: "Sheet" },
  { value: "rod", label: "Rod" },
  { value: "wire", label: "Wire" },
  { value: "other", label: "Other trading product" },
] as const;

export const MANUFACTURED_PRODUCT_TYPES = [
  { value: "laser_cut_farma", label: "Laser Cut Farma" },
  { value: "circle", label: "Circle" },
  {
    value: "semi_finished_utensils",
    label: "Semi-Finished Utensils",
    /** Catalog names that should resolve to this type (label match is also tried). */
    aliases: ["Semi Finish Utensils", "Semi Finished Utensils", "Semi-Finish Utensils"],
  },
  { value: "finished_utensils", label: "Finished Utensils" },
  { value: "farma", label: "Farma" },
  { value: "custom_farma", label: "Custom Farma" },
] as const;

function normalizeProductTypeName(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Resolve trading/manufactured product-type value from a catalog product name. */
export function resolveCatalogProductTypeValue(
  businessKind: "trading" | "manufactured",
  name: string,
  sku?: string | null,
): string {
  const options = businessKind === "trading" ? TRADING_PRODUCT_TYPES : MANUFACTURED_PRODUCT_TYPES;
  const normalizedName = normalizeProductTypeName(name);
  const byLabel = options.find((item) => normalizeProductTypeName(item.label) === normalizedName);
  if (byLabel) return byLabel.value;
  for (const item of options) {
    if ("aliases" in item && Array.isArray(item.aliases)) {
      if (item.aliases.some((alias) => normalizeProductTypeName(alias) === normalizedName)) {
        return item.value;
      }
    }
  }
  const skuUpper = (sku ?? "").trim().toUpperCase();
  if (businessKind === "manufactured") {
    if (skuUpper.includes("SEMI-FINISH") || skuUpper.includes("SEMI_FINISH")) {
      return "semi_finished_utensils";
    }
    if (skuUpper.includes("LASER") && skuUpper.includes("FARMA")) return "laser_cut_farma";
    if (skuUpper.includes("CIRCLE")) return "circle";
    if (skuUpper.includes("FARMA")) return "farma";
  }
  if (businessKind === "trading") {
    if (skuUpper.includes("COIL")) return "coil";
    if (skuUpper.includes("SHEET")) return "sheet";
    if (skuUpper.includes("ROD")) return "rod";
    if (skuUpper.includes("WIRE")) return "wire";
  }
  return "";
}

export const FINISH_OPTIONS = ["2B", "2D", "BA", "Hairline", "Mirror", "Matt", "Satin"] as const;
export const PVD_COLOUR_OPTIONS = ["Gold", "Rose Gold", "Black", "Champagne", "Copper", "Bronze"] as const;
export const GRADE_OPTIONS = ["SS 202", "SS 304", "SS 316", "Other"] as const;

export type ProductSpecificationKey =
  | "materialFamily"
  | "grade"
  | "finish"
  | "thickness"
  | "width"
  | "length"
  | "diameter"
  | "quantityPackDetails"
  | "coilReference"
  | "netWeightKg"
  | "breadth"
  | "sizeNote"
  | "decorativeSubtype"
  | "innerDiameter"
  | "outerDiameter"
  | "pvdColour"
  | "wireGauge"
  | "wireDiameterMm"
  | "cutLengthMm"
  | "finishOrCondition"
  | "productForm"
  | "cutProfile"
  | "cutProfileOther"
  | "cutProfileRemarks"
  | "designReference"
  | "bundleReference"
  | "shapeDesign"
  | "drawingReference"
  | "productionRemarks"
  | "height"
  | "capacityLitres"
  | "requiredDimensions"
  | "components"
  | "customizationNotes";

export type ProductSpecificationValues = Partial<Record<ProductSpecificationKey, string>>;

export const TRADING_SPEC_FIELDS: Record<string, { key: ProductSpecificationKey; label: string; unit?: string }[]> = {
  coil: [
    { key: "materialFamily", label: "Material family" },
    { key: "grade", label: "Grade" },
    { key: "finish", label: "Finish" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "width", label: "Width", unit: "mm" },
    { key: "sizeNote", label: "Size note" },
  ],
  sheet: [
    { key: "materialFamily", label: "Material family" },
    { key: "grade", label: "Grade" },
    { key: "finish", label: "Finish" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "width", label: "Width", unit: "mm" },
    { key: "length", label: "Length", unit: "mm" },
    { key: "decorativeSubtype", label: "Decorative subtype" },
  ],
  rod: [
    { key: "materialFamily", label: "Material family" },
    { key: "grade", label: "Grade" },
    { key: "diameter", label: "Diameter", unit: "mm" },
    { key: "length", label: "Length", unit: "mm" },
  ],
  wire: [
    { key: "materialFamily", label: "Material family" },
    { key: "productForm", label: "Product form" },
    { key: "grade", label: "Grade" },
    { key: "wireDiameterMm", label: "Wire diameter", unit: "mm" },
    { key: "finishOrCondition", label: "Finish / condition" },
    { key: "cutLengthMm", label: "Cut length", unit: "mm" },
  ],
  other: [
    { key: "materialFamily", label: "Material family" },
    { key: "grade", label: "Grade" },
    { key: "finish", label: "Finish" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "quantityPackDetails", label: "Quantity / pack details" },
  ],
};

export const MANUFACTURED_SPEC_FIELDS: Record<string, { key: ProductSpecificationKey; label: string; unit?: string }[]> = {
  laser_cut_farma: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "finish", label: "Finish" },
    { key: "cutProfile", label: "Cut profile" },
    { key: "cutProfileOther", label: "Other cut profile" },
    { key: "cutProfileRemarks", label: "Cut profile remarks" },
    { key: "requiredDimensions", label: "Required dimensions" },
    { key: "designReference", label: "Design reference" },
  ],
  circle: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "diameter", label: "Diameter", unit: "mm" },
    { key: "finish", label: "Finish" },
  ],
  semi_finished_utensils: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "diameter", label: "Diameter", unit: "mm" },
    { key: "height", label: "Height", unit: "mm" },
    { key: "capacityLitres", label: "Capacity", unit: "L" },
    { key: "finish", label: "Finish" },
  ],
  finished_utensils: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "diameter", label: "Diameter", unit: "mm" },
    { key: "height", label: "Height", unit: "mm" },
    { key: "capacityLitres", label: "Capacity", unit: "L" },
    { key: "finish", label: "Finish" },
  ],
  farma: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "finish", label: "Finish" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "length", label: "Length", unit: "mm" },
    { key: "breadth", label: "Breadth", unit: "mm" },
  ],
  custom_farma: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Grade" },
    { key: "finish", label: "Finish" },
    { key: "thickness", label: "Thickness", unit: "mm" },
    { key: "length", label: "Length", unit: "mm" },
    { key: "breadth", label: "Breadth", unit: "mm" },
  ],
  other: [
    { key: "materialFamily", label: "Raw material family" },
    { key: "grade", label: "Raw material grade" },
    { key: "thickness", label: "Material thickness", unit: "mm" },
    { key: "finish", label: "Finish" },
  ],
};

export function getSpecFieldsForProductType(businessKind: "trading" | "manufactured", productType: string): MaterialSpecKey[] {
  if (businessKind === "trading") {
    switch (productType) {
      case "coil":
        return ["grade", "thickness", "width", "weightPerPiece"];
      case "sheet":
      case "mirror_sheet":
      case "matt_sheet":
      case "pvd_sheet":
        return ["grade", "thickness", "width", "length"];
      case "rod":
        return ["grade", "diameter", "length"];
      case "wire":
        return ["grade", "diameter"];
      case "pcs":
        return ["grade", "thickness", "diameter", "length", "weightPerPiece"];
      default:
        return ["grade", "thickness"];
    }
  } else {
    switch (productType) {
      case "laser_cut_farma":
        return ["grade", "thickness", "width", "length", "weightPerPiece"];
      case "circle":
        return ["grade", "thickness", "diameter", "weightPerPiece"];
      case "semi_finished_utensils":
        return ["grade", "thickness", "diameter", "weightPerPiece"];
      case "finished_utensils":
      case "farma":
      case "custom_farma":
        return ["grade", "thickness", "length", "weightPerPiece"];
      default:
        return ["grade", "thickness"];
    }
  }
}

export function missingMaterialSpecifications(
  required: readonly string[],
  values: MaterialSpecValues,
) {
  const fields = new Map<string, string>(MATERIAL_SPEC_FIELDS.map((field) => [field.key, field.label]));
  return required
    .filter((key) => fields.has(key) && !values[key as MaterialSpecKey]?.trim())
    .map((key) => fields.get(key)!);
}
