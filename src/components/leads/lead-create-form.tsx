"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Upload, X, FileText, Loader2 } from "lucide-react";
import { CreatableSpecSelect } from "@/components/ui/creatable-spec-select";
import { CustomerSearchSelect } from "@/components/leads/customer-search-select";
import { LeadThicknessField } from "@/components/leads/lead-thickness-field";
import { LeadWidthField } from "@/components/leads/lead-width-field";
import { LeadDimensionMmField } from "@/components/leads/lead-dimension-mm-field";
import { isInchConvertibleSpecKey } from "@/lib/domain/dimension-units";
import { toast } from "@/components/toast";
import {
  resolveProductFieldConfig,
  visibleProductFields,
  missingRequiredSpecFields,
  invalidNumericSpecFields,
  findBestVariantForSpecs,
  isProductComingSoon,
  isAllowedDesignFile,
  DESIGN_FILE_ACCEPT,
  DESIGN_FILE_MAX_COUNT,
} from "@/lib/domain/product-spec-fields";
import {
  useFieldArray,
  useForm,
  useWatch,
  type UseFormRegister,
  type UseFormSetValue,
  type Control,
} from "react-hook-form";
import { LeadPossibleDuplicates } from "@/components/leads/lead-possible-duplicates";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";
import type { DuplicateMatch } from "@/modules/leads/duplicates";
import { deriveLeadOrderTypeFromBusinessCategories, LEAD_GRADE_OPTIONS } from "@/modules/leads/order-type";
import { estimateLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  leadPriorityLabel,
  leadSourceLabel,
} from "@/modules/leads/status";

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
  size: string;
  quantity: string;
  uom: string;
  estimatedWeight: string;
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
};

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

const LEAD_DRAFT_KEY = "ss-flow:lead-create-draft:v1";
const LEAD_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

type LeadDraft = {
  savedAt: number;
  values: FormValues;
};

function readLeadDraft(): LeadDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LEAD_DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<LeadDraft>;
    if (!draft.values || typeof draft.savedAt !== "number") return null;
    if (Date.now() - draft.savedAt > LEAD_DRAFT_MAX_AGE_MS) {
      window.localStorage.removeItem(LEAD_DRAFT_KEY);
      return null;
    }
    return draft as LeadDraft;
  } catch {
    return null;
  }
}

function writeLeadDraft(values: FormValues) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      LEAD_DRAFT_KEY,
      JSON.stringify({ savedAt: Date.now(), values }),
    );
  } catch {
    // Draft persistence is best-effort when browser storage is unavailable or full.
  }
}

