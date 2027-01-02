import { TransferLeadForm } from "@/components/leads/transfer-lead-form";
import { canTransferLead, isRecipient, hasLeadControl } from "@/modules/leads/access";
import { transferOptions } from "@/modules/leads/transfer";
import { SaveLead } from "@/components/leads/lead-view-tools";
import { LeadWork } from "@/components/leads/lead-work";
import { listLeadTaskAssignees, listLeadWork } from "@/modules/leads/work";
import { isOpenLeadStatus } from "@/modules/leads/follow-up";
import { LeadSections } from "@/components/leads/lead-sections";
import { parseSpecifications } from "@/modules/leads/parse-specifications";
import { CreateDialog } from "@/components/create-dialog";
import { LeadStageTracker } from "@/components/leads/lead-stage-tracker";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LeadDetailActions } from "@/components/leads/lead-detail-actions";
import { itemPricingVersion } from "@/modules/leads/quotations/pricing-guard";
import { LeadRequestedItemsPanel } from "@/components/leads/lead-requested-items-panel";
import {
  DetailActionLink,
  FieldGrid,
  KeyValueList,
  SectionCard,
  StatusBadge,
  StatusHistoryList,
  Timeline,
} from "@/components/detail";
import { DeskPageLabel } from "@/components/desk-page-label";
import { LeadDetailHeader } from "@/components/leads/lead-detail-header";
import { plantIdsForSession, requirePage } from "@/lib/access";
import { normalizeProductGst } from "@/lib/domain/gst";
import {
  ALWAYS_HIDDEN_SPEC_KEYS,
  resolveProductFieldConfig,
} from "@/lib/domain/product-spec-fields";
import { estimateEditedLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";
import { formatDate, labelFor, when } from "@/lib/format";
import {
  computeFinalAmountInclusiveOfGst,
  computeTaxableFromWeight,
} from "@/modules/leads/quotations/pricing";
import { LeadStaleBadge } from "@/components/leads/lead-follow-up-badges";
import { isFollowUpOverdue, leadStaleLevel } from "@/modules/leads/follow-up";
import { Suspense } from "react";
import { LeadQuotationsDialog } from "@/components/leads/lead-quotations-dialog";
import { LeadQuotationsPanel } from "@/components/leads/lead-quotations-panel";
import { isAdminSession } from "@/lib/rbac/authz";
import { LeadSentQuotationDownloads } from "@/components/leads/lead-sent-quotation-downloads";
import { SpecConversionCell } from "@/components/leads/spec-conversion-cell";
import {
  diameterDisplayToken,
  dimensionsDisplayText,
  catalogNumberDisplayParts,
  inchDimensionDisplayParts,
  INCH_CONVERTIBLE_SPEC_KEYS,
  isInchConvertibleSpecKey,
  lengthDisplayToken,
  thicknessDisplayParts,
  widthDisplayToken,
} from "@/lib/domain/dimension-units";
import { listSentQuotationsForLead } from "@/modules/leads/quotations/queries";
import { materialAvailableQtyMap } from "@/modules/leads/stock-check";
import { customerTypeLabel, isCashCustomer } from "@/modules/customers/customer-type";
import { lostReasonLabel } from "@/modules/leads/lost-reason";
import {
  leadCanConvert,
  leadCanVerify,
  leadPriorityLabel,
} from "@/modules/leads/status";
import { prisma } from "@/db";
import { extractLaserCostingFromSpecs } from "@/lib/domain/laser-cut-costing";
import { designFilesForLeadItem } from "@/modules/leads/design-files-for-item";
import { repairLeadDesignFileLinks } from "@/modules/leads/repair-lead-design-files";
import { leadDetail } from "@/modules/leads/queries";
import { listCategories, listSalesOrderProducts } from "@/lib/queries";

type SpecRecord = Record<string, unknown>;

function cleanValue(value: unknown): string {
  if (value == null || value === "") return "—";
  if (typeof value === "string" || typeof value === "number")
    return String(value);
  if (Array.isArray(value))
    return (
      value
        .map(cleanValue)
        .filter((part) => part !== "—")
        .join(", ") || "—"
    );
  return (
    Object.entries(value as SpecRecord)
      .map(([key, part]) => `${labelFor(key)}: ${cleanValue(part)}`)
      .join(" · ") || "—"
  );
}

function specLabel(key: string) {
  const labels: Record<string, string> = {
    designForm: "Design form",
    design_form: "Design form",
    dimensions: "Dimensions",
    drawingReference: "Drawing reference",
    drawing_reference: "Drawing reference",
    productSku: "Product SKU",
    sku: "Product SKU",
    compatibleUtensilType: "Compatible utensil type",
    productName: "Product name",
    grade: "Grade",
    thickness: "Thickness",
    finish: "Finish",
    width: "Width",
    length: "Length",
    breadth: "Breadth",
    diameter: "Diameter",
    size: "Size",
    unitWeight: "Unit weight",
    weightPerPiece: "Weight per piece",
    categoryName: "Category",
    notes: "Notes",
  };
  return labels[key] ?? labelFor(key);
}

type LeadItemSpecRow = {
  specs: SpecRecord;
  description: string;
  dimensions: string;
  sku: string;
  grade: string;
  thickness: string;
  mfgFinish: string | null;
  mfgSizeOrCapacity: string | null;
  mfgPacking: string | null;
  mfgLogoRequired: boolean;
  mfgArtworkUrl: string | null;
  mfgPricingBasis: string | null;
  mfgInStock: boolean | null;
  mfgLeadDays: number | null;
};

function collectLeadItemSpecEntries(row: LeadItemSpecRow) {
  const specs = row.specs;
  const picked: { label: string; value: string }[] = [];
  const add = (label: string, value: unknown) => {
    if (value != null && value !== "")
      picked.push({ label, value: cleanValue(value) });
  };
  add("Design form", specs.designForm ?? specs.design_form ?? specs.form);
  add("Dimensions", specs.dimensions ?? row.dimensions);
  add("Drawing reference", specs.drawingReference ?? specs.drawing_reference);
  add(
    "Compatible utensil type",
    specs.compatibleUtensilType ?? specs.compatible_utensil_type,
  );
  add(
    "Product name",
    specs.productName ?? specs.product_name ?? row.description,
  );
  add("Finish", row.mfgFinish ?? specs.finish);
  add("Size / capacity", row.mfgSizeOrCapacity);
  add("Packing", row.mfgPacking);
  if (row.mfgLogoRequired) add("Logo required", "Yes");
  add("Artwork URL", row.mfgArtworkUrl);
  if (row.mfgPricingBasis)
    add(
      "Pricing basis",
      row.mfgPricingBasis === "PER_KG" ? "Per kg" : "Per pcs",
    );
  if (row.mfgInStock != null)
    add("Fulfillment", row.mfgInStock ? "In stock" : "Must produce");
  if (row.mfgLeadDays != null) add("Est. lead time (days)", row.mfgLeadDays);
  add("Grade", row.grade !== "—" ? row.grade : specs.grade);
  add("Thickness", row.thickness !== "—" ? row.thickness : specs.thickness);
  add("Width", widthDisplayToken(specs));
  add("Length", lengthDisplayToken(specs));
  add("Diameter", diameterDisplayToken("diameter", specs));
  const omitted = new Set([
    "designForm",
    "design_form",
    "form",
    "dimensions",
    "drawingReference",
    "drawing_reference",
    "productSku",
    "requestedSku",
    "ratePending",
    "sku",
    "compatibleUtensilType",
    "compatible_utensil_type",
    "productName",
    "product_name",
    "variantDisplayName",
    "categoryId",
    "categoryName",
    "notes",
    "width",
    "length",
    "size",
    "grade",
    "thickness",
    "finish",
    ...ALWAYS_HIDDEN_SPEC_KEYS,
  ]);
  for (const [key, value] of Object.entries(specs)) {
    if (omitted.has(key) || value == null || value === "") continue;
    if (isInchConvertibleSpecKey(key) && key !== "length" && key !== "diameter") {
      const token = diameterDisplayToken(key, specs);
      if (token) add(specLabel(key), token);
      continue;
    }
    add(specLabel(key), value);
  }
  return picked;
}

function formatItemDimensions(
  specs: SpecRecord,
  item: {
    product?: { width?: unknown; length?: unknown } | null;
    sizeOrCapacity?: string | null;
  },
) {
  const parts: string[] = [];
  const widthGaugeLabel =
    specs.thicknessInputUnit === "gauge" ? widthDisplayToken(specs) : "";
  const width = widthGaugeLabel || (specs.width ?? item.product?.width);
  const lengthLabel =
    specs.lengthInputUnit === "inch" || specs.lengthEnteredMm ? lengthDisplayToken(specs) : "";
  const length = lengthLabel || (specs.length ?? item.product?.length);
  const diameterInchLabel =
    specs.diameterInputUnit === "inch" ? diameterDisplayToken("diameter", specs) : "";
  const diameter = diameterInchLabel || specs.diameter;
  const size = specs.size ?? item.sizeOrCapacity;
  if (width != null && width !== "" && length != null && length !== "")
    parts.push(`${cleanValue(width)} × ${cleanValue(length)}`);
  else if (width != null && width !== "") parts.push(`W ${cleanValue(width)}`);
  else if (length != null && length !== "")
    parts.push(`L ${cleanValue(length)}`);
  if (diameter != null && diameter !== "")
    parts.push(`Ø ${cleanValue(diameter)}`);
  if (size != null && size !== "" && parts.length === 0)
    parts.push(cleanValue(size));
  if (specs.dimensions != null && specs.dimensions !== "" && parts.length === 0) {
    const withUnit = dimensionsDisplayText(specs);
    return withUnit !== "—" ? withUnit : cleanValue(specs.dimensions);
  }
  return parts.length ? parts.join(" · ") : "—";
}

function primaryInchDimensionKey(specs: SpecRecord): string | null {
  for (const key of INCH_CONVERTIBLE_SPEC_KEYS) {
    if (specs[key] != null && specs[key] !== "") return key;
    const unitKey = `${key}InputUnit`;
    if (specs[unitKey] === "inch") return key;
  }
  return null;
}

function specCell(entries: { label: string; value: string }[]) {
  if (!entries.length) return "—";
  return (
    <ul className="m-0 min-w-[140px] list-none space-y-0.5 p-0">
      {entries.map((entry, index) => (
        <li key={`${entry.label}-${index}`} className="leading-snug">
          <span className="text-[var(--detail-muted)]">{entry.label}:</span>{" "}
          <span className="font-semibold">{entry.value}</span>
        </li>
      ))}
    </ul>
  );
}

function catalogSpecUnit(
  config: ReturnType<typeof resolveProductFieldConfig>,
  key: string,
) {
  return config?.fields.find((field) => field.key === key)?.unit ?? null;
}

function specsAlreadyInColumns(
  row: LeadItemSpecRow & {
    finish: string;
    packing: string;
    diameter: string;
    lengthCatalogUnit?: string | null;
  },
) {
  const skip = new Set<string>(["Product name"]);
  if (row.grade && row.grade !== "—") skip.add("Grade");
  if (row.thickness && row.thickness !== "—") skip.add("Thickness");
  if (row.dimensions && row.dimensions !== "—") skip.add("Dimensions");
  if (row.finish && row.finish !== "—") skip.add("Finish");
  if (row.packing && row.packing !== "—") skip.add("Packing");
  if (row.diameter && row.diameter !== "—") skip.add("Diameter");
  const lengthToken = lengthDisplayToken(row.specs, {
    catalogUnit: row.lengthCatalogUnit,
  });
  const lengthShown =
    lengthToken ||
    (row.specs.length == null ? "" : cleanValue(row.specs.length));
  // Length has its own card column whenever a value exists.
  if (lengthShown) skip.add("Length");
  if (row.specs.breadth != null && row.specs.breadth !== "") skip.add("Breadth");
  return skip;
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ open?: string }>;
}) {
  const session = await requirePage("lead.view");
  const plantIds = await plantIdsForSession(session);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const autoOpenSalesOrder = query.open === "sales-order";
  const lead = await leadDetail(id, plantIds, session);
  if (!lead) notFound();
  const canControl = hasLeadControl(session, lead);
  const received = isRecipient(session, lead);
  const canManage = canControl && (received || session.permissions.has("lead.manage"));
  const canTransfer = canManage && canTransferLead(session, lead) && !["DRAFT", "DISCARDED"].includes(lead.status);
  const recipients = canTransfer ? await transferOptions(lead.plantId, lead.createdById, lead.transfers.map(row => row.userId)) : [];

  /** Success create already raised quote ± SO — detail is read-only for conversion CTAs. */
  const dealClosed = Boolean(lead.salesOrder) || lead.status === "CONVERTED";
  const canConvert =
    !dealClosed &&
    (canControl && (received || session.permissions.has("lead.convert"))) &&
    leadCanConvert(lead.status) &&
    lead.items.length > 0;
  const fulfillmentPreviewStatuses = [
    "QUOTATION_SENT",
    "NEGOTIATION",
    "SAMPLE_APPROVAL",
    "VERIFIED",
  ] as const;
  const showFulfillmentPreview =
    !dealClosed &&
    fulfillmentPreviewStatuses.includes(
      lead.status as (typeof fulfillmentPreviewStatuses)[number],
    ) &&
    (canManage ||
      (canControl && (received || session.permissions.has("lead.convert"))));
  const needsSalesProducts = canConvert || showFulfillmentPreview;
  const showLeadPipelineActions =
    !dealClosed &&
    (canManage ||
      (canControl && (received || session.permissions.has("lead.verify"))) ||
      (canControl && (received || session.permissions.has("lead.convert"))));
  const canManageQuotations =
    !dealClosed && canManage;
  const canApproveQuotations =
    !dealClosed && session.permissions.has("quotation.approve");
  const priceBookToday = new Date();
  priceBookToday.setUTCHours(0, 0, 0, 0);

  const published = !["DRAFT", "DISCARDED"].includes(lead.status);
  const canSchedule = session.permissions.has("dashboard.view");
  const taskAssignees = canSchedule && canManage && published && isOpenLeadStatus(lead.status)
    ? await listLeadTaskAssignees(session, lead.plantId) : [];
  const [sentQuotations, salesProducts, categories, saved, work, quotePriceBooks] = await Promise.all([
    listSentQuotationsForLead(lead.id, session),
    needsSalesProducts ? listSalesOrderProducts(plantIds) : Promise.resolve([]),
    listCategories(plantIds),
    published ? prisma.savedLead.findUnique({
      where: { userId_leadId: { userId: session.userId, leadId: id } }, select: { leadId: true },
    }) : null,
    published && canSchedule ? listLeadWork(id, lead.plantId, session.userId, isAdminSession(session)) : [],
    canManageQuotations
      ? prisma.priceBook.findMany({
          where: { plantId: { in: plantIds }, active: true, AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: priceBookToday } }] }, { OR: [{ validUntil: null }, { validUntil: { gte: priceBookToday } }] }] },
          include: { entries: { select: { materialId: true, uom: true, minQty: true, maxQty: true, unitPrice: true, discountPct: true } } },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const productStock: Record<string, number> = {};
  if (needsSalesProducts && salesProducts.length) {
    const stockByProduct = await materialAvailableQtyMap(
      prisma,
      lead.plantId,
      salesProducts.map((product) => product.id),
    );
    for (const [productId, qty] of stockByProduct)
      productStock[productId] = qty;
  }
  const categoryNames = new Map(
    categories.map((category) => [category.id, category.name]),
  );
  const rows = lead.items.map((item) => {
    const specs = parseSpecifications(item.specifications);
    const fieldConfig = resolveProductFieldConfig(
      item.parentProduct ?? item.product,
    );
    const lengthCatalogUnit = catalogSpecUnit(fieldConfig, "length");
    const breadthCatalogUnit = catalogSpecUnit(fieldConfig, "breadth");
    const categoryId =
      typeof specs.categoryId === "string" ? specs.categoryId : "";
    const dimensions = formatItemDimensions(specs, item);
    const sku = cleanValue(
      specs.requestedSku ??
        item.productVariant?.sku ??
        item.product?.code ??
        specs.productSku ??
        specs.sku,
    );
    const finish = cleanValue(item.finish ?? specs.finish);
    const packing = cleanValue(item.packing);
    const diameterKey = primaryInchDimensionKey(specs);
    const diameterPlain =
      diameterKey &&
      diameterKey !== "length" &&
      specs[diameterKey] != null &&
      specs[diameterKey] !== ""
        ? cleanValue(specs[diameterKey])
        : "—";
    const thicknessParts = thicknessDisplayParts(
      specs,
      item.gaugeThicknessMm?.toString() ?? item.product?.thickness?.toString(),
    );
    const diameterParts =
      diameterKey && diameterKey !== "length"
        ? inchDimensionDisplayParts(diameterKey, specs)
        : null;
    const lengthParts =
      specs.length != null && specs.length !== ""
        ? inchDimensionDisplayParts("length", specs, {
            catalogUnit: lengthCatalogUnit,
          })
        : specs.lengthInputUnit === "inch"
          ? inchDimensionDisplayParts("length", specs, {
              catalogUnit: lengthCatalogUnit,
            })
          : null;
    const breadthParts = breadthCatalogUnit === "inch"
      ? inchDimensionDisplayParts("breadth", specs, { catalogUnit: breadthCatalogUnit })
      : catalogNumberDisplayParts(specs.breadth, breadthCatalogUnit);
    const baseRow: LeadItemSpecRow = {
      specs,
      description: String(
        item.parentProduct?.name ??
          item.product?.name ??
          (typeof specs.productName === "string" ? specs.productName : null) ??
          item.itemDescription ??
          "—",
      ),
      dimensions,
      sku,
      grade: cleanValue(item.mfgGrade ?? specs.grade ?? item.product?.grade),
      thickness:
        thicknessParts?.converted?.replace(/^Converted:\s*/i, "") ??
        cleanValue(
          item.gaugeThicknessMm?.toString() ??
            specs.thickness ??
            item.product?.thickness?.toString(),
        ),
      mfgFinish: item.finish,
      mfgSizeOrCapacity: item.sizeOrCapacity,
      mfgPacking: item.packing,
      mfgLogoRequired: item.logoRequired,
      mfgArtworkUrl: item.artworkUrl,
      mfgPricingBasis: item.pricingBasis,
      mfgInStock: item.inStock,
      mfgLeadDays: item.estimatedLeadTimeDays,
    };
    const cutProfile = typeof specs.cutProfile === "string" ? specs.cutProfile.trim() : "";
    const otherProfile = typeof specs.cutProfileOther === "string" ? specs.cutProfileOther.trim() : "";
    const profile = !cutProfile || cutProfile.toLowerCase() === "other"
      ? otherProfile || cutProfile
      : cutProfile;
    const allSpecs = profile
      ? [{ label: "Cut profile", value: profile }]
      : "laserCosting" in specs ? [] : collectLeadItemSpecEntries(baseRow);
    const skipLabels = specsAlreadyInColumns({
      ...baseRow,
      finish,
      packing,
      diameter: diameterPlain,
      lengthCatalogUnit,
    });
    const inlineSpecs = allSpecs.filter(
      (entry) => !skipLabels.has(entry.label),
    );
    return {
      category:
        item.product?.productCategory?.name ??
        (typeof specs.categoryName === "string"
          ? specs.categoryName
          : categoryNames.get(categoryId)) ??
        "—",
      description: baseRow.description,
      grade: baseRow.grade,
      thickness: baseRow.thickness,
      dimensions,
      sku,
      finish,
      diameterPlain,
      diameterParts,
      lengthParts,
      breadthParts,
      thicknessParts,
      packing,
      inlineSpecs: inlineSpecs.length ? specCell(inlineSpecs) : null,
      quantity: item.quantity.toString(),
      uom: item.uom,
      weight: cleanValue(
        estimateEditedLeadItemWeightKg({
          configId:
            resolveProductFieldConfig(item.parentProduct ?? item.product)?.id ??
            null,
          uom: item.uom,
          quantity: item.quantity.toString(),
          baseSpecs: specs,
          fields: {},
        }) ?? "",
      ),
      pricingBasis: item.pricingBasis,
      priceOffered: item.priceOffered?.toString() ?? "",
      gstPercent: normalizeProductGst(
        item.parentProduct?.gstPercent?.toString() ??
          item.product?.taxRate?.toString(),
      ),
      requiredDelivery: item.requiredDeliveryDate
        ? formatDate(item.requiredDeliveryDate)
        : item.expectedDeliveryDate
          ? formatDate(item.expectedDeliveryDate)
          : "—",
      promisedDelivery: item.promisedDeliveryDate
        ? formatDate(item.promisedDeliveryDate)
        : "—",
    };
  });
  const formatPrice = (value: string) => (value ? `₹${value}` : "—");
  /** Qty × offer rate + GST (piece / demand quantity basis). */
  const formatAmountInclGstPcs = (qty: string, rate: string, gstPercent: string) => {
    if (!rate.trim()) return "—";
    const q = Number(qty);
    const r = Number(rate);
    if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(r) || r < 0) return "—";
    const final = computeFinalAmountInclusiveOfGst((q * r).toFixed(2), gstPercent);
    return final ? formatPrice(final) : "—";
  };
  /** Estimated weight × offer rate + GST. */
  const formatAmountInclGstKg = (
    totalWeightKg: string | undefined,
    rate: string,
    gstPercent: string,
  ) => {
    if (!rate.trim()) return "—";
    const taxable = computeTaxableFromWeight(totalWeightKg, rate);
    if (taxable == null) return "—";
    const final = computeFinalAmountInclusiveOfGst(taxable, gstPercent);
    return final ? formatPrice(final) : "—";
  };
  const canEditCustomer =
    canManage && lead.status !== "DRAFT";
  const canEditRequestedItems =
    canManage &&
    (lead.result ?? "PENDING").toUpperCase() === "PENDING" &&
    lead.status !== "CONVERTED" &&
    !lead.salesOrder;

  const deletions = await prisma.auditEvent.findMany({
    where: { resource: "lead", resourceId: lead.id, action: "lead.item_deleted" },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true, payload: true, reason: true, userId: true },
  });
  const editableItems = lead.items.map((item, index) => {
    const row = rows[index]!;
    const specs = parseSpecifications(item.specifications);
    const thicknessEdit =
      item.gaugeThicknessMm?.toString() ||
      (typeof specs.thicknessConvertedMm === "string"
        ? specs.thicknessConvertedMm
        : "") ||
      (typeof specs.thickness === "string" ? specs.thickness : "") ||
      "";
    const diameterEdit =
      row.diameterPlain && row.diameterPlain !== "—"
        ? row.diameterPlain
        : specs.diameter != null && specs.diameter !== ""
          ? String(specs.diameter)
          : "";
    const weightConfig = resolveProductFieldConfig(
      item.parentProduct ?? {
        sku:
          typeof specs.productSku === "string"
            ? specs.productSku
            : (item.product?.code ?? ""),
        name:
          typeof specs.productName === "string"
            ? specs.productName
            : (item.product?.name ?? ""),
      },
    );
    const editableFields = {
      grade: row.grade === "—" ? "" : row.grade,
      thickness: thicknessEdit,
      finish: row.finish === "—" ? "" : row.finish,
      width:
        specs.width != null && specs.width !== "" ? String(specs.width) : "",
      length:
        specs.length != null && specs.length !== "" ? String(specs.length) : "",
      diameter: diameterEdit,
      sizeMm:
        specs.sizeMm != null && specs.sizeMm !== "" ? String(specs.sizeMm) : "",
      breadth:
        specs.breadth != null && specs.breadth !== ""
          ? String(specs.breadth)
          : "",
      outerDiameterMm:
        specs.outerDiameterMm != null && specs.outerDiameterMm !== ""
          ? String(specs.outerDiameterMm)
          : "",
      wireDiameterMm:
        specs.wireDiameterMm != null && specs.wireDiameterMm !== ""
          ? String(specs.wireDiameterMm)
          : "",
      cutLengthMm:
        specs.cutLengthMm != null && specs.cutLengthMm !== ""
          ? String(specs.cutLengthMm)
          : "",
      crossSection:
        specs.crossSection != null && specs.crossSection !== ""
          ? String(specs.crossSection)
          : "",
      cutProfile:
        specs.cutProfile != null && specs.cutProfile !== ""
          ? String(specs.cutProfile)
          : "",
    };
    const liveWeight =
      estimateEditedLeadItemWeightKg({
        configId: weightConfig?.id ?? null,
        uom: row.uom,
        quantity: row.quantity,
        baseSpecs: specs,
        fields: editableFields,
      }) ?? "";

    return {
      id: item.id,
      category: row.category,
      notes: item.notes ?? "",
      description: row.description === "—" ? "" : row.description,
      sku: row.sku === "—" ? "" : row.sku,
      ...editableFields,
      packing: row.packing === "—" ? "" : row.packing,
      quantity: row.quantity,
      uom: row.uom,
      pricingVersion: itemPricingVersion(item),
      offerRate: row.priceOffered,
      pricingBasis: row.pricingBasis,
      gstPercent: `${row.gstPercent}%`,
      amountInclGstPcs: formatAmountInclGstPcs(
        row.quantity,
        row.priceOffered,
        row.gstPercent,
      ),
      amountInclGstKg: formatAmountInclGstKg(
        liveWeight || (row.weight === "—" ? undefined : row.weight),
        row.priceOffered,
        row.gstPercent,
      ),
      requiredDeliveryDate: item.requiredDeliveryDate
        ? item.requiredDeliveryDate.toISOString().slice(0, 10)
        : item.expectedDeliveryDate
          ? item.expectedDeliveryDate.toISOString().slice(0, 10)
          : "",
      promisedDeliveryDate: item.promisedDeliveryDate
        ? item.promisedDeliveryDate.toISOString().slice(0, 10)
        : "",
      weight: liveWeight,
      weightConfigId: weightConfig?.id ?? null,
      baseSpecs: specs,
      designFiles: designFilesForLeadItem(item.designFiles, specs),
      laserCosting: extractLaserCostingFromSpecs(specs),
      thicknessDisplay: row.thicknessParts ? (
        <SpecConversionCell parts={row.thicknessParts} />
      ) : null,
      diameterDisplay: row.diameterParts ? (
        <SpecConversionCell parts={row.diameterParts} />
      ) : null,
      lengthDisplay: row.lengthParts ? (
        <SpecConversionCell parts={row.lengthParts} />
      ) : null,
      breadthDisplay: row.breadthParts ? (
        <SpecConversionCell parts={row.breadthParts} />
      ) : null,
      dimensionsDisplay: row.dimensions,
      specificationsDisplay: row.inlineSpecs,
      requiredDeliveryLabel: row.requiredDelivery,
      promisedDeliveryLabel: row.promisedDelivery,
    };
  });

  const contactName = lead.contactPerson || lead.customerName;
  const companyName =
    lead.companyName || lead.customer?.name || lead.customerName;
  const staleLevel = leadStaleLevel(lead.status, lead.lastActivityAt);
  const followUpOverdue = isFollowUpOverdue(lead.status, lead.nextFollowUpAt);
  const statusHistory = lead.statusHistory.map((history) => ({
    from: history.oldStatus,
    to: history.newStatus,
    reason: history.reason,
    date: history.createdAt,
    user: history.changedBy.name,
  }));

  return (
    <div className="mx-auto w-full max-w-[min(100%,1680px)] break-words space-y-3 rounded-xl bg-[var(--detail-bg)] p-3 sm:p-5 max-lg:has-[[data-lead-activity-bar]]:pr-7">
      <DeskPageLabel label={lead.leadNumber} />
      <LeadDetailHeader
        leadNumber={lead.leadNumber}
        customerName={contactName}
        company={companyName}
        owner={lead.assignee?.name ?? "Unassigned"}
        phone={lead.phoneNormalized || lead.phone}
        email={lead.email}
        bookmark={published && <SaveLead id={lead.id} number={lead.leadNumber} saved={Boolean(saved)} />}
        status={lead.status}
        source={lead.source}
        priority={lead.priority}
        createdAt={lead.createdAt}
        salesOrder={lead.salesOrder}
        canResumeDraft={canManage && lead.status === "DRAFT" && lead.createdById === session.userId}
        resumeHref={
          lead.status === "DRAFT"
            ? `/leads/new?draftId=${encodeURIComponent(lead.id)}`
            : undefined
        }
      />

      <LeadStageTracker status={lead.status} history={statusHistory} />
      {staleLevel !== "none" || followUpOverdue ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
          <LeadStaleBadge level={staleLevel} />
          {followUpOverdue ? (
            <span className="text-xs font-semibold text-danger">
              Next follow-up overdue
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="lead-action-buttons flex flex-wrap gap-2">
        <Suspense
          fallback={
            <button type="button" className="cursor-pointer btn-primary" disabled>
              Quotations
            </button>
          }
        >
          <LeadQuotationsDialog>
            {sentQuotations.length ? (
              <LeadSentQuotationDownloads
                quotations={sentQuotations.map((quote) => ({
                  id: quote.id,
                  quotationNumber: quote.quotationNumber,
                  version: quote.version,
                  status: quote.status,
                  sentAt: quote.sentAt.toISOString(),
                  sentVia: quote.sentVia,
                  total: quote.total.toString(),
                }))}
              />
            ) : null}
            <LeadQuotationsPanel
              key={JSON.stringify([lead.email, lead.phoneNormalized || lead.phone || lead.customer?.phone, editableItems.map(i => i.pricingVersion)])}
              leadId={lead.id}
              customerId={lead.customerId}
              priceBooks={quotePriceBooks.map(book => ({
                id: book.id,
                name: book.name,
                customerId: book.customerId,
                entries: book.entries.map(entry => ({
                  materialId: entry.materialId,
                  uom: entry.uom,
                  minQty: entry.minQty.toString(),
                  maxQty: entry.maxQty?.toString() ?? null,
                  unitPrice: entry.unitPrice.toString(),
                  discountPct: entry.discountPct.toString(),
                })),
              }))}
              canManage={canManageQuotations}
              canApprove={canApproveQuotations}
              skipPricingApproval={isAdminSession(session)}
              leadEmail={lead.email}
              leadPhone={lead.phoneNormalized || lead.phone || lead.customer?.phone || ""}
              customerName={contactName}
              companyName={companyName}
            />
          </LeadQuotationsDialog>
        </Suspense>
        {canTransfer && (
          <CreateDialog label="Transfer lead" title="Transfer lead" secondary>
            <TransferLeadForm leadId={lead.id} leadNumber={lead.leadNumber} employees={recipients}
              updatedAt={lead.updatedAt.toISOString()} previousCount={lead.transfers.length} />
          </CreateDialog>
        )}
        {lead.transfers.length > 0 && <span className="self-center text-sm text-muted">Transferred to {lead.transfers.map(row => row.user.name).join(", ")}</span>}
        {showLeadPipelineActions ? (
          <LeadDetailActions
            leadId={lead.id}
            autoOpenSalesOrder={autoOpenSalesOrder}
            status={lead.status}
            orderType={lead.orderType}
            canVerify={
              (canControl && (received || session.permissions.has("lead.verify"))) &&
              leadCanVerify(lead.status)
            }
            canManage={canManage}
            canConvert={canConvert}
            showFulfillmentPreview={showFulfillmentPreview}
            productStock={needsSalesProducts ? productStock : undefined}
            products={needsSalesProducts ? salesProducts : []}
            customer={{
              name: companyName,
              contact: contactName,
              phone: lead.phone,
              email: lead.email,
              address: lead.address,
              linked: lead.customer?.name ?? null,
            }}
            items={lead.items.map((item) => ({
              id: item.id,
              productId: item.productId,
              parentProductId: item.parentProductId ?? null,
              productName:
                item.product?.name ??
                item.itemDescription ??
                "Requested item",
              quantity: item.quantity.toString(),
              uom: item.uom,
              targetPrice: item.targetPrice?.toString() ?? "",
              configuredPrice: item.product?.sellingPrice?.toString() ?? "",
              specifications: parseSpecifications(item.specifications),
            }))}
            requiredDeliveryDate={
              lead.requiredDeliveryDate?.toISOString().slice(0, 10) ?? ""
            }
            promisedDeliveryDate={
              lead.promisedDeliveryDate?.toISOString().slice(0, 10) ?? ""
            }
            competitorName={lead.competitorName ?? ""}
            competitorRate={lead.competitorRate?.toString() ?? ""}
          />
        ) : null}
        <CreateDialog
          secondary
          label="Order & follow-up"
          title="Order & follow-up"
        >
          <KeyValueList
            rows={[
              {
                label: "Linked sales order",
                value: lead.salesOrder ? (
                  <span className="inline-flex flex-wrap items-center justify-end gap-1">
                    <Link
                      className="text-[var(--detail-blue)] hover:underline"
                      href={`/sales/${lead.salesOrder.id}`}
                    >
                      {lead.salesOrder.number}
                    </Link>
                    <StatusBadge status={lead.salesOrder.status} />
                  </span>
                ) : (
                  "—"
                ),
                subline: lead.salesOrder
                  ? `Status · ${labelFor(lead.salesOrder.status)}`
                  : undefined,
              },
              ...(lead.repeatOrderFollowUpAt
                ? [
                    {
                      label: "Repeat order follow-up",
                      value: when(lead.repeatOrderFollowUpAt),
                      subline: lead.repeatOrderFollowUpDays
                        ? `Every ${lead.repeatOrderFollowUpDays} days (configured)`
                        : undefined,
                    },
                  ]
                : lead.status === "CONVERTED" && lead.repeatOrderFollowUpDays
                  ? [
                      {
                        label: "Repeat order follow-up",
                        value: "Completed or pending notification",
                        subline: `${lead.repeatOrderFollowUpDays}-day schedule`,
                      },
                    ]
                  : []),
              {
                label: "Required delivery",
                value: lead.requiredDeliveryDate
                  ? when(lead.requiredDeliveryDate)
                  : "—",
              },
              {
                label: "Promised delivery",
                value: lead.promisedDeliveryDate
                  ? when(lead.promisedDeliveryDate)
                  : "—",
                subline:
                  lead.requiredDeliveryDate &&
                  lead.promisedDeliveryDate &&
                  new Date(lead.promisedDeliveryDate).getTime() >
                    new Date(lead.requiredDeliveryDate).getTime()
                    ? "Later than requested"
                    : undefined,
              },
              {
                label: "Created by",
                value: lead.createdBy?.name || "Website",
              },
              {
                label: "Transferred to",
                value: lead.transfers.map(t => t.user.name).join(", ") || "None",
              },
              {
                label: "Next follow-up",
                value: lead.nextFollowUpAt ? (
                  <span
                    className={
                      followUpOverdue ? "font-semibold text-danger" : undefined
                    }
                  >
                    {when(lead.nextFollowUpAt)}
                  </span>
                ) : (
                  "—"
                ),
              },
              {
                label: "Last activity",
                value: lead.lastActivityAt ? when(lead.lastActivityAt) : "—",
              },
              {
                label: "First response",
                value:
                  lead.firstResponseMinutes != null
                    ? `${lead.firstResponseMinutes} min`
                    : lead.firstContactedAt
                      ? when(lead.firstContactedAt)
                      : "—",
              },
              {
                label: "Attended by",
                value: lead.attendedBy?.name || "—",
              },
              {
                label: "Official follow-up (Result)",
                value: lead.result ? <StatusBadge status={lead.result} /> : "—",
                subline:
                  lead.result === "FAILURE" && lead.resultReason
                    ? `Reason · ${lead.resultReason}`
                    : lead.result === "SUCCESS"
                      ? "Deal closed as success from office follow-up"
                      : undefined,
              },
              {
                label: "Verified",
                value: lead.verifiedAt
                  ? lead.verifiedBy?.name || "Verified"
                  : "—",
                subline: lead.verifiedAt ? when(lead.verifiedAt) : undefined,
              },
              ...(lead.status === "LOST" || lead.status === "REJECTED"
                ? [
                    {
                      label:
                        lead.status === "LOST"
                          ? "Lost reason"
                          : "Rejected reason",
                      value: lead.lostReasonCode
                        ? lostReasonLabel(
                            lead.lostReasonCode,
                            lead.status as "LOST" | "REJECTED",
                          )
                        : (lead.lostReason ?? "—"),
                      subline: lead.lostReasonNote ?? undefined,
                    },
                  ]
                : []),
              ...(lead.competitorName || lead.competitorRate
                ? [
                    {
                      label: "Competitor",
                      value: lead.competitorName ?? "—",
                      subline: lead.competitorRate
                        ? `Rate ${lead.competitorRate.toString()}`
                        : undefined,
                    },
                  ]
                : []),
              ...(lead.customerTargetRate
                ? [
                    {
                      label: "Customer target rate",
                      value: lead.customerTargetRate.toString(),
                    },
                  ]
                : []),
            ]}
          />
          {lead.verificationNotes ? (
            <p className="mt-2 border-t border-[var(--detail-border)] pt-2 text-[9px] text-[var(--ink-muted)]">
              {lead.verificationNotes}
            </p>
          ) : null}
          {lead.convertedAt ? (
            <p className="text-sm">Converted {when(lead.convertedAt)}</p>
          ) : null}
        </CreateDialog>
      </div>
      {published && <LeadWork leadId={lead.id} key={lead.id} items={work} taskAssignees={taskAssignees} clientEmail={lead.email}
        canManage={canManage} canSchedule={canSchedule}
        open={isOpenLeadStatus(lead.status)} />}
      <LeadSections
        count={lead.items.length}
        history={
          <div className="grid gap-[18px] lg:grid-cols-2">
            <SectionCard
              title="Activity history"
              count={lead.activities.length}
            >
              <Timeline
                items={lead.activities.map((activity) => ({
                  title: labelFor(activity.activityType),
                  description: activity.description,
                  date: activity.createdAt,
                  user: activity.performedBy.name,
                }))}
              />
            </SectionCard>
            <SectionCard
              title="Status history"
              count={lead.statusHistory.length}
            >
              <StatusHistoryList items={statusHistory} />
            </SectionCard>
          </div>
        }
        overview={
          <SectionCard
            title="Customer & contact"
            action={
              canEditCustomer ? (
                <DetailActionLink href={`/leads/${lead.id}/edit`}>Edit</DetailActionLink>
              ) : undefined
            }
          >
            <FieldGrid
              fields={[
                { label: "Customer / company", value: companyName },
                {
                  label: "Contact person",
                  value: contactName,
                  subline: lead.contactDesignation || undefined,
                },
                {
                  label: "Phone / email",
                  value: lead.phone ? (
                    <a href={`tel:${lead.phone}`} className="hover:underline">
                      {lead.phone}
                    </a>
                  ) : undefined,
                  subline: lead.email ? (
                    <a href={`mailto:${lead.email}`} className="hover:underline">
                      {lead.email}
                    </a>
                  ) : undefined,
                },
                {
                  label: "Customer record",
                  value: lead.customer ? `${lead.customer.code} · ${lead.customer.name}` : undefined,
                  subline: [leadPriorityLabel(lead.priority), lead.gstin && `GSTIN ${lead.gstin}`].filter(Boolean).join(" · "),
                },
                {
                  label: "Customer type",
                  value: customerTypeLabel(lead.customerType),
                  subline:
                    isCashCustomer(lead.customerType) && Number(lead.advancePayment) > 0
                      ? `Advance ₹${lead.advancePayment.toString()}`
                      : undefined,
                },
                { label: "Address", value: lead.address },
                {
                  label: "Enquiry date / time",
                  value: [
                    lead.queryDate && formatDate(lead.queryDate),
                    lead.queryTime?.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }),
                  ].filter(Boolean).join(" · "),
                },
              ]}
            />
            <div className="mt-3 border-t border-border pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Customer remarks</h3>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm">{lead.notes || "—"}</p>
            </div>
          </SectionCard>
        }
        products={
          <SectionCard
            title="Required items"
            count={lead.items.length}
            action={
              canEditRequestedItems ? (
                <DetailActionLink href={`/leads/${lead.id}/add-product`}>Edit products</DetailActionLink>
              ) : undefined
            }
          >
            <LeadRequestedItemsPanel
              leadId={lead.id}
              canEdit={canEditRequestedItems}
              items={editableItems}
            />
          </SectionCard>
        }
      />
    </div>
  );
}
