import { leadRemark } from "@/lib/domain/lead-remark";
import { notFound, redirect } from "next/navigation";
import { DeskFormPage } from "@/components/desk";
import { itemPricingVersion } from "@/modules/leads/quotations/pricing-guard";
import { LeadEditForm } from "@/components/leads/lead-edit-form";
import type { LeadRequestedItemDraft } from "@/components/leads/lead-requested-items-panel";
import { requirePage } from "@/lib/access";
import { existingLeadSession } from "@/modules/leads/lead-permission";
import { normalizeProductGst } from "@/lib/domain/gst";
import { resolveProductFieldConfig } from "@/lib/domain/product-spec-fields";
import { listLeadFormCustomers, listLeadFormEmployees } from "@/lib/queries";
import { estimateEditedLeadItemWeightKg } from "@/modules/leads/estimate-item-weight";
import { normalizeLeadOrderType } from "@/modules/leads/order-type";
import { parseSpecifications } from "@/modules/leads/parse-specifications";
import { extractLaserCostingFromSpecs } from "@/lib/domain/laser-cut-costing";
import { designFilesForLeadItem } from "@/modules/leads/design-files-for-item";
import { leadDetail } from "@/modules/leads/queries";
import {
  LEAD_SOURCES,
  normalizeLeadPriority,
  type LeadSource,
} from "@/modules/leads/status";

function asLeadSource(value: string): LeadSource {
  return (LEAD_SOURCES as readonly string[]).includes(value)
    ? (value as LeadSource)
    : "OTHER";
}

function dateOnly(value: Date | null | undefined) {
  return value ? value.toISOString().slice(0, 10) : "";
}

function timeOnly(value: Date | null | undefined) {
  if (!value) return "";
  return value.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function specString(specs: Record<string, unknown>, key: string) {
  const value = specs[key];
  return typeof value === "string" ? value : value != null ? String(value) : "";
}

export default async function EditLeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = existingLeadSession(await requirePage("lead.view"), "lead.manage");
  const { id } = await params;
  const lead = await leadDetail(id, session.plantIds, session, "manage");
  if (!lead) notFound();
  if (lead.status === "DRAFT") {
    redirect(`/leads/new?draftId=${encodeURIComponent(lead.id)}`);
  }

  const canEditCustomer = true;
  const canEditItems =
    (lead.result ?? "PENDING").toUpperCase() === "PENDING" &&
    lead.status !== "CONVERTED" &&
    !lead.salesOrder;

  const [customers, employees] = await Promise.all([
    listLeadFormCustomers(session),
    listLeadFormEmployees(session.plantIds),
  ]);

  const items: LeadRequestedItemDraft[] = lead.items.map((item) => {
    const specs = parseSpecifications(item.specifications);
    const weightConfig = resolveProductFieldConfig(
      item.parentProduct ?? item.product,
    );
    const thickness =
      item.gaugeThicknessMm?.toString() ||
      specString(specs, "thicknessConvertedMm") ||
      specString(specs, "thickness") ||
      item.product?.thickness?.toString() ||
      "";
    const quantity = item.quantity.toString();
    const offerRate = item.priceOffered?.toString() ?? "";
    const gstPercent = normalizeProductGst(
      item.parentProduct?.gstPercent?.toString() ??
        item.product?.taxRate?.toString(),
    );
    const liveWeight =
      estimateEditedLeadItemWeightKg({
        configId: weightConfig?.id ?? null,
        uom: item.uom,
        quantity,
        baseSpecs: specs,
        fields: {
          grade: item.mfgGrade ?? specString(specs, "grade"),
          thickness,
          finish: item.finish ?? specString(specs, "finish"),
          width: specString(specs, "width"),
          length: specString(specs, "length"),
          diameter: specString(specs, "diameter"),
          sizeMm: specString(specs, "sizeMm"),
          breadth: specString(specs, "breadth"),
          outerDiameterMm: specString(specs, "outerDiameterMm"),
          wireDiameterMm: specString(specs, "wireDiameterMm"),
          cutLengthMm: specString(specs, "cutLengthMm"),
          crossSection: specString(specs, "crossSection"),
        },
      }) ?? "";

    return {
      id: item.id,
      notes: item.notes ?? "",
      category:
        item.product?.productCategory?.name ||
        (typeof specs.categoryName === "string" ? specs.categoryName : "") ||
        "—",
      description:
        item.parentProduct?.name ||
        item.product?.name ||
        (typeof specs.productName === "string" ? specs.productName : "") ||
        item.itemDescription ||
        "Requested item",
      sku:
        specString(specs, "requestedSku") ||
        item.productVariant?.sku ||
        item.product?.code ||
        specString(specs, "productSku") ||
        specString(specs, "sku"),
      grade:
        item.mfgGrade ||
        specString(specs, "grade") ||
        item.product?.grade ||
        "",
      thickness,
      finish: item.finish || specString(specs, "finish") || "",
      width: specString(specs, "width"),
      length: specString(specs, "length"),
      diameter: specString(specs, "diameter"),
      sizeMm: specString(specs, "sizeMm"),
      breadth: specString(specs, "breadth"),
      outerDiameterMm: specString(specs, "outerDiameterMm"),
      wireDiameterMm: specString(specs, "wireDiameterMm"),
      cutLengthMm: specString(specs, "cutLengthMm"),
      crossSection: specString(specs, "crossSection"),
      cutProfile: specString(specs, "cutProfile"),
      packing: item.packing ?? "",
      quantity,
      uom: item.uom,
      pricingVersion: itemPricingVersion(item),
      pricingBasis: item.pricingBasis,
      offerRate,
      gstPercent: `${gstPercent}%`,
      amountInclGstPcs: "—",
      amountInclGstKg: "—",
      requiredDeliveryDate: dateOnly(
        item.requiredDeliveryDate ?? item.expectedDeliveryDate,
      ),
      promisedDeliveryDate: dateOnly(item.promisedDeliveryDate),
      weight: liveWeight,
      weightConfigId: weightConfig?.id ?? null,
      baseSpecs: specs,
      designFiles: designFilesForLeadItem(item.designFiles, specs),
      laserCosting: extractLaserCostingFromSpecs(specs),
    };
  });

  const priority = normalizeLeadPriority(lead.priority);
  const orderType = normalizeLeadOrderType(lead.orderType);

  return (
    <DeskFormPage
      title={`Edit lead · ${lead.leadNumber}`}
      detail="Update customer details and requested product lines."
      backHref={`/leads/${lead.id}`}
      boxed={false}
      wide
    >
      <LeadEditForm
        leadId={lead.id}
        leadNumber={lead.leadNumber}
        canEditCustomer={canEditCustomer}
        canEditItems={canEditItems}
        customers={customers}
        employees={employees}
        defaultValues={{
          contactPerson: lead.contactPerson || lead.customerName || "",
          contactDesignation: lead.contactDesignation || "",
          phone: lead.phone || "",
          email: lead.email || "",
          address: lead.address || "",
          companyName: lead.companyName || lead.customer?.name || "",
          gstin: lead.gstin || "",
          customerId: lead.customerId || "",
          customerType: lead.customerType === "CASH" ? "CASH" : "CREDIT",
          advancePayment: lead.advancePayment?.toString() || "0",
          source: asLeadSource(lead.source),
          priority,
          assigneeId: lead.assigneeId || "",
          notes: leadRemark(lead),
          queryDate: dateOnly(lead.queryDate),
          queryTime: timeOnly(lead.queryTime),
          orderType,
          attendedById: lead.attendedById || "",
        }}
        items={items}
      />
    </DeskFormPage>
  );
}