function clearLeadDraft() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEAD_DRAFT_KEY);
  } catch {
    // Ignore storage cleanup failures; the lead submission has already succeeded.
  }
}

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
    size: "",
    quantity: "1",
    uom,
    estimatedWeight: "",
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
        {detail ? <span className="ml-1 text-xs font-normal text-muted/80">({detail})</span> : null}
        {required ? <span className="text-danger"> *</span> : null}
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
        toast.error(`"${f.name}" is not supported. Upload PDF, DXF, DWG, PNG, JPG, or WebP up to 10MB.`);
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to remove design file");
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <label
          className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium cursor-pointer hover:bg-muted/50 ${
            disabled || uploading ? "opacity-50 pointer-events-none" : ""
          }`}
        >
          {uploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{uploading ? "Uploading..." : "Upload drawing (PDF, DXF, DWG, Image)"}</span>
          <input
            type="file"
            className="hidden"
            multiple
            accept={DESIGN_FILE_ACCEPT}
            onChange={handleUpload}
            disabled={disabled || uploading}
          />
        </label>
      </div>
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2 pt-1">
          {files.map((file) => (
            <div
              key={file.id}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs"
            >
              <FileText className="h-3.5 w-3.5 text-accent" />
              <a href={file.url} target="_blank" rel="noreferrer" className="max-w-[140px] truncate underline" title={file.originalName}>
                {file.originalName}
              </a>
              <span className="text-[10px] text-muted">
                ({(file.sizeBytes / 1024).toFixed(0)} KB)
              </span>
              <button
                type="button"
                onClick={() => void removeFile(file.id)}
                disabled={removingId === file.id || disabled}
                className="text-muted hover:text-danger ml-0.5"
                title="Remove file"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LeadItemFields({
  index,
  register,
  control,
  setValue,
  canRemove,
  onRemove,
  categories,
  products,
  canManageProducts,
}: {
  index: number;
  register: UseFormRegister<FormValues>;
  control: Control<FormValues>;
  setValue: UseFormSetValue<FormValues>;
  canRemove: boolean;
  onRemove: () => void;
  categories: { id: string; name: string; code: string }[];
  products: {
    id: string;
    name: string;
    sku: string;
    categoryId: string;
    categoryName: string;
    variants: {
      id: string;
      materialMasterId: string;
      sku: string;
      displayName: string;
      uom: string;
      specs: Record<string, unknown>;
    }[];
  }[];
  canManageProducts: boolean;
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
    (useWatch({ control, name: `items.${index}.specifications` }) as Record<string, string>) ?? {};
  const uom = useWatch({ control, name: `items.${index}.uom` });
  const quantity = useWatch({ control, name: `items.${index}.quantity` }) ?? "";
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

  const visibleProducts = products.filter(
    (product) => !categoryId || product.categoryId === categoryId,
  );
  const selectedParent = products.find(
    (product) => product.id === parentProductId,
  );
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

  const specsKey = useMemo(() => JSON.stringify(selectedSpecs), [selectedSpecs]);
  const autoEstimatedWeight = useMemo(() => {
    if (!isSpecComplete) return "";
    return (
      estimateLeadItemWeightKg({
        configId: config?.id ?? null,
        uom: uom || "",
        quantity: quantity || "1",
        specs: selectedSpecs,
      }) ?? ""
    );
  }, [config?.id, uom, quantity, specsKey, isSpecComplete, selectedSpecs]);

  useEffect(() => {
    setValue(`items.${index}.estimatedWeight`, autoEstimatedWeight);
  }, [autoEstimatedWeight, index, setValue]);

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
      productionRemarks: "Production Remarks",
      cutProfile: "Cut Profile",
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
      wireDiameterMm: "mm",
      cutLengthMm: "mm",
      innerDiameterMm: "mm",
      outerDiameterMm: "mm",
      capacityLitres: "L",
      weightPerPiece: "kg",
    })[key] ?? "";

  const optionsFor = (key: string) =>
    [
      ...new Set(
        variants
          .map((variant) => variant.specs[key])
          .filter(
            (value) =>
              value !== null &&
              value !== undefined &&
              value !== "" &&
              !isCustomerInputSpecification(key, value),
          )
          .map(String),
      ),
    ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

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
    const missing = missingRequiredSpecFields(config, newSpecs);
    const invalid = invalidNumericSpecFields(config, newSpecs);
    const complete = missing.length === 0 && invalid.length === 0;

    if (complete) {
      const best = findBestVariantForSpecs(variants, newSpecs, config);
      if (best) {
        setValue(`items.${index}.productVariantId`, best.id);
        setValue(`items.${index}.productId`, best.materialMasterId);
        // UOM comes from category mappings (loaded when parentProductId is set).
        if (!uom && allowedUoms.length) {
          const defaultUom =
            allowedUoms.find((row) => row.isDefault)?.symbol || allowedUoms[0]?.symbol || "";
          if (defaultUom) setValue(`items.${index}.uom`, defaultUom);
        }
      }
    } else {
      setValue(`items.${index}.productVariantId`, "");
      setValue(`items.${index}.productId`, "");
    }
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
    const matches = variants.filter((variant) =>
      fallbackSelectorKeys.every(
        (specKey) =>
          String(variant.specs[specKey] ?? "") === String(values[specKey] ?? ""),
      ),
    );
    const exact = matches.length === 1 ? matches[0] : undefined;
    const resolvedValues = exact
      ? Object.fromEntries(
          Object.entries(exact.specs)
            .filter(
              ([specKey, specValue]) =>
                specValue != null &&
                typeof specValue !== "object" &&
                !isCustomerInputSpecification(specKey, specValue),
            )
            .map(([specKey, specValue]) => [specKey, String(specValue)]),
        )
      : values;
    setValue(`items.${index}.specifications`, resolvedValues);
    setValue(`items.${index}.productVariantId`, exact?.id ?? "");
    setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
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
        <LeadField label="Business category">
          <select
            className={fieldClass}
            {...register(`items.${index}.categoryId`, {
              onChange: () => {
                setValue(`items.${index}.productId`, "");
                setValue(`items.${index}.productVariantId`, "");
                setValue(`items.${index}.parentProductId`, "");
                setValue(`items.${index}.specifications`, {});
                setValue(`items.${index}.size`, "");
                setValue(`items.${index}.uom`, "");
              },
            })}
          >
            <option value="">Select</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </LeadField>
        <LeadField label="Material / product">
          <select
            className={fieldClass}
            {...register(`items.${index}.parentProductId`, {
              onChange: (event) => {
                setValue(`items.${index}.productVariantId`, "");
                setValue(`items.${index}.productId`, "");
                setValue(`items.${index}.specifications`, {});
                setValue(`items.${index}.uom`, "");
                const parent = products.find(
                  (product) => product.id === event.target.value,
                );
                if (parent?.variants.length === 1 && !config) {
                  const variant = parent.variants[0];
                  setValue(`items.${index}.productVariantId`, variant.id);
                  setValue(
                    `items.${index}.productId`,
                    variant.materialMasterId,
                  );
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
            {visibleProducts.map((product) => {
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
            {!visibleProducts.length ? (
              <option value="" disabled>
                No matching products
              </option>
            ) : null}
          </select>
          {selectedParent && !variants.length ? (
            <p className="mt-1 text-xs text-muted">
              No specifications available for this product. Please add
              specifications in Product Master.
              {canManageProducts ? (
                <>
                  {" "}
                  <Link
                    className="font-medium text-accent underline"
                    href={`/products/catalog/${selectedParent.id}`}
                  >
                    Manage specifications
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </LeadField>

        {config ? (
          fields.map((field) => {
            const unit = field.unit || specUnit(field.key);
            const labelWithUnit = unit ? `${field.label} (${unit})` : field.label;

            if (field.type === "select" && field.key === "thickness") {
              return (
                <LeadField key={field.key} label={field.label} detail="Choose mm or gauge — Farma chart, both ways">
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
                <LeadField
                  key={field.key}
                  label={field.label}
                  detail="Follows thickness unit — Farma mm ↔ gauge"
                >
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
              return (
                <LeadField key={field.key} label={field.label}>
                  <CreatableSpecSelect
                    fieldName={field.key}
                    fieldLabel={field.label}
                    unit={unit}
                    value={selectedSpecs[field.key] ?? ""}
                    onChange={(val) => handleSpecChange(field.key, val)}
                    options={optionsFor(field.key)}
                    canCreate={canManageProducts}
                    categoryId={categoryId}
                    productId={parentProductId}
                    ariaLabel={`Select or add ${field.label}`}
                  />
                </LeadField>
              );
            }

            if (field.type === "number" && isInchConvertibleSpecKey(field.key)) {
              return (
                <LeadField
                  key={field.key}
                  label={field.label}
                  detail="Choose mm or inch — inch is converted to mm"
                >
                  <LeadDimensionMmField
                    specKey={field.key as "diameter" | "wireDiameterMm" | "innerDiameterMm" | "outerDiameterMm"}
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
                <LeadField key={field.key} label={field.label} className="md:col-span-2">
                  <DesignFilesField
                    files={
                      Array.isArray((selectedSpecs as Record<string, unknown>).designFiles)
                        ? ((selectedSpecs as Record<string, unknown>).designFiles as UploadedDesignFile[])
                        : []
                    }
                    onChange={handleFilesChange}
                  />
                </LeadField>
              );
            }

            return (
              <LeadField key={field.key} label={field.label}>
                <div className="space-y-3">
                  <input
                    className={fieldClass}
                    type="text"
                    placeholder={field.placeholder || (field.key === "designReference" ? "Enter drawing reference" : "")}
                    value={selectedSpecs[field.key] ?? ""}
                    onChange={(event) => handleSpecChange(field.key, event.target.value)}
                  />
                  {field.key === "designReference" ? (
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
                <LeadField
                  key={key}
                  label={specLabel(key)}
                  detail="Choose mm or inch — inch is converted to mm"
                >
                  <LeadDimensionMmField
                    specKey={key as "diameter" | "wireDiameterMm" | "innerDiameterMm" | "outerDiameterMm"}
                    label={specLabel(key)}
                    specs={selectedSpecs}
                    disabled={!selectedParent}
                    onSpecsChange={(next) => {
                      setValue(`items.${index}.specifications`, next);
                      const matches = variants.filter((variant) =>
                        fallbackSelectorKeys.every(
                          (specKey) =>
                            String(variant.specs[specKey] ?? "") === String(next[specKey] ?? ""),
                        ),
                      );
                      const exact = matches.length === 1 ? matches[0] : undefined;
                      setValue(`items.${index}.productVariantId`, exact?.id ?? "");
                      setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
                    }}
                  />
                </LeadField>
              ) : key === "thickness" ? (
                <LeadField
                  key={key}
                  label={specLabel(key)}
                  detail="Choose mm or gauge — Farma chart, both ways"
                >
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
                      const matches = variants.filter((variant) =>
                        fallbackSelectorKeys.every(
                          (specKey) =>
                            String(variant.specs[specKey] ?? "") === String(next[specKey] ?? ""),
                        ),
                      );
                      const exact = matches.length === 1 ? matches[0] : undefined;
                      setValue(`items.${index}.productVariantId`, exact?.id ?? "");
                      setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
                    }}
                  />
                </LeadField>
              ) : key === "width" ? (
                <LeadField
                  key={key}
                  label={specLabel(key)}
                  detail="Follows thickness unit — Farma mm ↔ gauge"
                >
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
                      const matches = variants.filter((variant) =>
                        fallbackSelectorKeys.every(
                          (specKey) =>
                            String(variant.specs[specKey] ?? "") === String(next[specKey] ?? ""),
                        ),
                      );
                      const exact = matches.length === 1 ? matches[0] : undefined;
                      setValue(`items.${index}.productVariantId`, exact?.id ?? "");
                      setValue(`items.${index}.productId`, exact?.materialMasterId ?? "");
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
                    categoryId={categoryId}
                    productId={parentProductId}
                    ariaLabel={`Select or add ${specLabel(key)}`}
                  />
                </LeadField>
              ),
            )}
            {fallbackCustomerInputFields.map(([key, configuredValue]) => {
              const unit = specUnit(key);
              if (isInchConvertibleSpecKey(key)) {
                return (
                  <LeadField
                    key={key}
                    label={specLabel(key)}
                    detail="Choose mm or inch — inch is converted to mm"
                  >
                    <LeadDimensionMmField
                      specKey={key as "diameter" | "wireDiameterMm" | "innerDiameterMm" | "outerDiameterMm"}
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
                  <LeadField
                    key={key}
                    label={specLabel(key)}
                    detail="Choose mm or gauge — Farma chart, both ways"
                  >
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
                  <LeadField
                    key={key}
                    label={specLabel(key)}
                    detail="Follows thickness unit — Farma mm ↔ gauge"
                  >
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
            Choose a complete specification combination that exists for{" "}
            {selectedParent.name}.
            {missingRequired.length > 0 ? (
              <span className="text-warning ml-1">
                (Missing: {missingRequired.join(", ")})
              </span>
            ) : null}
          </p>
        ) : null}

        <LeadField label="Quantity">
          <input
            className={fieldClass}
            {...register(`items.${index}.quantity`)}
          />
        </LeadField>
        <LeadField
          label="UOM"
          detail={
            !parentProductId
              ? "Select a product first"
              : uomsLoading
                ? "Loading allowed units…"
                : allowedUoms.length
                  ? "From category UOM configuration"
                  : "No category UOMs configured"
          }
        >
          <select
            className={`${fieldClass} ${!isSpecComplete || !allowedUoms.length ? "bg-muted/50 cursor-not-allowed opacity-75" : ""}`}
            disabled={!isSpecComplete || !allowedUoms.length || uomsLoading}
            value={uom || ""}
            onChange={(event) => setValue(`items.${index}.uom`, event.target.value)}
          >
            <option value="">
              {!parentProductId
                ? "Select product first"
                : !isSpecComplete
                  ? "Complete specification first"
                  : uomsLoading
                    ? "Loading…"
                    : "Select UOM"}
            </option>
            {allowedUoms.map((row) => (
              <option key={row.id} value={row.symbol}>
                {row.symbol}
                {row.isDefault ? " (default)" : ""} — {row.name}
              </option>
            ))}
          </select>
        </LeadField>
        <LeadField
          label="Est. weight (kg)"
          detail={isSpecComplete ? "Auto from qty, UOM & dimensions (SS ~8 g/cm³)" : undefined}
        >
          <input
            className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
            placeholder={isSpecComplete ? "Calculating…" : "Complete specification first"}
            readOnly
            disabled={!isSpecComplete}
            value={autoEstimatedWeight}
          />
        </LeadField>
        <LeadField
          label="Required delivery"
          detail="Customer demand for this product"
        >
          <input
            className={fieldClass}
            type="date"
            disabled={!isSpecComplete}
            {...register(`items.${index}.requiredDeliveryDate`)}
          />
        </LeadField>
        <LeadField
          label="Promised delivery"
          detail="Company commitment for this product"
        >
          <input
            className={fieldClass}
            type="date"
            disabled={!isSpecComplete}
            {...register(`items.${index}.promisedDeliveryDate`)}
          />
        </LeadField>
        {isItemPromisedLate ? (
          <div className="rounded-lg border border-red-700 bg-red-600 p-3 text-sm text-white md:col-span-4">
            <span className="font-semibold">Notice:</span> Promised delivery ({itemPromisedDeliveryDate}) is later than required delivery ({itemRequiredDeliveryDate}) for this product.
          </div>
        ) : null}
        <LeadField label="Description" className="md:col-span-2">
          <input
            className={fieldClass}
            placeholder="Short description"
            {...register(`items.${index}.description`)}
          />
        </LeadField>
        <LeadField label="Remarks" className="md:col-span-2">
          <input
            className={fieldClass}
            placeholder="Optional"
            {...register(`items.${index}.remarks`)}
          />
        </LeadField>
        {SHOW_LEAD_ITEM_MFG_COMMERCIAL ? (
          <details className="md:col-span-4 rounded-lg border border-border/80 bg-muted/10 px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium text-muted">
              Manufacturing & commercial details (optional)
            </summary>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <LeadField label="Grade (mfg)">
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
              <LeadField label="Pricing basis">
                <select className={fieldClass} {...register(`items.${index}.pricingBasis`)}>
                  <option value="">—</option>
                  <option value="PER_KG">Per kg</option>
                  <option value="PER_PIECE">Per piece</option>
                </select>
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
  products,
  categories,
  uoms,
  canManageProducts,
}: {
  customers: LeadFormCustomer[];
  employees: { id: string; name: string }[];
  defaultAssigneeId?: string;
  products: {
    id: string;
    name: string;
    sku: string;
    categoryId: string;
    categoryName: string;
    variants: {
      id: string;
      materialMasterId: string;
      sku: string;
      displayName: string;
      uom: string;
      specs: Record<string, unknown>;
    }[];
  }[];
  categories: { id: string; name: string; code: string }[];
  uoms: { id: string; symbol: string }[];
  canManageProducts: boolean;
}) {
  const { error, success, pending } = usePost();
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateMatch[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [draftRestoredAt, setDraftRestoredAt] = useState<number | null>(null);
  const draftReadyRef = useRef(false);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestFormValuesRef = useRef<FormValues | null>(null);
  const router = useRouter();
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
      attendedById: "",
      result: "PENDING",
      resultReason: "",
      officeRemarks: "",
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  useEffect(() => {
    const draft = readLeadDraft();
    if (draft) {
      form.reset(draft.values);
      latestFormValuesRef.current = draft.values;
      setDraftRestoredAt(draft.savedAt);
    }
    draftReadyRef.current = true;
  }, [form]);

  useEffect(() => {
    const saveNow = (values: FormValues) => {
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      writeLeadDraft(values);
    };

    const subscription = form.watch((values) => {
      const nextValues = values as FormValues;
      latestFormValuesRef.current = nextValues;
      if (!draftReadyRef.current) return;
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = setTimeout(() => {
        writeLeadDraft(nextValues);
        draftSaveTimerRef.current = null;
      }, 350);
    });

    const flushDraft = () => {
      if (latestFormValuesRef.current) saveNow(latestFormValuesRef.current);
    };
    window.addEventListener("pagehide", flushDraft);

    return () => {
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      window.removeEventListener("pagehide", flushDraft);
      subscription.unsubscribe();
    };
  }, [form]);

  const result = useWatch({ control: form.control, name: "result" });
  const priority = useWatch({ control: form.control, name: "priority" });
  const selectedCustomerId = useWatch({ control: form.control, name: "customerId" });
  const selectedCustomer = customers.find((row) => row.id === selectedCustomerId) ?? null;

  function applyCustomerSelection(customerId: string) {
    form.setValue("customerId", customerId);
    setDuplicateMatches([]);
    if (!customerId) {
      form.setValue("contactPerson", "");
      form.setValue("contactDesignation", "");
      form.setValue("companyName", "");
      form.setValue("phone", "");
      form.setValue("email", "");
      form.setValue("address", "");
      form.setValue("gstin", "");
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
  }

  function discardDraft() {
    draftReadyRef.current = false;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    clearLeadDraft();
    form.reset();
    setDraftRestoredAt(null);
    draftReadyRef.current = true;
  }

  async function submitLead(values: FormValues, forceCreate = false) {
        const incompleteSelection = values.items.findIndex(
          (line) =>
            line.parentProductId && (!line.productVariantId || !line.productId),
        );
        if (incompleteSelection >= 0) {
          form.setError(`items.${incompleteSelection}.productVariantId`, {
            type: "validate",
            message: "Select a valid saved specification combination.",
          });
          return;
        }
        const normalizeQty = (raw: string) => {
          const trimmed = raw.trim();
          return /^\d+(\.\d{1,3})?$/.test(trimmed) ? trimmed : "1";
        };
        const gstinRaw = values.gstin.trim().toUpperCase();
        if (gstinRaw.length > 0 && gstinRaw.length !== 15) {
          form.setError("gstin", {
            type: "validate",
            message: "Enter a valid 15-character GSTIN or leave blank.",
          });
          toast.error("Enter a valid 15-character GSTIN or leave blank.");
          return;
        }
        const mappedItems = values.items.map((line) => ({
          categoryId: line.categoryId || undefined,
          productId: line.productId || undefined,
          parentProductId: line.parentProductId || undefined,
          productVariantId: line.productVariantId || undefined,
          specifications: line.specifications,
          size: line.size || undefined,
          quantity: normalizeQty(line.quantity),
          uom: line.uom?.trim() || defaultUom,
          estimatedWeight: line.estimatedWeight || undefined,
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
          finish: line.finish || undefined,
          sizeOrCapacity: line.sizeOrCapacity || undefined,
          packing: line.packing || undefined,
          logoRequired: line.logoRequired || undefined,
          artworkUrl: line.artworkUrl || undefined,
          pricingBasis: line.pricingBasis || undefined,
          requiredDeliveryDate: line.requiredDeliveryDate?.trim() || undefined,
          promisedDeliveryDate: line.promisedDeliveryDate?.trim() || undefined,
        }));
        const filledItems = mappedItems.filter(
          (line) => line.productId || line.itemDescription || line.size,
        );

        const payload = {
          queryDate: values.queryDate || undefined,
          queryTime:
            values.queryDate && values.queryTime
              ? `${values.queryDate}T${values.queryTime}`
              : undefined,
          contactPerson: values.contactPerson,
          contactDesignation: values.contactDesignation || undefined,
          customerName: values.contactPerson,
          phone: values.phone,
          email: values.email || undefined,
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
          createAnyway: forceCreate || undefined,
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
      const response = await fetch("/api/v1/leads", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify(payload),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        const err = json?.error;
        if (err?.code === "DUPLICATE_CANDIDATES" && Array.isArray(err.details?.matches)) {
          setDuplicateMatches(err.details.matches as DuplicateMatch[]);
          toast.error(err.message ?? "Possible duplicate found.");
          return;
        }
        toast.error(err?.message ?? "Could not create lead.");
        return;
      }
      setDuplicateMatches([]);
      idempotencyKeyRef.current = crypto.randomUUID();
      draftReadyRef.current = false;
      if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      clearLeadDraft();
      toast.success("Lead created.");
      router.push("/leads");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit((values) => void submitLead(values, false))}
    >
      {draftRestoredAt ? (
        <div className="flex flex-col gap-3 rounded-xl border border-info-border bg-info-soft px-4 py-3 text-sm text-info sm:flex-row sm:items-center sm:justify-between">
          <p>
            Unsaved lead draft restored from {new Date(draftRestoredAt).toLocaleString()}.
          </p>
          <button
            type="button"
            className="btn-secondary h-9 shrink-0 px-3 text-xs"
            onClick={discardDraft}
          >
            Discard draft
          </button>
        </div>
      ) : null}
      <SectionCard
        step={1}
        title="Query & customer information"
        detail="Pick an existing customer to autofill details, or enter a new one."
      >
        <div className="grid gap-4 md:grid-cols-3">
          <LeadField
            label="Customer"
            detail={
              selectedCustomer
                ? "autofilled — edit if needed"
                : "search by name, phone, email, or company — or leave as new customer"
            }
            className="md:col-span-3"
          >
            <CustomerSearchSelect
              value={selectedCustomerId}
              onChange={applyCustomerSelection}
              customers={customers}
            />
          </LeadField>
          <LeadField label="Date">
            <input
              className={fieldClass}
              type="date"
              {...form.register("queryDate")}
            />
          </LeadField>
          <LeadField label="Time">
            <input
              className={fieldClass}
              type="time"
              {...form.register("queryTime")}
            />
          </LeadField>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <LeadField label="Contact person" required>
            <input
              className={fieldClass}
              placeholder="Full name"
              required
              {...form.register("contactPerson")}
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
          <LeadField label="GSTIN" detail="optional, 15 characters">
            <input
              className={fieldClass}
              placeholder="22AAAAA0000A1Z5"
              maxLength={15}
              {...form.register("gstin")}
            />
          </LeadField>
          <LeadField label="Mobile" required>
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
              placeholder="10-digit number"
              required
              {...form.register("phone", {
                validate: (value) => !value || /^[6-9]\d{9}$/.test(value) || "Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.",
              })}
            />
          </LeadField>
          <LeadField label="Email">
            <input
              className={fieldClass}
              type="email"
              inputMode="email"
              pattern="[^\\s@]+@[^\\s@]+"
              placeholder="name@company.com"
              {...form.register("email", {
                validate: (value) => !value || /^[^\s@]+@[^\s@]+$/.test(value) || "Enter a valid email address containing @.",
              })}
            />
          </LeadField>
        </div>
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
          <LeadField label="Source">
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

      <SectionCard
        step={2}
        title="Requested materials & specifications"
        detail="What they need, specs, and per-product delivery dates."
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
              categories={categories}
              products={products}
              canManageProducts={canManageProducts}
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

      {duplicateMatches.length ? (
        <div className="space-y-3">
          <LeadPossibleDuplicates matches={duplicateMatches} />
          <button
            type="button"
            className="inline-flex h-10 items-center rounded-[10px] border border-amber-400 bg-amber-50 px-4 text-sm font-semibold text-amber-900"
            disabled={submitting}
            onClick={() => void submitLead(form.getValues(), true)}
          >
            Create anyway
          </button>
        </div>
      ) : null}

      <FormFeedback error={error} success={success} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">
          <span className="text-danger">*</span> Required field
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/leads" className="btn-secondary h-11 px-5">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || pending}
            className="inline-flex h-11 items-center justify-center rounded-[10px] bg-info px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting || pending ? "Saving…" : "Create lead"}
          </button>
        </div>
      </div>
    </form>
  );
}
