"use client";

import { formatShortInputDate } from "@/lib/format";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Upload, X, FileText, Loader2 } from "lucide-react";
import { CreatableSpecSelect } from "@/components/ui/creatable-spec-select";
import { ContactPersonSearchSelect } from "@/components/leads/contact-person-search-select";
import { CustomerPastOrders } from "@/components/leads/customer-past-orders";
import {
  LeadDraftRecoveryBanner,
  type LeadDraftSummary,
} from "@/components/leads/lead-draft-recovery-banner";
import {
  draftSaveStatusLabel,
  useLeadDraftAutosave,
} from "@/components/leads/use-lead-draft-autosave";
import { RequiredAsterisk } from "@/components/required-asterisk";
import { formatRatePerUom, formatUomLabel } from "@/lib/domain/uom";
import { LeadThicknessField } from "@/components/leads/lead-thickness-field";
import { LeadWidthField } from "@/components/leads/lead-width-field";
import {
  LeadDimensionMmField,
  type LeadDimensionSpecKey,
} from "@/components/leads/lead-dimension-mm-field";
import { LeadDimensionsUnitField } from "@/components/leads/lead-dimensions-unit-field";
import { isInchConvertibleSpecKey } from "@/lib/domain/dimension-units";
import { AlertCallout } from "@/components/alert-callout";
import { toast } from "@/components/toast";
import {
  resolveProductFieldConfig,
  visibleProductFields,
  missingRequiredSpecFields,
  invalidNumericSpecFields,
  resolveExactPricedVariant,
  isProductComingSoon,
  isAllowedDesignFile,
  DESIGN_FILE_ACCEPT,
  DESIGN_FILE_FORMAT_HINT,
  DESIGN_FILE_MAX_COUNT,
  RATE_AMBIGUOUS_MESSAGE,
  RATE_CONFLICT_CODE,
  STALE_SPECIFICATION_CODE,
  activePricingMatchKeys,
  buildNormalizedPricingFingerprint,
  specFieldLabel,
} from "@/lib/domain/product-spec-fields";
import { normalizeProductGst } from "@/lib/domain/gst";
import { normalizeUom, quantityInRateUom } from "@/lib/domain/uom";
import {
  useFieldArray,
  useForm,
  useWatch,
  type UseFormRegister,
  type UseFormSetValue,
  type Control,
} from "react-hook-form";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import { deriveLeadOrderTypeFromBusinessCategories, LEAD_GRADE_OPTIONS } from "@/modules/leads/order-type";
import {
  calculateLeadItemWeightKg,
  formatPerPieceWeightLabel,
  requiresDimensionsForPieceWeight,
} from "@/modules/leads/estimate-item-weight";
import { LaserCutCostingPanel } from "@/components/leads/laser-cut-costing-panel";
import {
  extractLaserCostingFromSpecs,
  LASER_COSTING_SPEC_KEY,
  mergeLaserCostingIntoSpecs,
  stripLaserCostingFromSpecs,
  type LaserCostingPersistedState,
} from "@/lib/domain/laser-cut-costing";
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  leadPriorityLabel,
  leadSourceLabel,
} from "@/modules/leads/status";
import {
  DEFAULT_QUOTE_VALIDITY_HOURS,
  parseValidityHoursInput,
  validUntilIsoFromHours,
} from "@/modules/leads/quotations/validity-hours";

/** Re-enable when manufacturing & commercial fields should show on lead create. */
const SHOW_LEAD_ITEM_MFG_COMMERCIAL = false;

const CUSTOMER_INPUT_SPEC_KEYS = new Set([
  "pvdColour",
  "dimensions",
  "requiredDimensions",
  "drawingReference",
  "designReference",
  "cutProfile",
  "wireGauge",
  "wireDiameterMm",
  "cutLengthMm",
  "finishOrCondition",
  "capacityLitres",
  "materialGrade",
  "thickness",
  "width",
  "length",
  "diameter",
  "finish",
  "packing",
]);
const NUMERIC_SPEC_KEYS = new Set([
  "thickness",
  "width",
  "length",
  "diameter",
  "weightPerPiece",
  "netWeightKg",
  "innerDiameter",
  "outerDiameter",
  "wireGauge",
  "height",
  "capacityLitres",
  "innerDiameterMm",
  "outerDiameterMm",
  "wireDiameterMm",
  "cutLengthMm",
]);
const CONFIGURABLE_SPEC_VALUE =
  /^(confirm|configure|customer specified|customer supplied|customer drawing|optional\b|per approved)/i;
const EMPTY_SPECIFICATIONS: Record<string, string> = {};

function isCustomerInputSpecification(key: string, value: unknown) {
  return (
    CUSTOMER_INPUT_SPEC_KEYS.has(key) &&
    typeof value === "string" &&
    CONFIGURABLE_SPEC_VALUE.test(value.trim())
  );
}

type LeadItemValues = {
  categoryId: string;
  productId: string;
  parentProductId: string;
  productVariantId: string;
  specifications: Record<string, string>;
  /** Laser Cut Farma costing — persisted under specifications._laserCosting on save. */
  laserCosting: LaserCostingPersistedState | null;
  size: string;
  quantity: string;
  uom: string;
  /** Catalog list rate for the matched variant (₹ per price UOM). */
  unitPrice: string;
  description: string;
  remarks: string;
  mfgGrade: string;
  gaugeThicknessMm: string;
  weightPerPieceGrams: string;
  finish: string;
  sizeOrCapacity: string;
  packing: string;
  logoRequired: boolean;
  artworkUrl: string;
  pricingBasis: "" | "PER_KG" | "PER_PIECE";
  requiredDeliveryDate: string;
  promisedDeliveryDate: string;
};

type FormValues = {
  queryDate: string;
  queryTime: string;
  contactPerson: string;
  contactDesignation: string;
  phone: string;
  email: string;
  address: string;
  companyName: string;
  gstin: string;
  customerId: string;
  source: (typeof LEAD_SOURCES)[number];
  priority: (typeof LEAD_PRIORITIES)[number];
  assigneeId: string;
  notes: string;
  items: LeadItemValues[];
  attendedById: string;
  result: "PENDING" | "SUCCESS" | "FAILURE";
  resultReason: string;
  officeRemarks: string;
  customerType: "CASH" | "CREDIT";
  advancePayment: string;
};

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function todayStamp() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function nowTime() {
  const now = new Date();
  return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function emptyItem(uom: string): LeadItemValues {
  return {
    categoryId: "",
    productId: "",
    parentProductId: "",
    productVariantId: "",
    specifications: {},
    laserCosting: null,
    size: "",
    quantity: "1",
    uom,
    unitPrice: "",
    description: "",
    remarks: "",
    mfgGrade: "",
    gaugeThicknessMm: "",
    weightPerPieceGrams: "",
    finish: "",
    sizeOrCapacity: "",
    packing: "",
    logoRequired: false,
    artworkUrl: "",
    pricingBasis: "",
    requiredDeliveryDate: "",
    promisedDeliveryDate: "",
  };
}

function splitSpecsAndLaserCosting(raw: unknown): {
  specifications: Record<string, string>;
  laserCosting: LaserCostingPersistedState | null;
} {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { specifications: {}, laserCosting: null };
  }
  const record = raw as Record<string, unknown>;
  const laserCosting = extractLaserCostingFromSpecs(record);
  const stripped = stripLaserCostingFromSpecs(record);
  const specifications: Record<string, string> = {};
  for (const [key, value] of Object.entries(stripped)) {
    if (value == null || typeof value === "object") continue;
    specifications[key] = String(value);
  }
  return { specifications, laserCosting };
}

function normalizeDraftSnapshot(
  snapshot: Partial<FormValues> | null | undefined,
  defaultUom: string,
): Partial<FormValues> {
  if (!snapshot || typeof snapshot !== "object") return {};
  const items = Array.isArray(snapshot.items)
    ? snapshot.items.map((line) => {
        const split =
          line && typeof line === "object"
            ? splitSpecsAndLaserCosting(
                (line as LeadItemValues).laserCosting
                  ? {
                      ...((line as LeadItemValues).specifications ?? {}),
                      [LASER_COSTING_SPEC_KEY]: (line as LeadItemValues).laserCosting,
                    }
                  : (line as { specifications?: unknown }).specifications,
              )
            : { specifications: {}, laserCosting: null };
        return {
          ...emptyItem(defaultUom),
          ...(line && typeof line === "object" ? line : {}),
          specifications: split.specifications,
          laserCosting:
            (line && typeof line === "object" && (line as LeadItemValues).laserCosting) ||
            split.laserCosting,
        };
      })
    : undefined;
  return {
    ...snapshot,
    ...(items?.length ? { items } : {}),
  };
}

function formatInr(value: number) {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  return `₹${rounded.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

type LineAmountResult =
  | { amount: number; basis: "quantity" | "weight"; missing?: undefined }
  | { amount?: undefined; basis?: undefined; missing: string };

/**
 * Line taxable amount — driven by independent price basis (kg / pcs):
 * - PER_PIECE → qty × per-pcs rate
 * - PER_KG → estimated weight × rate (fallback: qty in rate UOM)
 */
function leadLineAmount(
  unitPrice: string,
  quantity: string,
  demandUom: string,
  rateUom: string,
  estimatedWeightKg: string,
  pricingBasis?: "" | "PER_KG" | "PER_PIECE",
): LineAmountResult | null {
  const rate = Number(unitPrice);
  if (!Number.isFinite(rate) || rate <= 0) return null;

  const demand = normalizeUom(demandUom || "");
  const basis =
    pricingBasis === "PER_KG" || pricingBasis === "PER_PIECE"
      ? pricingBasis
      : demand === "PCS"
        ? "PER_PIECE"
        : "PER_KG";

  if (basis === "PER_PIECE") {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return null;
    return { amount: qty * rate, basis: "quantity" };
  }

  const weight = Number(estimatedWeightKg);
  if (Number.isFinite(weight) && weight > 0) {
    return { amount: weight * rate, basis: "weight" };
  }
  const rateQuantity = quantityInRateUom(
    quantity,
    demandUom,
    rateUom || demandUom,
    estimatedWeightKg,
  );
  if (rateQuantity == null) {
    return {
      missing:
        "Estimated weight is required for ₹/kg amount (weight × rate + GST). Complete dimensions or enter weight.",
    };
  }
  return { amount: rateQuantity * rate, basis: "quantity" };
}

function LeadField({
  label,
  required,
  detail,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  detail?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-medium text-muted">
        {label}
        {required ? <RequiredAsterisk /> : null}
        {detail ? <span className="ml-1 text-xs font-normal text-muted/80">({detail})</span> : null}
      </span>
      {children}
    </label>
  );
}

function SectionCard({
  step,
  title,
  detail,
  children,
}: {
  step: number;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <header className="mb-5 flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-info text-sm font-semibold text-white">
          {step}
        </span>
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          <p className="text-sm text-muted">{detail}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

type UploadedDesignFile = {
  id: string;
  originalName: string;
  sizeBytes: number;
  mimeType: string;
  url: string;
};

function isPreviewableDesignImage(file: UploadedDesignFile) {
  const mime = (file.mimeType || "").toLowerCase();
  if (mime.startsWith("image/") && !mime.includes("vnd.dxf") && !mime.includes("x-dwg")) {
    return true;
  }
  const name = file.originalName.toLowerCase();
  return /\.(png|jpe?g|webp|gif)$/i.test(name);
}

function DesignFilesField({
  files,
  onChange,
  disabled,
}: {
  files: UploadedDesignFile[];
  onChange: (files: UploadedDesignFile[]) => void;
  disabled?: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<string[]>([]);

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = event.target.files;
    if (!fileList || fileList.length === 0) return;
    const selected = Array.from(fileList);
    if (files.length + selected.length > DESIGN_FILE_MAX_COUNT) {
      toast.error(`You can attach up to ${DESIGN_FILE_MAX_COUNT} design files.`);
      event.target.value = "";
      return;
    }
    for (const f of selected) {
      if (!isAllowedDesignFile({ name: f.name, type: f.type, size: f.size })) {
        toast.error(
          `"${f.name}" is not supported. Upload ${DESIGN_FILE_FORMAT_HINT} up to 10MB.`,
        );
        return;
      }
    }
    setUploading(true);
    try {
      const formData = new FormData();
      selected.forEach((f) => formData.append("files", f));
      const response = await fetch("/api/v1/leads/design-files", {
        method: "POST",
        body: formData,
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data?.files)) {
        throw new Error(data.error?.message || "Failed to upload design file");
      }
      const newFiles = [...files, ...(data.data?.files ?? [])];
      onChange(newFiles);
      toast.success("Design file uploaded successfully");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const removeFile = async (id: string) => {
    setRemovingId(id);
    try {
      const response = await fetch(`/api/v1/leads/design-files?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || "Failed to remove design file");
      onChange(files.filter((f) => f.id !== id));
      setBrokenPreviewIds((prev) => prev.filter((item) => item !== id));
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove design file");
    } finally {
      setRemovingId(null);
    }
  };

  const canAddMore = files.length < DESIGN_FILE_MAX_COUNT;

  return (
    <div className="space-y-3">
      {files.length === 0 ? (
        <label
          className={`flex min-h-[160px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-[12px] border border-dashed border-border bg-muted/20 px-4 py-8 text-center transition hover:border-info hover:bg-info/5 ${
            disabled || uploading ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          {uploading ? (
            <Loader2 className="h-6 w-6 animate-spin text-info" />
          ) : (
            <Upload className="h-6 w-6 text-muted" />
          )}
          <span className="text-sm font-medium text-foreground">
            {uploading ? "Uploading…" : "Upload drawing"}
          </span>
          <span className="text-[11px] text-muted">{DESIGN_FILE_FORMAT_HINT}</span>
          <input
            type="file"
            className="hidden"
            multiple
            accept={DESIGN_FILE_ACCEPT}
            onChange={handleUpload}
            disabled={disabled || uploading}
          />
        </label>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3">
            {files.map((file) => {
              const showImage =
                isPreviewableDesignImage(file) && !brokenPreviewIds.includes(file.id);
              return (
                <div
                  key={file.id}
                  className="overflow-hidden rounded-[12px] border border-border bg-card"
                >
                  {showImage ? (
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block bg-[#f4f4f5]"
                      title="Open full image"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={file.url}
                        alt={file.originalName}
                        className="mx-auto max-h-[480px] w-full object-contain"
                        onError={() =>
                          setBrokenPreviewIds((prev) =>
                            prev.includes(file.id) ? prev : [...prev, file.id],
                          )
                        }
                      />
                    </a>
                  ) : (
                    <div className="flex min-h-[120px] items-center justify-center gap-2 bg-muted/20 px-4 py-8 text-sm text-muted">
                      <FileText className="h-5 w-5" />
                      <span className="truncate">{file.originalName}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 px-3 py-2">
                    <p className="min-w-0 truncate text-xs text-muted" title={file.originalName}>
                      {file.originalName}
                      <span className="ml-2 tabular-nums">
                        {(file.sizeBytes / 1024).toFixed(0)} KB
                      </span>
                    </p>
                    <button
                      type="button"
                      onClick={() => void removeFile(file.id)}
                      disabled={removingId === file.id || disabled}
                      className="shrink-0 text-xs font-medium text-danger hover:underline"
                    >
                      {removingId === file.id ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {canAddMore ? (
            <label
              className={`inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-info hover:underline ${
                disabled || uploading ? "opacity-50 pointer-events-none" : ""
              }`}
            >
              {uploading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {uploading ? "Uploading…" : "Add another drawing"}
              <input
                type="file"
                className="hidden"
                multiple
                accept={DESIGN_FILE_ACCEPT}
                onChange={handleUpload}
                disabled={disabled || uploading}
              />
            </label>
          ) : null}
        </div>
      )}
    </div>
  );
}

type LeadCatalogProduct = {
  id: string;
  name: string;
  sku: string;
  categoryId: string;
  categoryName: string;
  /** Catalog GST slab ("5" | "18"). */
  gstPercent?: string;
  variants: {
    id: string;
    materialMasterId: string;
    sku: string;
    displayName: string;
    uom: string;
    sellingPrice?: string;
    specs: Record<string, unknown>;
  }[];
};

function isPositiveQuantity(raw: string | undefined) {
  const trimmed = (raw ?? "").trim();
  return /^\d+(\.\d{1,3})?$/.test(trimmed) && Number(trimmed) > 0;
}

/** Whether one product line has everything needed to create / append. */
function isLeadItemLineReady(
  line: LeadItemValues,
  products: LeadCatalogProduct[],
  options?: { requirePrice?: boolean },
) {
  if (!line.parentProductId?.trim()) return false;
  if (!isPositiveQuantity(line.quantity)) return false;
  if (!line.uom?.trim()) return false;

  const product = products.find((row) => row.id === line.parentProductId);
  if (!product || isProductComingSoon(product)) return false;

  const specs = line.specifications ?? EMPTY_SPECIFICATIONS;
  const config = resolveProductFieldConfig(product);
  if (config) {
    if (missingRequiredSpecFields(config, specs).length > 0) return false;
    if (invalidNumericSpecFields(config, specs).length > 0) return false;
  } else if (product.variants.length > 0 && !line.productVariantId?.trim()) {
    return false;
  }

  if (
    requiresDimensionsForPieceWeight(config?.id ?? null) &&
    normalizeUom(line.uom) === "PCS"
  ) {
    const weight = calculateLeadItemWeightKg({
      configId: config?.id ?? null,
      uom: line.uom,
      quantity: line.quantity.trim(),
      specs,
    });
    if (weight.status !== "calculated") return false;
  }

  if (options?.requirePrice) {
    const price = line.unitPrice?.trim() ?? "";
    if (!price || !(Number(price) > 0)) return false;
  }

  return true;
}

type LeadCreateReadyOptions = {
  requirePrice?: boolean;
  /** Append-only flow skips customer header fields. */
  appendMode?: boolean;
};

function isLeadCreateFormReady(
  values: FormValues,
  products: LeadCatalogProduct[],
  options?: LeadCreateReadyOptions,
) {
  if (!options?.appendMode) {
    if ((values.contactPerson?.trim() ?? "").length < 2) return false;
    if (!values.customerType) return false;
    if (!values.source) return false;
    if (values.result === "FAILURE" && !(values.resultReason?.trim())) return false;
  }

  const productLines = values.items.filter((line) => line.parentProductId?.trim());
  if (!productLines.length) return false;
  return productLines.every((line) =>
    isLeadItemLineReady(line, products, { requirePrice: options?.requirePrice }),
  );
}

type RateEditorState = {
  mode: "create" | "set_price";
  fingerprint: string;
  specs: Record<string, string>;
  unitRate: string;
  conflictExistingRate?: string;
  saving: boolean;
  error?: string;
};

function LeadItemFields({
  index,
  register,
  control,
  setValue,
  canRemove,
  onRemove,
  products,
  canManageProducts,
  onCatalogVariantApplied,
  unitPriceRequired = false,
}: {
  index: number;
  register: UseFormRegister<FormValues>;
  control: Control<FormValues>;
  setValue: UseFormSetValue<FormValues>;
  canRemove: boolean;
  onRemove: () => void;
  products: LeadCatalogProduct[];
  canManageProducts: boolean;
  onCatalogVariantApplied: (
    productId: string,
    variant: LeadCatalogProduct["variants"][number],
    masters?: { grade?: { id: string; name: string }; finish?: { id: string; name: string } },
  ) => void;
  /** When Result = Success, unit price is mandatory for quotation / sales order. */
  unitPriceRequired?: boolean;
}) {
  const categoryId = useWatch({ control, name: `items.${index}.categoryId` });
  const parentProductId = useWatch({
    control,
    name: `items.${index}.parentProductId`,
  });
  const selectedVariantId = useWatch({
    control,
    name: `items.${index}.productVariantId`,
  });
  const selectedSpecs =
    (useWatch({ control, name: `items.${index}.specifications` }) as Record<string, string> | undefined) ??
    EMPTY_SPECIFICATIONS;
  const laserCosting = useWatch({
    control,
    name: `items.${index}.laserCosting`,
  }) as LaserCostingPersistedState | null | undefined;
  const uom = useWatch({ control, name: `items.${index}.uom` });
  const quantity = useWatch({ control, name: `items.${index}.quantity` }) ?? "";
  const unitPrice = useWatch({ control, name: `items.${index}.unitPrice` }) ?? "";
  const pricingBasis =
    (useWatch({ control, name: `items.${index}.pricingBasis` }) as
      | ""
      | "PER_KG"
      | "PER_PIECE"
      | undefined) ?? "";
  const mfgGrade = useWatch({ control, name: `items.${index}.mfgGrade` }) ?? "";
  const itemRequiredDeliveryDate =
    useWatch({ control, name: `items.${index}.requiredDeliveryDate` }) ?? "";
  const itemPromisedDeliveryDate =
    useWatch({ control, name: `items.${index}.promisedDeliveryDate` }) ?? "";
  const isItemPromisedLate = Boolean(
    itemRequiredDeliveryDate &&
      itemPromisedDeliveryDate &&
      itemPromisedDeliveryDate > itemRequiredDeliveryDate,
  );
  const [allowedUoms, setAllowedUoms] = useState<
    { id: string; symbol: string; name: string; isDefault: boolean }[]
  >([]);
  const [uomsLoading, setUomsLoading] = useState(false);
  const [rateEditor, setRateEditor] = useState<RateEditorState | null>(null);

  const selectedParent = products.find(
    (product) => product.id === parentProductId,
  );

  // Keep business category in sync from the selected product (Trading / Manufacturing).
  useEffect(() => {
    const nextCategoryId = selectedParent?.categoryId ?? "";
    if ((categoryId || "") !== nextCategoryId) {
      setValue(`items.${index}.categoryId`, nextCategoryId);
    }
  }, [categoryId, index, selectedParent?.categoryId, setValue]);
  const variants = selectedParent?.variants ?? [];
  const config = resolveProductFieldConfig(selectedParent);

  // Config-driven fields and validations
  const fields = config ? visibleProductFields(config, selectedSpecs) : [];
  const missingRequired = config
    ? missingRequiredSpecFields(config, selectedSpecs)
    : [];
  const invalidNumeric = config
    ? invalidNumericSpecFields(config, selectedSpecs)
    : [];
  const isSpecComplete = Boolean(
    selectedParent &&
      (config
        ? missingRequired.length === 0 && invalidNumeric.length === 0
        : selectedVariantId),
  );

  const weightCalculation = useMemo(() => {
    return calculateLeadItemWeightKg({
        configId: config?.id ?? null,
        uom: uom || "",
        quantity: quantity || "1",
        specs: selectedSpecs,
      });
  }, [config?.id, uom, quantity, selectedSpecs]);
  const autoEstimatedWeight =
    weightCalculation.status === "calculated" ? weightCalculation.totalWeightKg : "";
  const perPieceWeightLabel =
    weightCalculation.status === "calculated" && normalizeUom(uom || "") === "PCS"
      ? formatPerPieceWeightLabel(weightCalculation.unitWeightKg)
      : null;

  // Fallback for unconfigured products
  const hiddenKeys = new Set([
    "categoryId",
    "categoryName",
    "productId",
    "productName",
    "productSku",
    "productVariantId",
    "variantDisplayName",
  ]);
  const specOrder = ["grade", "finish", "thickness", "width", "length", "diameter"];
  const fallbackSpecKeys = [
    ...new Set(
      variants.flatMap((variant) =>
        Object.entries(variant.specs)
          .filter(
            ([key, value]) =>
              !hiddenKeys.has(key) &&
              value !== null &&
              value !== undefined &&
              value !== "",
          )
          .map(([key]) => key),
      ),
    ),
  ].sort((a, b) => {
    const ai = specOrder.indexOf(a);
    const bi = specOrder.indexOf(b);
    if (ai >= 0 || bi >= 0) return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    return a.localeCompare(b);
  });
  const fallbackCustomerInputKeys = new Set(
    fallbackSpecKeys.filter((key) => {
      const values = variants
        .map((variant) => variant.specs[key])
        .filter((value) => value !== null && value !== undefined && value !== "");
      return values.length > 0 && values.every((value) => isCustomerInputSpecification(key, value));
    }),
  );
  const fallbackSelectorKeys = fallbackSpecKeys.filter((key) => !fallbackCustomerInputKeys.has(key));
  const fallbackSelectedVariant = variants.find((variant) => variant.id === selectedVariantId);
  const fallbackCustomerInputFields = fallbackSelectedVariant
    ? Object.entries(fallbackSelectedVariant.specs).filter(
        ([key, value]) =>
          fallbackCustomerInputKeys.has(key) && isCustomerInputSpecification(key, value),
      )
    : [];

  const specLabel = (key: string) =>
    ({
      grade: "Grade",
      finish: "Finish",
      thickness: "Thickness",
      width: "Width",
      length: "Length",
      diameter: "Diameter",
      wireDiameterMm: "Wire diameter",
      cutLengthMm: "Cut length",
      innerDiameterMm: "Inner diameter",
      outerDiameterMm: "Outer diameter",
      finishOrCondition: "Finish / condition",
      drawingReference: "Drawing reference",
      designReference: "Design reference",
      dimensions: "Required dimensions",
      capacityLitres: "Capacity",
      materialGrade: "Material grade",
      pvdColour: "PVD colour",
      packing: "Packing",
      cutProfile: "Cut Profile",
      cutProfileOther: "Other Cut Profile",
      decorativeSubtype: "Decorative Subtype",
      sizeNote: "Size Note",
      breadth: "Breadth",
    })[key] ??
    key
      .replaceAll(/([A-Z])/g, " $1")
      .replace(/^./, (letter) => letter.toUpperCase());

  const specUnit = (key: string) =>
    ({
      thickness: "mm",
      width: "mm",
      length: "mm",
      breadth: "mm",
      diameter: "mm",
      sizeMm: "mm",
      wireDiameterMm: "mm",
      cutLengthMm: "mm",
      innerDiameterMm: "mm",
      outerDiameterMm: "mm",
      capacityLitres: "L",
      weightPerPiece: "kg",
    })[key] ?? "";

  const optionsFor = (key: string) => {
    const fromVariants = variants
      .map((variant) => variant.specs[key])
      .filter(
        (value) =>
          value !== null &&
          value !== undefined &&
          value !== "" &&
          !isCustomerInputSpecification(key, value),
      )
      .map(String);
    const staticDefaults =
      key === "crossSection" ? ["round", "square"] : [];
    return [...new Set([...staticDefaults, ...fromVariants])].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  };

  useEffect(() => {
    if (!parentProductId) {
      setAllowedUoms([]);
      return;
    }
    let cancelled = false;
    setUomsLoading(true);
    void (async () => {
      try {
        const res = await fetch(`/api/v1/products/${parentProductId}/uoms`);
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setAllowedUoms([]);
          return;
        }
        const allowed = (json?.data?.allowed ?? []) as {
          id: string;
          symbol: string;
          name: string;
          isDefault: boolean;
        }[];
        setAllowedUoms(allowed);
        const current = (uom || "").trim().toUpperCase();
        const stillValid = allowed.some((row) => row.symbol.toUpperCase() === current);
        if (!stillValid) {
          const defaultUom =
            (json?.data?.defaultUom as { symbol?: string } | null)?.symbol ||
            allowed.find((row) => row.isDefault)?.symbol ||
            allowed[0]?.symbol ||
            "";
          setValue(`items.${index}.uom`, defaultUom);
        }
      } finally {
        if (!cancelled) setUomsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Intentionally depend on parent product only; UOM reset runs when options load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parentProductId, index, setValue]);

  const syncVariantAndUom = (newSpecs: Record<string, string>) => {
    if (!config) return;
    const resolved = resolveExactPricedVariant(variants, newSpecs, config);
    const currentPrice = (unitPrice || "").trim();

    if (resolved.status === "incomplete") {
      setValue(`items.${index}.productVariantId`, "");
      setValue(`items.${index}.productId`, "");
      // Keep any manually entered lead price while specs are still incomplete.
      return;
    }

    if (resolved.status === "exact" && resolved.variant) {
      const best = resolved.variant;
      const catalogPrice = best.sellingPrice?.trim() || "";
      const variantChanged = selectedVariantId !== best.id;
      setValue(`items.${index}.productVariantId`, best.id);
      setValue(`items.${index}.productId`, best.materialMasterId);
      // Prefill from catalog only when empty or the matched variant changed — never wipe a lead edit.
      if (!currentPrice || variantChanged) {
        setValue(`items.${index}.unitPrice`, catalogPrice);
      }
      if (!uom && allowedUoms.length) {
        const defaultUom =
          allowedUoms.find((row) => row.isDefault)?.symbol || allowedUoms[0]?.symbol || "";
        if (defaultUom) setValue(`items.${index}.uom`, defaultUom);
      }
      return;
    }

    // none | ambiguous — keep entered specs and lead price; clear stale catalog IDs only
    setValue(`items.${index}.productVariantId`, "");
    setValue(`items.${index}.productId`, "");
  };

  const handleSpecChange = (key: string, value: string) => {
    const nextSpecs = { ...selectedSpecs };
    if (value) {
      nextSpecs[key] = value;
    } else {
      delete nextSpecs[key];
    }

    // Sheet: If finish changed and is not decorative, clear decorativeSubtype
    if (config?.id === "sheet" && key === "finish") {
      if (!/pvd|mirror|matt/i.test(value)) {
        delete nextSpecs.decorativeSubtype;
      }
    }

    // Wire: If productForm changed and is not cut piece, clear cutLengthMm
    if (config?.id === "wire" && key === "productForm") {
      if (!/cut/i.test(value)) {
        delete nextSpecs.cutLengthMm;
      }
    }

    // Wire: round vs square cross-section uses different size fields
    if (config?.id === "wire" && key === "crossSection") {
      if (/square|rect/i.test(value)) {
        delete nextSpecs.wireDiameterMm;
        delete nextSpecs.wireDiameterMmInputUnit;
        delete nextSpecs.wireDiameterMmInch;
        delete nextSpecs.wireDiameterMmConvertedMm;
      } else {
        delete nextSpecs.sizeMm;
        delete nextSpecs.breadth;
      }
    }

    setValue(`items.${index}.specifications`, nextSpecs);
    syncVariantAndUom(nextSpecs);
  };

  const handleFilesChange = (uploadedFiles: UploadedDesignFile[]) => {
    const nextSpecs = {
      ...selectedSpecs,
      designFiles: uploadedFiles as unknown as string,
      designFileIds: uploadedFiles.map((f) => f.id) as unknown as string,
    };
    setValue(`items.${index}.specifications`, nextSpecs as Record<string, string>);
  };

  const setFallbackSpec = (key: string, value: string) => {
    const values = { ...selectedSpecs };
    const keyIndex = fallbackSelectorKeys.indexOf(key);
    for (const laterKey of fallbackSelectorKeys.slice(keyIndex + 1))
      delete values[laterKey];
    if (value) values[key] = value;
    else delete values[key];
    const resolved = resolveExactPricedVariant(variants, values, null);
    const exact = resolved.status === "exact" ? resolved.variant : undefined;
    const currentPrice = (unitPrice || "").trim();
    const variantChanged = Boolean(exact && selectedVariantId !== exact.id);
    setValue(`items.${index}.specifications`, values);
    setValue(`items.${index}.productVariantId`, exact?.id ?? "");
    setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
    if (!currentPrice || variantChanged) {
      setValue(`items.${index}.unitPrice`, exact?.sellingPrice?.trim() || "");
    }
    if (exact && allowedUoms.length) {
      const current = (uom || "").trim().toUpperCase();
      if (!allowedUoms.some((row) => row.symbol.toUpperCase() === current)) {
        setValue(
          `items.${index}.uom`,
          allowedUoms.find((row) => row.isDefault)?.symbol || allowedUoms[0]?.symbol || "",
        );
      }
    }
  };

  function applyMatchedVariant(
    exact: { id: string; materialMasterId: string; sellingPrice?: string } | undefined,
  ) {
    const currentPrice = (unitPrice || "").trim();
    const variantChanged = Boolean(exact && selectedVariantId !== exact.id);
    setValue(`items.${index}.productVariantId`, exact?.id ?? "");
    setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
    if (!currentPrice || variantChanged) {
      setValue(`items.${index}.unitPrice`, exact?.sellingPrice?.trim() || "");
    }
  }

  const pricedResolution = config
    ? resolveExactPricedVariant(variants, selectedSpecs, config)
    : selectedVariantId
      ? ({ status: "exact" as const, matches: [], variant: variants.find((v) => v.id === selectedVariantId) })
      : ({ status: "incomplete" as const, matches: [] as typeof variants });
  const ratePending =
    isSpecComplete &&
    (pricedResolution.status === "none" ||
      pricedResolution.status === "ambiguous" ||
      (pricedResolution.status === "exact" &&
        !(pricedResolution.variant?.sellingPrice ?? unitPrice)?.toString().trim()));

  return (
    <div className="rounded-xl border border-border p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-medium">Item {index + 1}</p>
        {canRemove ? (
          <button
            type="button"
            className="text-sm font-medium text-danger hover:underline"
            onClick={onRemove}
          >
            Remove
          </button>
        ) : null}
      </div>
      <div className="grid gap-4 md:grid-cols-4">
        <LeadField label="Material / product" required>
          <select
            className={fieldClass}
            {...register(`items.${index}.parentProductId`, {
              onChange: (event) => {
                setValue(`items.${index}.productVariantId`, "");
                setValue(`items.${index}.productId`, "");
                setValue(`items.${index}.specifications`, {});
                setValue(`items.${index}.laserCosting`, null);
                setValue(`items.${index}.uom`, "");
                setValue(`items.${index}.unitPrice`, "");
                const parent = products.find(
                  (product) => product.id === event.target.value,
                );
                setValue(`items.${index}.categoryId`, parent?.categoryId ?? "");
                if (parent?.variants.length === 1 && !config) {
                  const variant = parent.variants[0];
                  setValue(`items.${index}.productVariantId`, variant.id);
                  setValue(
                    `items.${index}.productId`,
                    variant.materialMasterId,
                  );
                  setValue(`items.${index}.unitPrice`, variant.sellingPrice?.trim() || "");
                  setValue(
                    `items.${index}.specifications`,
                    Object.fromEntries(
                      Object.entries(variant.specs)
                        .filter(
                          ([key, value]) =>
                            value != null &&
                            typeof value !== "object" &&
                            !isCustomerInputSpecification(key, value),
                        )
                        .map(([key, value]) => [key, String(value)]),
                    ),
                  );
                }
              },
            })}
          >
            <option value="">Select</option>
            {products.map((product) => {
              const comingSoon = isProductComingSoon(product);
              return (
                <option
                  key={product.id}
                  value={product.id}
                  disabled={comingSoon}
                >
                  {product.name}
                  {comingSoon ? " (Coming soon)" : ""}
                </option>
              );
            })}
            {!products.length ? (
              <option value="" disabled>
                No matching products
              </option>
            ) : null}
          </select>
          {selectedParent && !variants.length ? (
            <p className="mt-1 text-xs text-muted">
              No catalog variants yet for this product. Enter the full specification and unit price
              below — needed if you later send quotation or create a sales order.
            </p>
          ) : null}
        </LeadField>

        {config ? (
          fields.map((field) => {
            const unit = field.unit || specUnit(field.key);
            const labelWithUnit = unit ? `${field.label} (${unit})` : field.label;

            if (field.type === "select" && field.key === "thickness") {
              return (
                <LeadField key={field.key} label={field.label}>
                  <LeadThicknessField
                    specs={selectedSpecs}
                    options={optionsFor("thickness")}
                    widthOptions={optionsFor("width")}
                    disabled={!selectedParent}
                    canManageProducts={canManageProducts}
                    categoryId={categoryId}
                    parentProductId={parentProductId}
                    datalistId={`lead-swg-${index}`}
                    onGaugeThicknessMm={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      syncVariantAndUom(next);
                    }}
                  />
                </LeadField>
              );
            }

            if (field.type === "select" && field.key === "width") {
              return (
                <LeadField key={field.key} label={field.label}>
                  <LeadWidthField
                    specs={selectedSpecs}
                    options={optionsFor("width")}
                    thicknessOptions={optionsFor("thickness")}
                    disabled={!selectedParent}
                    canManageProducts={canManageProducts}
                    categoryId={categoryId}
                    parentProductId={parentProductId}
                    onSharedUnitChange={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      syncVariantAndUom(next);
                    }}
                  />
                </LeadField>
              );
            }

            if (field.type === "select") {
              const fixedOptions = field.options ? [...field.options] : null;
              const draftMaster =
                !fixedOptions &&
                (field.key === "grade" ||
                  field.key === "finish" ||
                  field.key === "finishOrCondition") &&
                canManageProducts;
              // Explicit allowCreate (e.g. Cut Profile) works even with a fixed option list —
              // custom values stay on the lead (draftOnly), not product masters.
              const allowCreate =
                field.allowCreate === true ||
                (field.allowCreate !== false && !fixedOptions && canManageProducts);
              const draftOnly = draftMaster || (Boolean(fixedOptions) && field.allowCreate === true);
              return (
                <LeadField key={field.key} label={field.label} required={field.required}>
                  <CreatableSpecSelect
                    fieldName={field.key}
                    fieldLabel={field.label}
                    unit={unit}
                    value={selectedSpecs[field.key] ?? ""}
                    onChange={(val) => handleSpecChange(field.key, val)}
                    options={fixedOptions ?? optionsFor(field.key)}
                    canCreate={allowCreate}
                    draftOnly={draftOnly}
                    categoryId={fixedOptions && field.allowCreate !== true ? undefined : categoryId}
                    productId={fixedOptions && field.allowCreate !== true ? undefined : parentProductId}
                    placeholder={field.placeholder}
                    ariaLabel={
                      allowCreate ? `Select or add ${field.label}` : `Select ${field.label}`
                    }
                  />
                </LeadField>
              );
            }

            // mm/inch toggle for diameter/length/etc. Skip fields whose catalog unit is already inch (e.g. Farma).
            if (
              field.type === "number" &&
              isInchConvertibleSpecKey(field.key) &&
              (field.unit ?? "mm") !== "inch"
            ) {
              return (
                <LeadField key={field.key} label={field.label}>
                  <LeadDimensionMmField
                    specKey={field.key as LeadDimensionSpecKey}
                    label={field.label}
                    specs={selectedSpecs}
                    disabled={!selectedParent}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      syncVariantAndUom(next);
                    }}
                  />
                </LeadField>
              );
            }

            if (field.type === "number") {
              return (
                <LeadField key={field.key} label={labelWithUnit}>
                  <input
                    className={fieldClass}
                    type="number"
                    min="0.001"
                    step="any"
                    placeholder={field.placeholder || "Enter value in numbers"}
                    value={selectedSpecs[field.key] ?? ""}
                    onChange={(event) => handleSpecChange(field.key, event.target.value)}
                  />
                </LeadField>
              );
            }

            if (field.type === "file") {
              return (
                <LeadField
                  key={field.key}
                  label={field.label}
                  required={field.required}
                  className="md:col-span-2"
                >
                  <DesignFilesField
                    files={
                      Array.isArray((selectedSpecs as Record<string, unknown>).designFiles)
                        ? ((selectedSpecs as Record<string, unknown>).designFiles as UploadedDesignFile[])
                        : []
                    }
                    onChange={handleFilesChange}
                    disabled={!selectedParent}
                  />
                </LeadField>
              );
            }

            if (field.key === "dimensions") {
              return (
                <LeadField key={field.key} label={field.label} required={field.required}>
                  <LeadDimensionsUnitField
                    label={field.label}
                    specs={selectedSpecs}
                    required={field.required}
                    disabled={!selectedParent}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      syncVariantAndUom(next);
                    }}
                  />
                </LeadField>
              );
            }

            return (
              <LeadField key={field.key} label={field.label} required={field.required}>
                <div className="space-y-3">
                  {field.key === "designReference" ? (
                    <textarea
                      className={`${fieldClass} h-auto min-h-[5.5rem] resize-y py-2.5`}
                      rows={3}
                      placeholder={field.placeholder || "Enter drawing reference"}
                      value={selectedSpecs[field.key] ?? ""}
                      onChange={(event) => handleSpecChange(field.key, event.target.value)}
                    />
                  ) : (
                    <input
                      className={fieldClass}
                      type="text"
                      placeholder={field.placeholder || ""}
                      value={selectedSpecs[field.key] ?? ""}
                      onChange={(event) => handleSpecChange(field.key, event.target.value)}
                    />
                  )}
                  {field.key === "designReference" &&
                  !fields.some((item) => item.key === "designFiles" || item.type === "file") ? (
                    <DesignFilesField
                      files={
                        Array.isArray((selectedSpecs as Record<string, unknown>).designFiles)
                          ? ((selectedSpecs as Record<string, unknown>).designFiles as UploadedDesignFile[])
                          : []
                      }
                      onChange={handleFilesChange}
                    />
                  ) : null}
                </div>
              </LeadField>
            );
          })
        ) : (
          <>
            {fallbackSelectorKeys.map((key) =>
              isInchConvertibleSpecKey(key) ? (
                <LeadField key={key} label={specLabel(key)}>
                  <LeadDimensionMmField
                    specKey={key as LeadDimensionSpecKey}
                    label={specLabel(key)}
                    specs={selectedSpecs}
                    disabled={!selectedParent}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      const resolved = resolveExactPricedVariant(variants, next, null);
                      applyMatchedVariant(
                        resolved.status === "exact" ? resolved.variant : undefined,
                      );
                    }}
                  />
                </LeadField>
              ) : key === "thickness" ? (
                <LeadField key={key} label={specLabel(key)}>
                  <LeadThicknessField
                    specs={selectedSpecs}
                    options={optionsFor("thickness")}
                    widthOptions={optionsFor("width")}
                    disabled={!selectedParent}
                    canManageProducts={canManageProducts}
                    categoryId={categoryId}
                    parentProductId={parentProductId}
                    datalistId={`lead-swg-fb-${index}`}
                    onGaugeThicknessMm={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      const resolved = resolveExactPricedVariant(variants, next, null);
                      applyMatchedVariant(
                        resolved.status === "exact" ? resolved.variant : undefined,
                      );
                    }}
                  />
                </LeadField>
              ) : key === "width" ? (
                <LeadField key={key} label={specLabel(key)}>
                  <LeadWidthField
                    specs={selectedSpecs}
                    options={optionsFor("width")}
                    thicknessOptions={optionsFor("thickness")}
                    disabled={!selectedParent}
                    canManageProducts={canManageProducts}
                    categoryId={categoryId}
                    parentProductId={parentProductId}
                    onSharedUnitChange={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      const resolved = resolveExactPricedVariant(variants, next, null);
                      applyMatchedVariant(
                        resolved.status === "exact" ? resolved.variant : undefined,
                      );
                    }}
                  />
                </LeadField>
              ) : (
                <LeadField key={key} label={specLabel(key)}>
                  <CreatableSpecSelect
                    fieldName={key}
                    fieldLabel={specLabel(key)}
                    unit={specUnit(key)}
                    value={selectedSpecs[key] ?? ""}
                    onChange={(val) => setFallbackSpec(key, val)}
                    options={optionsFor(key)}
                    canCreate={canManageProducts}
                    draftOnly={
                      key === "grade" || key === "finish" || key === "finishOrCondition"
                    }
                    categoryId={categoryId}
                    productId={parentProductId}
                    ariaLabel={`Select or add ${specLabel(key)}`}
                  />
                </LeadField>
              ),
            )}
            {fallbackCustomerInputFields.map(([key, configuredValue]) => {
              const unit = specUnit(key);
              if (isInchConvertibleSpecKey(key) && unit !== "inch") {
                return (
                  <LeadField key={key} label={specLabel(key)}>
                    <LeadDimensionMmField
                      specKey={key as LeadDimensionSpecKey}
                      label={specLabel(key)}
                      specs={selectedSpecs}
                      disabled={!selectedParent}
                      onSpecsChange={(next) => setValue(`items.${index}.specifications`, next)}
                    />
                  </LeadField>
                );
              }
              if (key === "thickness") {
                return (
                  <LeadField key={key} label={specLabel(key)}>
                    <LeadThicknessField
                      specs={selectedSpecs}
                      options={optionsFor("thickness")}
                      widthOptions={optionsFor("width")}
                      disabled={!selectedParent}
                      canManageProducts={canManageProducts}
                      categoryId={categoryId}
                      parentProductId={parentProductId}
                      datalistId={`lead-swg-ci-${index}`}
                      onGaugeThicknessMm={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                      onSpecsChange={(next) => setValue(`items.${index}.specifications`, next)}
                    />
                  </LeadField>
                );
              }
              if (key === "width") {
                return (
                  <LeadField key={key} label={specLabel(key)}>
                    <LeadWidthField
                      specs={selectedSpecs}
                      options={optionsFor("width")}
                      thicknessOptions={optionsFor("thickness")}
                      disabled={!selectedParent}
                      canManageProducts={canManageProducts}
                      categoryId={categoryId}
                      parentProductId={parentProductId}
                      onSharedUnitChange={(mm) => setValue(`items.${index}.gaugeThicknessMm`, mm)}
                      onSpecsChange={(next) => setValue(`items.${index}.specifications`, next)}
                    />
                  </LeadField>
                );
              }
              if (key === "dimensions") {
                return (
                  <LeadField key={key} label={specLabel(key)}>
                    <LeadDimensionsUnitField
                      label={specLabel(key)}
                      specs={selectedSpecs}
                      disabled={!selectedParent}
                      onSpecsChange={(next) => setValue(`items.${index}.specifications`, next)}
                    />
                  </LeadField>
                );
              }
              return (
                <LeadField
                  key={key}
                  label={`${specLabel(key)}${unit ? ` (${unit})` : ""}`}
                >
                  <input
                    className={fieldClass}
                    type={NUMERIC_SPEC_KEYS.has(key) ? "number" : "text"}
                    min={NUMERIC_SPEC_KEYS.has(key) ? "0.001" : undefined}
                    step={NUMERIC_SPEC_KEYS.has(key) ? "any" : undefined}
                    value={selectedSpecs[key] ?? ""}
                    placeholder={String(configuredValue)}
                    onChange={(event) =>
                      setValue(`items.${index}.specifications`, {
                        ...selectedSpecs,
                        [key]: event.target.value,
                      })
                    }
                  />
                </LeadField>
              );
            })}
          </>
        )}

        {selectedParent && !isSpecComplete ? (
          <p className="text-xs text-muted md:col-span-4">
            Choose a complete specification combination for {selectedParent.name}.
            {missingRequired.length > 0 ? (
              <span className="text-warning ml-1">
                (Missing: {missingRequired.join(", ")})
              </span>
            ) : null}
          </p>
        ) : null}

        <LeadField label="Quantity" required>
          <input
            className={fieldClass}
            {...register(`items.${index}.quantity`)}
          />
        </LeadField>
        <LeadField label="Unit" required>
          <select
            className={`${fieldClass} ${!parentProductId || !allowedUoms.length ? "bg-muted/50 cursor-not-allowed opacity-75" : ""}`}
            disabled={!parentProductId || !allowedUoms.length || uomsLoading}
            value={uom || ""}
            onChange={(event) => setValue(`items.${index}.uom`, event.target.value, { shouldDirty: true })}
          >
            <option value="">
              {!parentProductId
                ? "Select product first"
                : uomsLoading
                  ? "Loading…"
                  : !allowedUoms.length
                    ? "No units configured"
                    : "Select unit"}
            </option>
            {allowedUoms.map((row) => (
              <option key={row.id} value={row.symbol}>
                {formatUomLabel(row.symbol || row.name)}
                {row.isDefault ? " · default" : ""}
              </option>
            ))}
          </select>
        </LeadField>
        <LeadField label="Est. weight (kg)">
          <input
            className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
            placeholder={weightCalculation.status === "incomplete" ? weightCalculation.message : ""}
            readOnly
            disabled={!selectedParent || weightCalculation.status !== "calculated"}
            value={autoEstimatedWeight}
          />
          {perPieceWeightLabel ? (
            <span className="mt-1 block text-xs text-muted">
              Per piece: <span className="font-medium text-foreground">{perPieceWeightLabel}</span>
              {autoEstimatedWeight ? ` · Total ${autoEstimatedWeight} kg` : ""}
            </span>
          ) : null}
          {weightCalculation.status === "incomplete" && normalizeUom(uom || "") === "PCS" && requiresDimensionsForPieceWeight(config?.id ?? null) ? (
            <span className="mt-1 block text-xs text-danger">{weightCalculation.message}</span>
          ) : null}
        </LeadField>

        {config?.id === "laser_cut_farma" && selectedParent ? (
          <LaserCutCostingPanel
            grade={selectedSpecs.grade || null}
            thicknessMm={
              selectedSpecs.thicknessConvertedMm?.trim() ||
              selectedSpecs.thickness?.trim() ||
              null
            }
            orderQuantity={quantity}
            value={laserCosting}
            onChange={(next) =>
              setValue(`items.${index}.laserCosting`, next, { shouldDirty: true })
            }
            finishedPartWeightKg={
              weightCalculation.status === "calculated" && weightCalculation.unitWeightKg != null
                ? Number(weightCalculation.unitWeightKg)
                : null
            }
          />
        ) : null}

        {(() => {
          const matchedVariant = variants.find((variant) => variant.id === selectedVariantId);
          const priceUom = matchedVariant?.uom || uom || "UOM";
          const effectivePricingBasis: "PER_KG" | "PER_PIECE" =
            pricingBasis === "PER_KG" || pricingBasis === "PER_PIECE"
              ? pricingBasis
              : normalizeUom(uom || "") === "PCS"
                ? "PER_PIECE"
                : "PER_KG";
          const lineTotal = leadLineAmount(
            unitPrice,
            quantity,
            uom || priceUom,
            priceUom,
            autoEstimatedWeight,
            effectivePricingBasis,
          );
          const gstPercent = normalizeProductGst(selectedParent?.gstPercent);
          const gstPctNum = Number(gstPercent);
          const taxableAmount =
            lineTotal?.amount != null && Number.isFinite(lineTotal.amount) ? lineTotal.amount : null;
          const gstAmount =
            taxableAmount != null ? Math.round(((taxableAmount * gstPctNum) / 100) * 100) / 100 : null;
          const finalAmount =
            taxableAmount != null && gstAmount != null
              ? Math.round((taxableAmount + gstAmount) * 100) / 100
              : null;
          async function submitApplyRate(options?: { applyExistingRate?: boolean }) {
            if (!selectedParent || !rateEditor || !config) return;
            setRateEditor((prev) =>
              prev ? { ...prev, saving: true, error: undefined } : prev,
            );
            try {
              const liveKeys = activePricingMatchKeys(config, selectedSpecs);
              const liveFingerprint = buildNormalizedPricingFingerprint(
                selectedSpecs,
                liveKeys,
                config,
              );
              if (liveFingerprint !== rateEditor.fingerprint) {
                setRateEditor((prev) =>
                  prev
                    ? {
                        ...prev,
                        saving: false,
                        error:
                          "Specification changed while the rate editor was open. Close and review the updated specification.",
                      }
                    : prev,
                );
                return;
              }
              const response = await fetch("/api/v1/leads/apply-catalog-rate", {
                method: "POST",
                headers: {
                  "content-type": "application/json",
                  "idempotency-key": crypto.randomUUID(),
                },
                body: JSON.stringify({
                  productId: selectedParent.id,
                  specifications: rateEditor.specs,
                  unitRate: rateEditor.unitRate.trim(),
                  uom: uom || priceUom || undefined,
                  expectedPricingFingerprint: rateEditor.fingerprint,
                  applyExistingRate: options?.applyExistingRate || undefined,
                }),
              });
              const json = await response.json().catch(() => null);
              if (!response.ok) {
                const err = json?.error;
                if (err?.code === RATE_CONFLICT_CODE) {
                  setRateEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          saving: false,
                          conflictExistingRate: String(err.details?.existingRate ?? ""),
                          error: err.message || "Rate conflict with Product Master.",
                        }
                      : prev,
                  );
                  return;
                }
                if (err?.code === STALE_SPECIFICATION_CODE) {
                  setRateEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          saving: false,
                          error: err.message || "Specification changed. Review and try again.",
                        }
                      : prev,
                  );
                  return;
                }
                throw new Error(err?.message || "Failed to save & apply rate.");
              }
              const data = json?.data ?? json;
              const nextSpecs = {
                ...rateEditor.specs,
                ...(data.specs && typeof data.specs === "object" ? data.specs : {}),
              } as Record<string, string>;
              const resolvedSpecs = Object.fromEntries(
                Object.entries(nextSpecs)
                  .filter(([, value]) => value != null && typeof value !== "object")
                  .map(([key, value]) => [key, String(value)]),
              );
              setValue(`items.${index}.specifications`, resolvedSpecs);
              setValue(`items.${index}.productVariantId`, data.productVariantId);
              setValue(`items.${index}.productId`, data.materialMasterId);
              setValue(`items.${index}.unitPrice`, data.sellingPrice ?? "");
              if (data.uom) setValue(`items.${index}.uom`, data.uom);
              onCatalogVariantApplied(
                selectedParent.id,
                {
                  id: data.productVariantId,
                  materialMasterId: data.materialMasterId,
                  sku: data.sku || data.productVariantId,
                  displayName: data.displayName || selectedParent.name,
                  uom: data.uom || priceUom,
                  sellingPrice: data.sellingPrice,
                  specs: resolvedSpecs,
                },
                {
                  grade: data.grade
                    ? { id: data.grade.id, name: data.grade.name }
                    : undefined,
                  finish: data.finish
                    ? { id: data.finish.id, name: data.finish.name }
                    : undefined,
                },
              );
              if (data.grade?.name) {
                window.dispatchEvent(
                  new CustomEvent("spec-options-updated", {
                    detail: {
                      fieldName: "grade",
                      option: { id: data.grade.id, value: data.grade.name, label: data.grade.name },
                    },
                  }),
                );
              }
              if (data.finish?.name) {
                window.dispatchEvent(
                  new CustomEvent("spec-options-updated", {
                    detail: {
                      fieldName: "finish",
                      option: {
                        id: data.finish.id,
                        value: data.finish.name,
                        label: data.finish.name,
                      },
                    },
                  }),
                );
              }
              toast.success(
                data.appliedExistingRate
                  ? "Existing Product Master rate applied."
                  : rateEditor.mode === "create"
                    ? "Specification created and selected on this lead line."
                    : "Rate saved to Product Master and applied.",
              );
              setRateEditor(null);
            } catch (error) {
              setRateEditor((prev) =>
                prev
                  ? {
                      ...prev,
                      saving: false,
                      error: error instanceof Error ? error.message : "Failed to save rate.",
                    }
                  : prev,
              );
            }
          }

          return (
            <>
              <LeadField
                label="Unit price"
                required={unitPriceRequired}
                detail="excl. GST"
                className={rateEditor ? "md:col-span-4" : "md:col-span-2"}
              >
                <div className="space-y-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">
                        ₹
                      </span>
                      <input
                        className={`${fieldClass} pl-7`}
                        inputMode="decimal"
                        placeholder={
                          isSpecComplete
                            ? effectivePricingBasis === "PER_PIECE"
                              ? "Enter per pcs price"
                              : "Enter per kg price"
                            : "Complete specification first"
                        }
                        disabled={!isSpecComplete}
                        value={unitPrice}
                        onChange={(event) =>
                          setValue(`items.${index}.unitPrice`, event.target.value, {
                            shouldDirty: true,
                          })
                        }
                      />
                    </div>
                    <select
                      className={fieldClass}
                      aria-label="Price basis"
                      disabled={!isSpecComplete}
                      value={effectivePricingBasis}
                      onChange={(event) =>
                        setValue(
                          `items.${index}.pricingBasis`,
                          event.target.value === "PER_PIECE" ? "PER_PIECE" : "PER_KG",
                          { shouldDirty: true },
                        )
                      }
                    >
                      <option value="PER_KG">kg</option>
                      <option value="PER_PIECE">pcs</option>
                    </select>
                  </div>
                  <p className="text-[11px] font-medium text-info">
                    {effectivePricingBasis === "PER_PIECE"
                      ? "Price in pcs."
                      : "Price in kg."}
                  </p>
                  {ratePending && pricedResolution.status === "ambiguous" ? (
                    <AlertCallout size="sm">
                      <p>{RATE_AMBIGUOUS_MESSAGE}</p>
                    </AlertCallout>
                  ) : null}
                  {rateEditor ? (
                    <AlertCallout>
                      <p className="text-sm font-semibold">
                        {rateEditor.mode === "create"
                          ? "Create specification as product variant"
                          : "Save & apply catalog rate"}
                      </p>
                      <p className="mt-1 text-[11px] font-normal opacity-90">
                        Product: <span className="font-medium">{selectedParent?.name}</span>
                        {rateEditor.mode === "create"
                          ? " · Review the prefilled details, set the unit rate, then save."
                          : " · Enter the unit rate to save on Product Master."}
                      </p>
                      <dl className="mt-2 grid gap-1 rounded-lg border border-border/60 bg-card/60 p-2 text-xs font-normal sm:grid-cols-2">
                        {Object.entries(rateEditor.specs)
                          .filter(([, value]) => String(value ?? "").trim())
                          .map(([key, value]) => (
                            <div key={key} className="flex gap-1">
                              <dt className="text-muted">{specFieldLabel(key)}:</dt>
                              <dd className="font-medium">{String(value)}</dd>
                            </div>
                          ))}
                      </dl>
                      <div className="mt-2 relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">
                          ₹
                        </span>
                        <input
                          className={`${fieldClass} pl-7`}
                          inputMode="decimal"
                          placeholder={`Catalog rate (${formatRatePerUom(priceUom)})`}
                          value={rateEditor.unitRate}
                          disabled={rateEditor.saving || Boolean(rateEditor.conflictExistingRate)}
                          onChange={(event) =>
                            setRateEditor((prev) =>
                              prev ? { ...prev, unitRate: event.target.value } : prev,
                            )
                          }
                        />
                      </div>
                      {rateEditor.conflictExistingRate ? (
                        <p className="mt-2 text-xs">
                          Master rate is{" "}
                          <span className="font-semibold">
                            {formatInr(Number(rateEditor.conflictExistingRate))}/
                            {formatUomLabel(priceUom)}
                          </span>
                          . Submitted rate was not saved.
                        </p>
                      ) : null}
                      {rateEditor.error ? (
                        <p className="mt-2 text-xs text-danger">{rateEditor.error}</p>
                      ) : null}
                      <div className="mt-3 flex flex-wrap gap-2">
                        {rateEditor.conflictExistingRate ? (
                          <button
                            type="button"
                            className="h-9 rounded-lg bg-info px-3 text-sm font-medium text-white disabled:opacity-60"
                            disabled={rateEditor.saving}
                            onClick={() =>
                              void submitApplyRate({ applyExistingRate: true })
                            }
                          >
                            {rateEditor.saving ? "Applying…" : "Apply Existing Rate"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="h-9 rounded-lg bg-info px-3 text-sm font-medium text-white disabled:opacity-60"
                            disabled={
                              rateEditor.saving ||
                              !rateEditor.unitRate.trim() ||
                              !(Number(rateEditor.unitRate) > 0)
                            }
                            onClick={() => void submitApplyRate()}
                          >
                            {rateEditor.saving
                              ? "Saving…"
                              : rateEditor.mode === "create"
                                ? "Create & Select"
                                : "Save & Apply Rate"}
                          </button>
                        )}
                        <button
                          type="button"
                          className="h-9 rounded-lg border border-border px-3 text-sm font-medium"
                          disabled={rateEditor.saving}
                          onClick={() => setRateEditor(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </AlertCallout>
                  ) : null}
                </div>
              </LeadField>
              <LeadField label="Line amount" detail="excl. GST">
                <input
                  className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
                  readOnly
                  disabled
                  value={
                    lineTotal?.amount != null
                      ? formatInr(lineTotal.amount)
                      : lineTotal?.missing
                        ? "—"
                        : "—"
                  }
                />
                {lineTotal?.missing ? (
                  <p className="mt-1 text-[11px] font-medium text-warning">{lineTotal.missing}</p>
                ) : null}
              </LeadField>
              <LeadField label="GST">
                <input
                  className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
                  readOnly
                  disabled
                  value={selectedParent ? `${gstPercent}%` : "—"}
                />
              </LeadField>
              <LeadField label="Final amount" detail="incl. GST">
                <input
                  className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90 font-semibold`}
                  readOnly
                  disabled
                  value={finalAmount != null ? formatInr(finalAmount) : "—"}
                />
                {taxableAmount != null && gstAmount != null ? (
                  <p className="mt-1 text-[11px] text-muted">
                    Taxable {formatInr(taxableAmount)} + GST {formatInr(gstAmount)} ({gstPercent}%)
                  </p>
                ) : null}
              </LeadField>
            </>
          );
        })()}
        <LeadField label="Required delivery">
          <input
            className={fieldClass}
            type="date"
            disabled={!isSpecComplete}
            {...register(`items.${index}.requiredDeliveryDate`)}
          />
        </LeadField>
        <LeadField label="Promised delivery">
          <input
            className={fieldClass}
            type="date"
            disabled={!isSpecComplete}
            {...register(`items.${index}.promisedDeliveryDate`)}
          />
        </LeadField>
        {isItemPromisedLate ? (
          <div className="rounded-lg border border-red-700 bg-red-600 p-3 text-sm text-white md:col-span-4">
            <span className="font-semibold">Notice:</span> Promised delivery ({formatShortInputDate(itemPromisedDeliveryDate)}) is later than required delivery ({formatShortInputDate(itemRequiredDeliveryDate)}) for this product.
          </div>
        ) : null}
        <LeadField label="Remarks" className="md:col-span-4">
          <input
            className={fieldClass}
            placeholder="Remarks"
            {...register(`items.${index}.remarks`)}
          />
        </LeadField>
        {SHOW_LEAD_ITEM_MFG_COMMERCIAL ? (
          <details className="md:col-span-4 rounded-lg border border-border/80 bg-muted/10 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-muted">
              Manufacturing & commercial details
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <LeadField label="Grade">
                <CreatableSpecSelect
                  fieldName="mfgGrade"
                  fieldLabel="Grade"
                  value={mfgGrade}
                  onChange={(val) => setValue(`items.${index}.mfgGrade`, val)}
                  options={LEAD_GRADE_OPTIONS.filter((g) => g !== "Other")}
                  categoryId={categoryId}
                  productId={parentProductId}
                  ariaLabel="Manufacturing grade"
                />
              </LeadField>
              <LeadField label="Gauge / thickness (mm)">
                <input
                  className={fieldClass}
                  type="number"
                  min="0"
                  step="any"
                  {...register(`items.${index}.gaugeThicknessMm`)}
                />
              </LeadField>
              <LeadField label="Weight / piece (g)">
                <input
                  className={fieldClass}
                  type="number"
                  min="0"
                  step="any"
                  {...register(`items.${index}.weightPerPieceGrams`)}
                />
              </LeadField>
              <LeadField label="Finish">
                <input className={fieldClass} {...register(`items.${index}.finish`)} />
              </LeadField>
              <LeadField label="Size / capacity">
                <input className={fieldClass} {...register(`items.${index}.sizeOrCapacity`)} />
              </LeadField>
              <LeadField label="Packing">
                <input className={fieldClass} {...register(`items.${index}.packing`)} />
              </LeadField>
              <LeadField label="Artwork / logo file URL">
                <input
                  className={fieldClass}
                  placeholder="Link to artwork or PO logo file"
                  {...register(`items.${index}.artworkUrl`)}
                />
              </LeadField>
              <label className="flex items-center gap-2 text-sm md:col-span-2 md:self-end">
                <input type="checkbox" className="size-4" {...register(`items.${index}.logoRequired`)} />
                Customer logo required on product / packing
              </label>
            </div>
          </details>
        ) : null}
      </div>
    </div>
  );
}

type LeadFormCustomer = {
  id: string;
  name: string;
  code?: string;
  customerType?: "CASH" | "CREDIT";
  defaultAdvanceAmount?: string;
  contactPerson: string;
  contactDesignation: string;
  companyName: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
};

export function LeadCreateForm({
  customers,
  employees,
  defaultAssigneeId = "",
  products: initialProducts,
  categories,
  uoms,
  canManageProducts,
  initialDraftId,
  initialDraftSnapshot,
  initialDraftLeadNumber,
  myDrafts = [],
  autosaveUserHint = "session",
  /** When set, form only adds product lines to this existing lead (same customer). */
  appendToLeadId,
  appendLeadNumber,
  appendCustomerHint,
}: {
  customers: LeadFormCustomer[];
  employees: { id: string; name: string }[];
  defaultAssigneeId?: string;
  products: LeadCatalogProduct[];
  categories: { id: string; name: string; code: string }[];
  uoms: { id: string; symbol: string }[];
  canManageProducts: boolean;
  initialDraftId?: string;
  initialDraftSnapshot?: Partial<FormValues> | null;
  initialDraftLeadNumber?: string;
  myDrafts?: LeadDraftSummary[];
  autosaveUserHint?: string;
  appendToLeadId?: string;
  appendLeadNumber?: string;
  appendCustomerHint?: string;
}) {
  const isAppendMode = Boolean(appendToLeadId);
  const { error, success, pending } = usePost();
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [quoteValidityHours, setQuoteValidityHours] = useState(
    String(DEFAULT_QUOTE_VALIDITY_HOURS),
  );
  const [products, setProducts] = useState(initialProducts);
  const [draftList, setDraftList] = useState(myDrafts);
  const router = useRouter();

  function handleCatalogVariantApplied(
    productId: string,
    variant: LeadCatalogProduct["variants"][number],
  ) {
    setProducts((prev) =>
      prev.map((product) => {
        if (product.id !== productId) return product;
        const without = product.variants.filter((row) => row.id !== variant.id);
        return { ...product, variants: [...without, variant] };
      }),
    );
  }
  const defaultUom =
    uoms.find((uom) => uom.symbol === "PCS")?.symbol ??
    uoms[0]?.symbol ??
    "PCS";
  const form = useForm<FormValues>({
    defaultValues: {
      queryDate: todayStamp(),
      queryTime: nowTime(),
      contactPerson: "",
      contactDesignation: "",
      phone: "",
      email: "",
      address: "",
      companyName: "",
      gstin: "",
      customerId: "",
      source: "PHONE",
      priority: "WARM",
      assigneeId:
        defaultAssigneeId && employees.some((employee) => employee.id === defaultAssigneeId)
          ? defaultAssigneeId
          : "",
      notes: "",
      items: [emptyItem(defaultUom)],
      attendedById:
        defaultAssigneeId && employees.some((employee) => employee.id === defaultAssigneeId)
          ? defaultAssigneeId
          : "",
      result: "PENDING",
      resultReason: "",
      officeRemarks: "",
      customerType: "CREDIT",
      advancePayment: "0",
      ...normalizeDraftSnapshot(initialDraftSnapshot, defaultUom),
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });
  const result = useWatch({ control: form.control, name: "result" });
  const priority = useWatch({ control: form.control, name: "priority" });
  const customerType = useWatch({ control: form.control, name: "customerType" });
  const selectedCustomerId = useWatch({ control: form.control, name: "customerId" });
  const contactPersonValue = useWatch({ control: form.control, name: "contactPerson" });
  const selectedCustomer = customers.find((row) => row.id === selectedCustomerId) ?? null;
  const watchedFormValues = useWatch({ control: form.control }) as FormValues;
  const canSubmitLead = useMemo(() => {
    const values = watchedFormValues ?? form.getValues();
    return isLeadCreateFormReady(values, products, {
      appendMode: isAppendMode,
      requirePrice: !isAppendMode && result === "SUCCESS",
    });
  }, [watchedFormValues, products, isAppendMode, result, form]);
  const submitDisabled = submitting || pending || !canSubmitLead;

  const buildDraftPayload = useCallback(
    (
      values: FormValues,
      meta: { draftId: string | null; contentHash: string; meaningfulChange: boolean },
    ) => ({
      draftId: meta.draftId || undefined,
      contentHash: meta.contentHash,
      meaningfulChange: meta.meaningfulChange,
      formSnapshot: values,
      queryDate: values.queryDate || undefined,
      queryTime: values.queryTime || undefined,
      contactPerson: values.contactPerson || undefined,
      contactDesignation: values.contactDesignation || undefined,
      customerName: values.contactPerson || values.companyName || undefined,
      phone: values.phone || undefined,
      email: values.email || undefined,
      address: values.address || undefined,
      companyName: values.companyName || undefined,
      gstin: values.gstin || undefined,
      customerId: values.customerId || undefined,
      source: values.source,
      priority: values.priority,
      assigneeId: values.assigneeId || undefined,
      notes: values.notes || undefined,
      attendedById: values.attendedById || undefined,
      result: values.result,
      resultReason: values.resultReason || undefined,
      officeRemarks: values.officeRemarks || undefined,
      customerType: values.customerType || "CREDIT",
      advancePayment:
        values.customerType === "CASH" ? values.advancePayment || "0" : "0",
    }),
    [],
  );

  const draftAutosave = useLeadDraftAutosave<FormValues>({
    watch: form.watch,
    enabled: !submitting && !isAppendMode,
    initialDraftId,
    userHint: autosaveUserHint,
    buildPayload: buildDraftPayload,
  });

  useEffect(() => {
    if (initialDraftLeadNumber) draftAutosave.setLeadNumber(initialDraftLeadNumber);
    if (initialDraftSnapshot) {
      draftAutosave.markSyncedHash(form.getValues());
    }
    // Run once on mount for resumed drafts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Next.js can preserve this client component when only ?draftId changes
  // (for example, clicking Resume from the draft banner). defaultValues are
  // mount-only in react-hook-form, so hydrate the new server snapshot explicitly.
  useEffect(() => {
    if (!initialDraftId || !initialDraftSnapshot) return;
    form.reset({
      ...form.getValues(),
      ...normalizeDraftSnapshot(initialDraftSnapshot, defaultUom),
    });
    draftAutosave.setDraftId(initialDraftId);
    if (initialDraftLeadNumber) draftAutosave.setLeadNumber(initialDraftLeadNumber);
    draftAutosave.markSyncedHash({
      ...form.getValues(),
      ...normalizeDraftSnapshot(initialDraftSnapshot, defaultUom),
    });
    // The route transition is the intentional external change that triggers this reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftId, initialDraftSnapshot]);

  async function discardDraft(id: string) {
    try {
      const response = await fetch(`/api/v1/leads/drafts/${id}`, {
        method: "DELETE",
        headers: { "idempotency-key": crypto.randomUUID() },
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not discard draft.");
        return;
      }
      setDraftList((rows) => rows.filter((row) => row.id !== id));
      if (draftAutosave.draftId === id) {
        draftAutosave.setDraftId(null);
        draftAutosave.clearLocal();
      }
      toast.success("Draft discarded.");
      router.refresh();
    } catch {
      toast.error("Could not discard draft.");
    }
  }

  function applyCustomerSelection(customerId: string) {
    form.setValue("customerId", customerId);
    if (!customerId) {
      form.setValue("contactPerson", "");
      form.setValue("contactDesignation", "");
      form.setValue("companyName", "");
      form.setValue("phone", "");
      form.setValue("email", "");
      form.setValue("address", "");
      form.setValue("gstin", "");
      form.setValue("customerType", "CREDIT");
      form.setValue("advancePayment", "0");
      return;
    }
    const customer = customers.find((row) => row.id === customerId);
    if (!customer) return;
    form.setValue("contactPerson", customer.contactPerson);
    form.setValue("contactDesignation", customer.contactDesignation);
    form.setValue("companyName", customer.companyName);
    form.setValue("phone", customer.phone);
    form.setValue("email", customer.email);
    form.setValue("address", customer.address);
    form.setValue("gstin", customer.gstin);
    const type = customer.customerType === "CASH" ? "CASH" : "CREDIT";
    form.setValue("customerType", type);
    form.setValue(
      "advancePayment",
      type === "CASH" ? customer.defaultAdvanceAmount || "0" : "0",
    );
  }

  function unlinkCustomerSelection() {
    form.setValue("customerId", "");
  }

  async function finalizeAfterCreate(
    leadId: string,
    mode: "quotation" | "sales_order",
    idempotencyBase: string,
  ) {
    const hours = parseValidityHoursInput(quoteValidityHours, DEFAULT_QUOTE_VALIDITY_HOURS);
    const validUntil = validUntilIsoFromHours(hours);
    const response = await fetch(`/api/v1/leads/${leadId}/finalize-success`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": `${idempotencyBase}:${mode}`,
      },
      body: JSON.stringify({ mode, validUntil }),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(json?.error?.message ?? "Could not finalize Success deal.");
    }
    return json?.data as {
      quotationId?: string;
      quotationNumber?: string;
      salesOrderId?: string | null;
      salesOrderNumber?: string | null;
      pendingApproval?: boolean;
    };
  }

  function mapFormItems(values: FormValues) {
    const normalizeQty = (raw: string) => {
      const trimmed = raw.trim();
      return /^\d+(\.\d{1,3})?$/.test(trimmed) ? trimmed : "1";
    };
    return values.items.map((line) => {
      const ratePendingLine =
        Boolean(line.parentProductId) &&
        (!line.productVariantId || !line.productId);
      const unitRate =
        line.unitPrice?.trim() && Number(line.unitPrice) > 0
          ? line.unitPrice.trim()
          : undefined;
      const product = products.find((row) => row.id === line.parentProductId);
      const weight = calculateLeadItemWeightKg({
        configId: resolveProductFieldConfig(product)?.id ?? null,
        uom: line.uom?.trim() || defaultUom,
        quantity: normalizeQty(line.quantity),
        specs: line.specifications,
      });
      return {
        categoryId: line.categoryId || product?.categoryId || undefined,
        productId: ratePendingLine ? undefined : line.productId || undefined,
        parentProductId: line.parentProductId || undefined,
        productVariantId: ratePendingLine
          ? undefined
          : line.productVariantId || undefined,
        specifications: mergeLaserCostingIntoSpecs(
          line.specifications as Record<string, unknown>,
          line.laserCosting,
        ),
        size: line.size || undefined,
        quantity: normalizeQty(line.quantity),
        uom: line.uom?.trim() || defaultUom,
        estimatedWeight: weight.status === "calculated" ? weight.totalWeightKg : undefined,
        itemDescription: line.description || undefined,
        notes: line.remarks || undefined,
        mfgGrade: line.mfgGrade || undefined,
        thickness: line.specifications?.thickness || undefined,
        gaugeThicknessMm:
          line.gaugeThicknessMm?.trim() ||
          line.specifications?.thicknessConvertedMm?.trim() ||
          line.specifications?.thickness?.trim() ||
          undefined,
        weightPerPieceGrams: line.weightPerPieceGrams || undefined,
        finish: line.finish || line.specifications?.finish || undefined,
        grade: line.specifications?.grade || undefined,
        sizeOrCapacity: line.sizeOrCapacity || undefined,
        packing: line.packing || undefined,
        logoRequired: line.logoRequired || undefined,
        artworkUrl: line.artworkUrl || undefined,
        pricingBasis: line.pricingBasis || undefined,
        targetPrice: unitRate,
        marketPrice: unitRate,
        priceOffered: unitRate,
        requiredDeliveryDate: line.requiredDeliveryDate?.trim() || undefined,
        promisedDeliveryDate: line.promisedDeliveryDate?.trim() || undefined,
      };
    });
  }

  async function submitAppendItems(values: FormValues) {
    if (!appendToLeadId) return;
    const normalizeQty = (raw: string) => {
      const trimmed = raw.trim();
      return /^\d+(\.\d{1,3})?$/.test(trimmed) ? trimmed : "1";
    };
    const invalidPieceWeight = values.items.find((line) => {
      const product = products.find((row) => row.id === line.parentProductId);
      const config = resolveProductFieldConfig(product);
      if (!requiresDimensionsForPieceWeight(config?.id ?? null) || normalizeUom(line.uom) !== "PCS") {
        return false;
      }
      return (
        calculateLeadItemWeightKg({
          configId: config?.id ?? null,
          uom: line.uom,
          quantity: normalizeQty(line.quantity),
          specs: line.specifications,
        }).status !== "calculated"
      );
    });
    if (invalidPieceWeight) {
      toast.error("For piece quantities, complete valid positive dimensions to calculate total weight.");
      return;
    }
    const mappedItems = mapFormItems(values);
    const filledItems = mappedItems.filter(
      (line) =>
        line.productId ||
        line.parentProductId ||
        line.itemDescription ||
        line.size,
    );
    if (!filledItems.length) {
      toast.error("Select at least one product to add to this lead.");
      return;
    }
    const pendingRateCount = filledItems.filter(
      (line) => line.parentProductId && (!line.productVariantId || !line.productId),
    ).length;
    if (pendingRateCount > 0) {
      toast.info(
        `${pendingRateCount} item(s) saved without a catalog variant — add a unit price before final quotation.`,
      );
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/v1/leads/${appendToLeadId}/items-add`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({ items: filledItems }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not add products to this lead.");
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      const added = Number(json?.data?.addedCount ?? filledItems.length);
      toast.success(
        added === 1
          ? `Product added to ${appendLeadNumber || "lead"}.`
          : `${added} products added to ${appendLeadNumber || "lead"}.`,
      );
      router.push(`/leads/${appendToLeadId}`);
      void router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add products to this lead.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitLead(
    values: FormValues,
    successMode: "none" | "quotation" | "sales_order" = "none",
  ) {
    if (isAppendMode) {
      await submitAppendItems(values);
      return;
    }
        const pendingRateCount = values.items.filter(
          (line) =>
            line.parentProductId && (!line.productVariantId || !line.productId),
        ).length;
        if (pendingRateCount > 0 && successMode === "none") {
          toast.info(
            `${pendingRateCount} item(s) saved without a catalog variant — add a unit price before final quotation.`,
          );
        }
        // On Success: send quotation (optional) or create lead & sales order — validate prices then.
        if (successMode !== "none") {
          const filledLines = values.items.filter(
            (line) =>
              line.parentProductId ||
              line.productId ||
              line.description?.trim() ||
              line.size?.trim(),
          );
          const blocking = filledLines.filter(
            (line) =>
              !line.parentProductId ||
              !line.unitPrice?.trim() ||
              !(Number(line.unitPrice) > 0),
          );
          if (!filledLines.length || blocking.length > 0) {
            toast.error(
              "Sending quotation or creating a sales order requires every item to have a product and a positive unit price.",
            );
            return;
          }
        }
        const gstinRaw = values.gstin.trim().toUpperCase();
        if (gstinRaw.length > 0 && gstinRaw.length !== 15) {
          form.setError("gstin", {
            type: "validate",
            message: "Enter a valid 15-character GSTIN or leave blank.",
          });
          toast.error("Enter a valid 15-character GSTIN or leave blank.");
          return;
        }
        const normalizeQty = (raw: string) => {
          const trimmed = raw.trim();
          return /^\d+(\.\d{1,3})?$/.test(trimmed) ? trimmed : "1";
        };
        const invalidPieceWeight = values.items.find((line) => {
          const product = products.find((row) => row.id === line.parentProductId);
          const config = resolveProductFieldConfig(product);
          if (!requiresDimensionsForPieceWeight(config?.id ?? null) || normalizeUom(line.uom) !== "PCS") return false;
          return calculateLeadItemWeightKg({
            configId: config?.id ?? null,
            uom: line.uom,
            quantity: normalizeQty(line.quantity),
            specs: line.specifications,
          }).status !== "calculated";
        });
        if (invalidPieceWeight) {
          toast.error("For piece quantities, complete valid positive dimensions to calculate total weight.");
          return;
        }
        const mappedItems = mapFormItems(values);
        const filledItems = mappedItems.filter(
          (line) =>
            line.productId ||
            line.parentProductId ||
            line.itemDescription ||
            line.size,
        );

        const stampedDate = todayStamp();
        const stampedTime = nowTime();
        const payload = {
          queryDate: stampedDate,
          queryTime: `${stampedDate}T${stampedTime}`,
          contactPerson: values.contactPerson,
          contactDesignation: values.contactDesignation || undefined,
          customerName: values.contactPerson,
          phone: values.phone?.trim() || undefined,
          email: values.email?.trim() || undefined,
          address: values.address || undefined,
          companyName: values.companyName || undefined,
          gstin: gstinRaw || undefined,
          customerId: values.customerId || undefined,
          source: values.source,
          orderType: deriveLeadOrderTypeFromBusinessCategories(mappedItems, categories),
          priority: values.priority,
          assigneeId: values.assigneeId || undefined,
          notes: values.notes.trim() || undefined,
          attendedById: values.attendedById || undefined,
          result: values.result,
          resultReason: values.resultReason || undefined,
          officeRemarks: values.officeRemarks || undefined,
          customerType: values.customerType || "CREDIT",
          advancePayment:
            values.customerType === "CASH" ? values.advancePayment || "0" : "0",
          draftId: draftAutosave.draftId || undefined,
          items:
            filledItems.length > 0
              ? filledItems
              : [
                  {
                    quantity: "1",
                    uom: defaultUom,
                    itemDescription: "To be specified",
                  },
                ],
        };

    setSubmitting(true);
    try {
      // Create payload is authoritative — do not await a redundant draft round-trip on submit.
      // Local/offline draft recovery still has the last autosave.
      const response = await fetch("/api/v1/leads", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          ...payload,
          draftId: draftAutosave.draftId || payload.draftId || undefined,
        }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not create lead.");
        return;
      }
      draftAutosave.clearLocal();
      const createdId = String(json?.data?.id ?? "");
      const leadNumber = String(json?.data?.leadNumber ?? "");
      const createKey = idempotencyKeyRef.current;
      idempotencyKeyRef.current = crypto.randomUUID();

      // Success no longer auto-sends quotation / SO — only when user picks those actions.
      const effectiveMode: "none" | "quotation" | "sales_order" = successMode;

      if (createdId && effectiveMode !== "none") {
        try {
          const finalized = await finalizeAfterCreate(createdId, effectiveMode, createKey);
          if (effectiveMode === "sales_order" && finalized.salesOrderNumber) {
            toast.success(
              `Lead ${leadNumber || ""} created · Sales order ${finalized.salesOrderNumber}`,
            );
          } else if (finalized.pendingApproval) {
            toast.success(
              `Lead ${leadNumber || ""} created · Quotation draft ${finalized.quotationNumber ?? ""} ready for approval`,
            );
          } else {
            toast.success(
              `Lead ${leadNumber || ""} created · Quotation ${finalized.quotationNumber ?? ""} marked sent`,
            );
          }
        } catch (error) {
          toast.error(
            error instanceof Error
              ? `${error.message} Lead ${leadNumber || createdId} was still created — open it to finish quotation / order.`
              : "Lead created, but Success finalize failed. Open the lead to continue.",
          );
          router.push(`/leads/${createdId}`);
          void router.refresh();
          return;
        }
      } else {
        toast.success(leadNumber ? `Lead ${leadNumber} created.` : "Lead created.");
      }

      router.push(createdId ? `/leads/${createdId}` : "/leads");
      void router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  const saveLabel = draftSaveStatusLabel(draftAutosave.status, draftAutosave.lastSavedAt);

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) =>
        void submitLead(
          values,
          isAppendMode
            ? "none"
            : values.result === "SUCCESS"
              ? "sales_order"
              : "none",
        ),
      )}
    >
      {isAppendMode ? (
        <div className="rounded-[14px] border border-border bg-card px-4 py-3 text-sm text-muted">
          Adding products to{" "}
          <span className="font-semibold text-foreground">
            {appendLeadNumber || "this lead"}
          </span>
          {appendCustomerHint ? (
            <>
              {" "}
              · same customer{" "}
              <span className="font-medium text-foreground">{appendCustomerHint}</span>
            </>
          ) : null}
          . Existing lines stay unchanged — use Edit item on the lead to change one product.
        </div>
      ) : null}
      {!isAppendMode && !initialDraftId ? (
        <LeadDraftRecoveryBanner drafts={draftList} onDiscard={(id) => void discardDraft(id)} />
      ) : null}
      {!isAppendMode ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <p>
            {draftAutosave.leadNumber
              ? `Draft ${draftAutosave.leadNumber} autosaves as you type.`
              : "This form autosaves as a draft so you can recover after a crash or power cut."}
          </p>
          <div className="flex items-center gap-2">
            {saveLabel ? (
              <span
                className={
                  draftAutosave.status === "error"
                    ? "font-medium text-danger"
                    : draftAutosave.status === "offline"
                      ? "font-medium text-warning"
                      : "font-medium text-muted"
                }
              >
                {saveLabel}
              </span>
            ) : null}
            {draftAutosave.status === "error" ? (
              <button
                type="button"
                className="underline"
                onClick={() => void draftAutosave.saveNow(form.getValues(), { forceMeaningful: true })}
              >
                Retry
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {!isAppendMode ? (
        <SectionCard
          step={1}
          title="Query & customer information"
          detail="Search by contact person to autofill details, or enter a new contact."
        >
        <div className="grid gap-4 md:grid-cols-3">
          <LeadField
            label="Contact person"
            required
  
          >
            <ContactPersonSearchSelect
              value={contactPersonValue ?? ""}
              selectedCustomerId={selectedCustomerId ?? ""}
              onChange={(next) => form.setValue("contactPerson", next, { shouldDirty: true })}
              onSelectCustomer={applyCustomerSelection}
              onUnlinkCustomer={unlinkCustomerSelection}
              customers={customers}
              required
              placeholder="e.g. Rahul"
            />
          </LeadField>
          <LeadField label="Designation">
            <input
              className={fieldClass}
              placeholder="e.g. Purchase Manager"
              {...form.register("contactDesignation")}
            />
          </LeadField>
          <LeadField label="Company / firm">
            <input
              className={fieldClass}
              placeholder="Company name"
              {...form.register("companyName")}
            />
          </LeadField>
          <LeadField label="GSTIN">
            <input
              className={fieldClass}
              placeholder="22AAAAA0000A1Z5"
              maxLength={15}
              {...form.register("gstin")}
            />
          </LeadField>
          <LeadField label="Mobile">
            <input
              className={fieldClass}
              type="tel"
              inputMode="numeric"
              maxLength={10}
              pattern="[6-9][0-9]{9}"
              onInput={(event) => {
                const digits = event.currentTarget.value.replace(/\D/g, "").slice(0, 10);
                event.currentTarget.value = digits && !/^[6-9]/.test(digits) ? "" : digits;
              }}
              placeholder="10-digit number (optional)"
              {...form.register("phone", {
                validate: (value) =>
                  !value ||
                  /^[6-9]\d{9}$/.test(value) ||
                  "Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.",
              })}
            />
          </LeadField>
          <LeadField label="Email">
            <input
              className={fieldClass}
              type="email"
              inputMode="email"
              pattern="[^\\s@]+@[^\\s@]+"
              placeholder="name@company.com (optional)"
              {...form.register("email", {
                validate: (value) =>
                  !value ||
                  /^[^\s@]+@[^\s@]+$/.test(value) ||
                  "Enter a valid email address containing @.",
              })}
            />
          </LeadField>
        </div>
        {selectedCustomerId ? (
          <div className="mt-4">
            <CustomerPastOrders
              customerId={selectedCustomerId}
              customerLabel={
                selectedCustomer?.companyName?.trim() ||
                selectedCustomer?.name?.trim() ||
                selectedCustomer?.contactPerson?.trim() ||
                undefined
              }
            />
          </div>
        ) : null}
        <div className="mt-4">
          <LeadField label="Address">
            <input
              className={fieldClass}
              placeholder="Street, city, state, pincode"
              {...form.register("address")}
            />
          </LeadField>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <LeadField label="Customer type" required>
            <select
              className={fieldClass}
              {...form.register("customerType", {
                onChange: (event) => {
                  if (event.target.value !== "CASH") {
                    form.setValue("advancePayment", "0", { shouldDirty: true });
                  }
                },
              })}
            >
              <option value="CREDIT">Credit</option>
              <option value="CASH">Cash</option>
            </select>
          </LeadField>
          {customerType === "CASH" ? (
            <LeadField label="Advance amount">
              <input
                type="number"
                min="0"
                step="0.01"
                className={fieldClass}
                placeholder="0"
                {...form.register("advancePayment")}
              />
            </LeadField>
          ) : null}
          <LeadField label="Source" required>
            <select className={fieldClass} {...form.register("source")}>
              {LEAD_SOURCES.filter((source) => source !== "WEBSITE").map(
                (source) => (
                  <option key={source} value={source}>
                    {leadSourceLabel(source)}
                  </option>
                ),
              )}
            </select>
          </LeadField>
          <LeadField label="Assign to">
            <select className={fieldClass} {...form.register("assigneeId")}>
              <option value="">Unassigned</option>
              {employees.map((employee) => (
                <option key={employee.id} value={employee.id}>
                  {employee.name}
                </option>
              ))}
            </select>
          </LeadField>
        </div>
        <div className="mt-4">
          <p className="mb-1.5 text-[13px] font-medium text-muted">Priority</p>
          <div className="flex flex-wrap gap-2">
            {LEAD_PRIORITIES.map((value) => {
              const selected = priority === value;
              const label = leadPriorityLabel(value);
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => form.setValue("priority", value)}
                  className={`h-9 rounded-full px-4 text-sm font-medium transition ${
                    selected
                      ? "bg-info text-white"
                      : "border border-border bg-card text-foreground hover:border-info/40 hover:bg-info-soft"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-4">
          <LeadField label="Internal notes">
            <textarea
              className={`${fieldClass} h-auto min-h-[88px] py-2.5`}
              placeholder="Anything this team should know…"
              {...form.register("notes")}
            />
          </LeadField>
        </div>
        </SectionCard>
      ) : null}

      <SectionCard
        step={isAppendMode ? 1 : 2}
        title={
          isAppendMode
            ? "Add products to this lead"
            : "Requested materials & specifications"
        }
        detail={
          isAppendMode
            ? "Pick a different product for the same customer. You can add multiple lines."
            : "What they need, specs, and per-product delivery dates."
        }
      >
        <div className="space-y-4">
          {fields.map((field, index) => (
            <LeadItemFields
              key={field.id}
              index={index}
              register={form.register}
              control={form.control}
              setValue={form.setValue}
              canRemove={fields.length > 1}
              onRemove={() => remove(index)}
              products={products}
              canManageProducts={canManageProducts}
              onCatalogVariantApplied={handleCatalogVariantApplied}
              unitPriceRequired={!isAppendMode && result === "SUCCESS"}
            />
          ))}
        </div>
        <button
          type="button"
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-info hover:underline"
          onClick={() => append(emptyItem(defaultUom))}
        >
          <span className="flex size-6 items-center justify-center rounded-full border border-info text-info">
            <Plus className="size-3.5" strokeWidth={2.4} />
          </span>
          Add item
        </button>
      </SectionCard>

      {!isAppendMode ? (
        <SectionCard
          step={3}
          title="Office use & follow-up"
          detail="Internal tracking only."
        >
          <div className="grid gap-4 md:grid-cols-2">
            <LeadField label="Attended by">
              <select className={fieldClass} {...form.register("attendedById")}>
                <option value="">Select employee</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </select>
            </LeadField>
            <LeadField label="Result">
              <select className={fieldClass} {...form.register("result")}>
                <option value="PENDING">Pending</option>
                <option value="SUCCESS">Success</option>
                <option value="FAILURE">Failure</option>
              </select>
            </LeadField>
            {result === "FAILURE" ? (
              <LeadField label="Reason for no" required className="md:col-span-2">
                <select className={fieldClass} {...form.register("resultReason")}>
                  <option value="">Select reason</option>
                  <option value="Price">Price</option>
                  <option value="Availability">Availability</option>
                  <option value="Others">Others</option>
                </select>
              </LeadField>
            ) : null}
            {result === "SUCCESS" ? (
              <LeadField
                label="Set quote validity (hours)"
                detail="Used when you send quotation (optional) or create lead & sales order"
              >
                <input
                  type="number"
                  min={0.1}
                  step="any"
                  className={fieldClass}
                  value={quoteValidityHours}
                  onChange={(e) => setQuoteValidityHours(e.target.value)}
                  placeholder="1"
                />
              </LeadField>
            ) : null}
          </div>
          <div className="mt-4">
            <LeadField label="Office remarks">
              <input
                className={fieldClass}
                placeholder="Internal remarks"
                {...form.register("officeRemarks")}
              />
            </LeadField>
          </div>
        </SectionCard>
      ) : null}

      <FormFeedback error={error} success={success} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">
          <RequiredAsterisk /> Required field
          {!isAppendMode && result === "SUCCESS" ? (
            <span className="mt-1 block text-xs text-info">
              Result = Success: Create lead & sales order. Send quotation is optional — if you
              skip it, only the sales order is created (quotation is not sent).
            </span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={isAppendMode && appendToLeadId ? `/leads/${appendToLeadId}` : "/leads"}
            className="btn-secondary h-11 px-5"
          >
            Cancel
          </Link>
          {isAppendMode ? (
            <button
              type="submit"
              disabled={submitDisabled}
              title={!canSubmitLead ? "Fill all required fields to continue" : undefined}
              className="inline-flex h-11 items-center justify-center rounded-[10px] bg-info px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting || pending ? "Saving…" : "Add products to lead"}
            </button>
          ) : result === "SUCCESS" ? (
            <>
              <button
                type="button"
                disabled={submitDisabled}
                title={!canSubmitLead ? "Fill all required fields (including unit price) to continue" : undefined}
                className="inline-flex h-11 items-center justify-center rounded-[10px] border border-info bg-white px-5 text-sm font-semibold text-info transition hover:bg-info/5 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() =>
                  void form.handleSubmit((values) => submitLead(values, "quotation"))()
                }
              >
                {submitting || pending ? "Saving…" : "Send quotation"}
              </button>
              <button
                type="button"
                disabled={submitDisabled}
                title={!canSubmitLead ? "Fill all required fields (including unit price) to continue" : undefined}
                className="inline-flex h-11 items-center justify-center rounded-[10px] bg-info px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={() =>
                  void form.handleSubmit((values) => submitLead(values, "sales_order"))()
                }
              >
                {submitting || pending ? "Saving…" : "Create lead & sales order"}
              </button>
            </>
          ) : (
            <button
              type="submit"
              disabled={submitDisabled}
              title={!canSubmitLead ? "Fill all required fields to create the lead" : undefined}
              className="inline-flex h-11 items-center justify-center rounded-[10px] bg-info px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting || pending ? "Saving…" : "Create lead"}
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
