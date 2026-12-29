"use client";

import { savePricing } from "./save-pricing";
import { DeleteLeadProduct } from "./delete-lead-product";

import { formatShortInputDate } from "@/lib/format";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Pencil, X } from "lucide-react";
import { toast } from "@/components/toast";
import { Field } from "@/components/ui";
import {
  DesignFilesGallery,
  type DesignGalleryFile,
} from "@/components/leads/design-files-gallery";
import {
  DesignFilesField,
  type UploadedDesignFile,
} from "@/components/leads/design-files-field";
import { LaserCutCostingPanel } from "@/components/leads/laser-cut-costing-panel";
import { LeadDimensionMmField, LeadInchMmField } from "@/components/leads/lead-dimension-mm-field";
import { LeadDimensionsUnitField } from "@/components/leads/lead-dimensions-unit-field";
import type { LaserCostingPersistedState } from "@/lib/domain/laser-cut-costing";
import { formatUomLabel, normalizeUom } from "@/lib/domain/uom";
import {
  buildWeightSpecsFromEditableFields,
  calculateLeadItemWeightKg,
  formatPerPieceWeightLabel,
  requiresDimensionsForPieceWeight,
} from "@/modules/leads/estimate-item-weight";

export type LeadRequestedItemDraft = {
  pricingVersion: string;
  id: string;
  category: string;
  description: string;
  notes: string;
  sku: string;
  grade: string;
  thickness: string;
  finish: string;
  width: string;
  length: string;
  diameter: string;
  sizeMm: string;
  breadth: string;
  outerDiameterMm: string;
  wireDiameterMm: string;
  cutLengthMm: string;
  crossSection: string;
  cutProfile: string;
  packing: string;
  quantity: string;
  uom: string;
  offerRate: string;
  /** Independent price basis from lead form: PER_KG | PER_PIECE. */
  pricingBasis?: string | null;
  gstPercent: string;
  /** Qty × offer rate + GST. */
  amountInclGstPcs: string;
  /** Estimated weight × offer rate + GST. */
  amountInclGstKg: string;
  requiredDeliveryDate: string;
  promisedDeliveryDate: string;
  weight: string;
  /** Product field config id from resolveProductFieldConfig (rod, wire, circle, …). */
  weightConfigId: string | null;
  /** Full stored specifications JSON for weight merge / persistence. */
  baseSpecs: Record<string, unknown>;
  /** Uploaded design drawings for this line. */
  designFiles?: DesignGalleryFile[];
  /** Laser Cut Farma costing worksheet. */
  laserCosting?: LaserCostingPersistedState | null;
  /** Read-only rich cells used when not editing. */
  thicknessDisplay?: ReactNode;
  diameterDisplay?: ReactNode;
  lengthDisplay?: ReactNode;
  breadthDisplay?: ReactNode;
  dimensionsDisplay?: string;
  specificationsDisplay?: ReactNode;
  requiredDeliveryLabel?: string;
  promisedDeliveryLabel?: string;
};

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

function isPerKgPricingBasis(pricingBasis: string | null | undefined, uom: string) {
  const basis = (pricingBasis ?? "").trim().toUpperCase();
  if (basis === "PER_KG") return true;
  if (basis === "PER_PIECE" || basis === "PER_PCS") return false;
  const unit = normalizeUom(uom);
  return unit === "KG" || unit === "MT";
}

function effectivePricingBasis(
  pricingBasis: string | null | undefined,
  uom: string,
): "PER_KG" | "PER_PIECE" {
  return isPerKgPricingBasis(pricingBasis, uom) ? "PER_KG" : "PER_PIECE";
}

function offerRateUnitSuffix(pricingBasis: string | null | undefined, uom: string) {
  return isPerKgPricingBasis(pricingBasis, uom) ? " / kg" : " / pcs";
}

function ItemFacts({ fields }: { fields: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-x-8 gap-y-5 [word-spacing:0.04em]">
      {fields
        .filter(
          ([, value]) => value != null && value !== "" && value !== "\u2014",
        )
        .map(([label, value]) => (
          <div key={label} className="min-w-0 max-w-full break-words">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-1 text-sm font-medium leading-relaxed">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function draftWeightFields(draft: LeadRequestedItemDraft) {
  return {
    grade: draft.grade,
    thickness: draft.thickness,
    finish: draft.finish,
    width: draft.width,
    length: draft.length,
    diameter: draft.diameter,
    sizeMm: draft.sizeMm,
    breadth: draft.breadth,
    outerDiameterMm: draft.outerDiameterMm,
    wireDiameterMm: draft.wireDiameterMm,
    cutLengthMm: draft.cutLengthMm,
    crossSection: draft.crossSection,
    cutProfile: draft.cutProfile,
    dimensions:
      typeof draft.baseSpecs.dimensions === "string"
        ? draft.baseSpecs.dimensions
        : "",
  };
}

function isLaserCutFarma(configId: string | null | undefined) {
  return configId === "laser_cut_farma";
}

function showField(
  draft: LeadRequestedItemDraft,
  key: keyof LeadRequestedItemDraft,
  configs: string[],
) {
  if (draft.weightConfigId && configs.includes(draft.weightConfigId))
    return true;
  const value = draft[key];
  return typeof value === "string" && value.trim().length > 0;
}

export function LeadRequestedItemsPanel({
  leadId,
  updatedAt,
  removableIds,
  canEdit,
  items,
}: {
  leadId: string;
  updatedAt?: string;
  removableIds?: string[];
  canEdit: boolean;
  items: LeadRequestedItemDraft[];
}) {
  const router = useRouter();
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const original = useRef<LeadRequestedItemDraft | null>(null);
  const [draft, setDraft] = useState<LeadRequestedItemDraft | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!draft) return;
    const latest = items.find((item) => item.id === draft.id);
    // Close the editor if a refresh removes the row being edited.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!latest) setDraft(null);
  }, [items, draft]);

  const weightCalculation = useMemo(() => {
    if (!draft) return null;
    return calculateLeadItemWeightKg({
      configId: draft.weightConfigId,
      uom: draft.uom || "PCS",
      quantity: draft.quantity || "1",
      specs: buildWeightSpecsFromEditableFields(
        draft.baseSpecs,
        draftWeightFields(draft),
      ),
    });
  }, [draft]);
  const autoEstimatedWeight =
    weightCalculation?.status === "calculated" ? weightCalculation.totalWeightKg : "";
  const perPieceWeightLabel =
    weightCalculation?.status === "calculated" && normalizeUom(draft?.uom || "") === "PCS"
      ? formatPerPieceWeightLabel(weightCalculation.unitWeightKg)
      : null;

  function patchDraft(patch: Partial<LeadRequestedItemDraft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function farmaField(item: LeadRequestedItemDraft, key: "length" | "breadth") {
    const unitKey = `${key}InputUnit`;
    const mmKey = `${key}EnteredMm`;
    return (
      <LeadInchMmField
        specKey={key}
        specs={{
          [key]: item[key],
          [unitKey]: String(item.baseSpecs[unitKey] ?? "inch"),
          [mmKey]: String(item.baseSpecs[mmKey] ?? ""),
        }}
        onSpecsChange={(next) => {
          const baseSpecs = { ...item.baseSpecs };
          for (const field of [key, unitKey, mmKey, `${key}Inch`]) {
            if (next[field]) baseSpecs[field] = next[field];
            else delete baseSpecs[field];
          }
          patchDraft({ [key]: next[key] ?? "", baseSpecs });
        }}
      />
    );
  }

  function closeCard() {
    if (saving) return;
    setDraft(null);
  }

  async function saveDraft() {
    if (!draft) return;
    if (!draft.quantity.trim() || Number(draft.quantity) <= 0) {
      toast.error("Quantity must be greater than zero.");
      return;
    }
    const offerRate = draft.offerRate.trim();
    if (
      offerRate &&
      (!(Number(offerRate) > 0) || !/^\d+(\.\d{1,4})?$/.test(offerRate))
    ) {
      toast.error("Enter a rate greater than zero (e.g. 120 or 120.50).");
      return;
    }
    setSaving(true);
    try {
      const calculation = calculateLeadItemWeightKg({
        configId: draft.weightConfigId,
        uom: draft.uom || "PCS",
        quantity: draft.quantity || "1",
        specs: buildWeightSpecsFromEditableFields(
          draft.baseSpecs,
          draftWeightFields(draft),
        ),
      });
      if (
        calculation.status === "incomplete" &&
        normalizeUom(draft.uom) === "PCS" &&
        requiresDimensionsForPieceWeight(draft.weightConfigId)
      ) {
        toast.error(calculation.message);
        return;
      }
      const estimatedWeight =
        calculation.status === "calculated" ? calculation.totalWeightKg : "";

      const previous = original.current;
      if (!previous) return;
      const rateChanged = offerRate !== previous.offerRate.trim();
      // The panel also shows values inferred from the product. Send only edited specs.
      const fields = [
        "sku", "grade", "thickness", "finish", "width", "length", "diameter", "sizeMm",
        "breadth", "outerDiameterMm", "wireDiameterMm", "cutLengthMm", "crossSection", "cutProfile",
      ] as const;
      const changes = Object.fromEntries(fields
        .filter(field => draft[field] !== previous[field])
        .map(field => [field, draft[field].trim() || null]));
      const dimensions = ["dimensions", "dimensionsInputUnit", "dimensionsInch", "dimensionsCm",
        "dimensionsConvertedMm", ...(draft.weightConfigId === "farma" ? ["lengthEnteredMm", "breadthEnteredMm"] : [])];
      const changedDimensions = Object.fromEntries(dimensions
        .filter(field => draft.baseSpecs[field] !== previous.baseSpecs[field])
        .map(field => [field, draft.baseSpecs[field] ?? null]));
      const response = await savePricing(`/api/v1/leads/${leadId}/items`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          items: [
            {
              id: draft.id,
              pricingVersion: draft.pricingVersion,
              notes: draft.notes.trim() || null,
              itemDescription: draft.description.trim() || null,
              ...changes,
              ...changedDimensions,
              quantity: draft.quantity.trim(),
              uom: draft.uom.trim() || "PCS",
              packing: draft.packing.trim() || null,
              estimatedWeight: estimatedWeight || null,
              ...(rateChanged && { priceOffered: offerRate || null, marketPrice: offerRate || null }),
              pricingBasis: draft.pricingBasis !== previous.pricingBasis || draft.uom !== previous.uom
                ? effectivePricingBasis(draft.pricingBasis, draft.uom) : undefined,
              requiredDeliveryDate: draft.requiredDeliveryDate || null,
              promisedDeliveryDate: draft.promisedDeliveryDate || null,
              designFileIds: (draft.designFiles ?? []).map((file) => file.id),
              laserCosting: isLaserCutFarma(draft.weightConfigId) && draft.laserCosting !== previous.laserCosting
                ? draft.laserCosting ?? null
                : undefined,
            },
          ],
        }),
      });
      if (!response) return;
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not update requested item.");
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      toast.success("Requested item updated.");
      setDraft(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const promisedLate =
    Boolean(draft?.requiredDeliveryDate) &&
    Boolean(draft?.promisedDeliveryDate) &&
    (draft?.promisedDeliveryDate ?? "") > (draft?.requiredDeliveryDate ?? "");

  const showSize = draft
    ? showField(draft, "sizeMm", ["square_rod", "wire"]) ||
      draft.weightConfigId === "square_rod" ||
      /square|rect/i.test(draft.crossSection)
    : false;
  const showBreadth = draft
    ? showField(draft, "breadth", ["square_rod", "wire", "farma"]) || showSize
    : false;
  const showOd = draft
    ? showField(draft, "outerDiameterMm", ["pipe"]) ||
      draft.weightConfigId === "pipe"
    : false;
  const showWireDiameter = draft
    ? showField(draft, "wireDiameterMm", ["wire"]) ||
      (draft.weightConfigId === "wire" &&
        !/square|rect/i.test(draft.crossSection))
    : false;
  const showCutLength = draft
    ? showField(draft, "cutLengthMm", ["wire"]) ||
      draft.weightConfigId === "wire"
    : false;
  const showCrossSection = draft
    ? showField(draft, "crossSection", ["wire"]) ||
      draft.weightConfigId === "wire"
    : false;

  return (
    <div className="space-y-3">
      {items.length === 0 ? (
        <p className="text-sm text-muted">No items requested.</p>
      ) : null}
      {items.map((row) => (
        <article
          key={row.id}
          className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-6"
        >
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0 max-w-full break-words">
              {row.category && row.category !== "\u2014" ? (
                <p className="text-xs text-muted">{row.category}</p>
              ) : null}
              <h3 className="text-xl font-semibold">
                {row.description || "Requested item"}
              </h3>
              <p className="mt-1 text-sm font-semibold">
                {row.quantity} {formatUomLabel(row.uom)}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center">
            {canEdit ? (
              <button
                type="button"
                className="btn-ghost inline-flex shrink-0 items-center gap-2"
                aria-label={`Edit ${row.description || "item"}`}
                onClick={() => { original.current = row; setDraft({ ...row }); }}
              >
                <Pencil size={15} /> Edit item
              </button>
            ) : null}
            {updatedAt && removableIds?.includes(row.id) && <DeleteLeadProduct key={updatedAt} leadId={leadId}
              updatedAt={updatedAt} itemId={row.id} pricingVersion={row.pricingVersion}
              label={(row.description || "Requested item") + " · " + row.quantity + " " + formatUomLabel(row.uom)} />}
            </div>
          </header>
          <div className={row.designFiles?.length ? "grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_28rem]" : "min-w-0"}>
            {row.designFiles && row.designFiles.length > 0 ? (
              <div className="space-y-2 lg:order-last">
                <p className="text-sm font-semibold">Design drawings</p>
                <DesignFilesGallery files={row.designFiles} largePreview />
              </div>
            ) : null}
            <div className="min-w-0 space-y-4">
              <ItemFacts
                fields={[
                  ["SKU", row.sku],
                  ["Grade", row.grade],
                  ["Thickness", row.thicknessDisplay ?? row.thickness],
                  ["Finish", row.finish],
                  ["Cut profile", row.cutProfile],
                  ["Diameter", row.diameterDisplay ?? row.diameter],
                  ["Length", row.lengthDisplay],
                  ["Breadth", row.breadthDisplay],
                  ["Packing", row.packing],
                  ["Estimated weight (kg)", row.weight],
                  [
                    "Offer rate",
                    row.offerRate
                      ? `₹${row.offerRate}${offerRateUnitSuffix(row.pricingBasis, row.uom)}`
                      : "",
                  ],
                  ["GST", row.gstPercent],
                  isPerKgPricingBasis(row.pricingBasis, row.uom)
                    ? ["Amount incl. GST (kg)", row.amountInclGstKg]
                    : ["Amount incl. GST (pcs)", row.amountInclGstPcs],
                  ["Specifications", row.specificationsDisplay],
                  ["Required delivery", row.requiredDeliveryLabel],
                  ["Promised delivery", row.promisedDeliveryLabel],
                ]}
              />
              <div className="min-w-0 border-t border-border pt-3">
                <p className="text-xs text-muted">Remarks</p>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">{row.notes || "\u2014"}</p>
              </div>
              {row.requiredDeliveryDate && row.promisedDeliveryDate > row.requiredDeliveryDate ? (
                <p className="text-sm text-danger">Promised delivery is later than required.</p>
              ) : null}
            </div>
          </div>
        </article>
      ))}

      {draft ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeCard();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-requested-item-title"
            className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-6 ${
              isLaserCutFarma(draft.weightConfigId) ? "max-w-4xl" : "max-w-2xl"
            }`}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h3
                  id="edit-requested-item-title"
                  className="text-base font-semibold tracking-tight"
                >
                  Edit requested item
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {draft.sku && draft.sku !== "—" ? `${draft.sku} · ` : ""}
                  {draft.category || "Item"}
                </p>
              </div>
              <button
                type="button"
                className="inline-flex size-9 items-center justify-center rounded-lg border border-border text-muted hover:bg-muted/30 hover:text-foreground"
                aria-label="Close"
                onClick={closeCard}
                disabled={saving}
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Material / description" className="sm:col-span-2">
                <input
                  className={fieldClass}
                  value={draft.description}
                  onChange={(event) =>
                    patchDraft({ description: event.target.value })
                  }
                />
              </Field>
              <Field label="SKU">
                <input
                  className={fieldClass}
                  value={draft.sku}
                  maxLength={120}
                  onChange={(event) => patchDraft({ sku: event.target.value })}
                />
              </Field>
              <Field label="Grade">
                <input
                  className={fieldClass}
                  value={draft.grade}
                  onChange={(event) =>
                    patchDraft({ grade: event.target.value })
                  }
                />
              </Field>
              <Field label="Thickness (mm)">
                <input
                  className={fieldClass}
                  value={draft.thickness}
                  onChange={(event) =>
                    patchDraft({ thickness: event.target.value })
                  }
                  placeholder="e.g. 0.9"
                />
              </Field>
              <Field label="Finish">
                <input
                  className={fieldClass}
                  value={draft.finish}
                  onChange={(event) =>
                    patchDraft({ finish: event.target.value })
                  }
                />
              </Field>
              {isLaserCutFarma(draft.weightConfigId) ? (
                <Field label="Cut profile" className="sm:col-span-2">
                  <input
                    className={fieldClass}
                    value={draft.cutProfile}
                    onChange={(event) =>
                      patchDraft({ cutProfile: event.target.value })
                    }
                    placeholder="e.g. circle, rectangle"
                  />
                </Field>
              ) : null}
              <Field label="Packing">
                <input
                  className={fieldClass}
                  value={draft.packing}
                  onChange={(event) =>
                    patchDraft({ packing: event.target.value })
                  }
                />
              </Field>
              {showCrossSection ? (
                <Field label="Cross section">
                  <select
                    className={fieldClass}
                    value={draft.crossSection || "round"}
                    onChange={(event) => {
                      const crossSection = event.target.value;
                      if (/square|rect/i.test(crossSection)) {
                        patchDraft({
                          crossSection,
                          wireDiameterMm: "",
                        });
                      } else {
                        patchDraft({
                          crossSection,
                          sizeMm: "",
                          breadth: "",
                        });
                      }
                    }}
                  >
                    <option value="round">round</option>
                    <option value="square">square</option>
                  </select>
                </Field>
              ) : null}
              <Field label="Width">
                <input
                  className={fieldClass}
                  value={draft.width}
                  onChange={(event) =>
                    patchDraft({ width: event.target.value })
                  }
                />
              </Field>
              {isLaserCutFarma(draft.weightConfigId) ? (
                <Field label="Required dimensions" className="sm:col-span-2">
                  <LeadDimensionsUnitField
                    label="Required dimensions"
                    specs={Object.fromEntries(
                      Object.entries(draft.baseSpecs).map(([key, value]) => [
                        key,
                        value == null ? "" : String(value),
                      ]),
                    )}
                    onSpecsChange={(next) => {
                      patchDraft({
                        baseSpecs: {
                          ...draft.baseSpecs,
                          ...next,
                        },
                      });
                    }}
                  />
                </Field>
              ) : draft.weightConfigId === "farma" ? (
                <Field label="Length">
                  {farmaField(draft, "length")}
                </Field>
              ) : (
                <Field label="Length">
                  <LeadDimensionMmField
                    specKey="length"
                    label="Length"
                    specs={{
                      ...Object.fromEntries(
                        Object.entries(draft.baseSpecs).map(([key, value]) => [
                          key,
                          value == null ? "" : String(value),
                        ]),
                      ),
                      length: draft.length,
                    }}
                    onSpecsChange={(next) => {
                      patchDraft({
                        length: next.length ?? "",
                        baseSpecs: {
                          ...draft.baseSpecs,
                          ...next,
                        },
                      });
                    }}
                  />
                </Field>
              )}
              <Field label="Diameter">
                <input
                  className={fieldClass}
                  value={draft.diameter}
                  onChange={(event) =>
                    patchDraft({ diameter: event.target.value })
                  }
                />
              </Field>
              {showOd ? (
                <Field label="Outer diameter (OD)">
                  <input
                    className={fieldClass}
                    value={draft.outerDiameterMm}
                    onChange={(event) =>
                      patchDraft({ outerDiameterMm: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              {showWireDiameter ? (
                <Field label="Wire diameter">
                  <input
                    className={fieldClass}
                    value={draft.wireDiameterMm}
                    onChange={(event) =>
                      patchDraft({ wireDiameterMm: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              {showSize ? (
                <Field label="Size (mm)">
                  <input
                    className={fieldClass}
                    value={draft.sizeMm}
                    onChange={(event) =>
                      patchDraft({ sizeMm: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              {showBreadth && draft.weightConfigId === "farma" ? (
                <Field label="Breadth">
                  {farmaField(draft, "breadth")}
                </Field>
              ) : showBreadth && !isLaserCutFarma(draft.weightConfigId) ? (
                <Field label="Breadth">
                  <input
                    className={fieldClass}
                    value={draft.breadth}
                    onChange={(event) =>
                      patchDraft({ breadth: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              {isLaserCutFarma(draft.weightConfigId) ? (
                <Field label="Design drawing / image" className="sm:col-span-2">
                  <DesignFilesField
                    files={(draft.designFiles ?? []) as UploadedDesignFile[]}
                    removeMode="local"
                    onChange={(files) => patchDraft({ designFiles: files })}
                  />
                </Field>
              ) : null}
              {showCutLength ? (
                <Field label="Cut length (mm)">
                  <input
                    className={fieldClass}
                    value={draft.cutLengthMm}
                    onChange={(event) =>
                      patchDraft({ cutLengthMm: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              <Field label="Quantity">
                <input
                  className={fieldClass}
                  type="number"
                  min="0.001"
                  step="any"
                  value={draft.quantity}
                  onChange={(event) =>
                    patchDraft({ quantity: event.target.value })
                  }
                />
              </Field>
              <Field label="Unit">
                <input
                  className={fieldClass}
                  value={draft.uom}
                  onChange={(event) => patchDraft({ uom: event.target.value })}
                  placeholder="kg, pcs, MT…"
                  title={draft.uom ? formatUomLabel(draft.uom) : undefined}
                />
              </Field>
              <Field label="Rate (₹)">
                <div className="space-y-2">
                  <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">
                        ₹
                      </span>
                      <input
                        className={`${fieldClass} pl-7`}
                        type="number"
                        min="0.01"
                        step="any"
                        value={draft.offerRate}
                        onChange={(event) =>
                          patchDraft({ offerRate: event.target.value })
                        }
                        placeholder={
                          effectivePricingBasis(draft.pricingBasis, draft.uom) === "PER_PIECE"
                            ? "Enter per pcs price"
                            : "Enter per kg price"
                        }
                      />
                    </div>
                    <select
                      className={fieldClass}
                      aria-label="Price basis"
                      value={effectivePricingBasis(draft.pricingBasis, draft.uom)}
                      onChange={(event) =>
                        patchDraft({
                          pricingBasis:
                            event.target.value === "PER_PIECE" ? "PER_PIECE" : "PER_KG",
                        })
                      }
                    >
                      <option value="PER_KG">kg</option>
                      <option value="PER_PIECE">pcs</option>
                    </select>
                  </div>
                  <span className="block text-[11px] font-medium text-info">
                    {effectivePricingBasis(draft.pricingBasis, draft.uom) === "PER_PIECE"
                      ? "Price in pcs."
                      : "Price in kg."}
                  </span>
                  <span className="block text-xs text-muted">
                    Saved on this lead item and used when generating the final quotation.
                  </span>
                </div>
              </Field>
              <Field label="Est. weight (kg)">
                <input
                  className={`${fieldClass} bg-muted/20 text-muted`}
                  value={autoEstimatedWeight}
                  readOnly
                  placeholder={
                    autoEstimatedWeight
                      ? undefined
                      : "Complete dimensions to calculate"
                  }
                />
                {perPieceWeightLabel ? (
                  <span className="mt-1 block text-xs text-muted">
                    Per piece: <span className="font-medium text-foreground">{perPieceWeightLabel}</span>
                    {autoEstimatedWeight ? ` · Total ${autoEstimatedWeight} kg` : ""}
                  </span>
                ) : null}
                {weightCalculation?.status === "incomplete" && normalizeUom(draft.uom) === "PCS" && requiresDimensionsForPieceWeight(draft.weightConfigId) ? (
                  <span className="mt-1 block text-xs text-danger">{weightCalculation.message}</span>
                ) : null}
              </Field>
              {isLaserCutFarma(draft.weightConfigId) ? (
                <div className="sm:col-span-2">
                  <LaserCutCostingPanel
                    grade={draft.grade || null}
                    thicknessMm={draft.thickness || null}
                    orderQuantity={draft.quantity}
                    value={draft.laserCosting ?? null}
                    onChange={(next) => patchDraft({ laserCosting: next })}
                    finishedPartWeightKg={
                      weightCalculation?.status === "calculated" &&
                      weightCalculation.unitWeightKg != null
                        ? Number(weightCalculation.unitWeightKg)
                        : null
                    }
                  />
                </div>
              ) : null}
              <Field label="Required delivery">
                <input
                  className={fieldClass}
                  type="date"
                  value={draft.requiredDeliveryDate}
                  onChange={(event) =>
                    patchDraft({ requiredDeliveryDate: event.target.value })
                  }
                />
              </Field>
              <Field label="Promised delivery">
                <input
                  className={fieldClass}
                  type="date"
                  value={draft.promisedDeliveryDate}
                  onChange={(event) =>
                    patchDraft({ promisedDeliveryDate: event.target.value })
                  }
                />
              </Field>
              <Field label="Remarks" className="sm:col-span-2">
                <textarea
                  className="w-full resize-y rounded-[10px] border border-border bg-card px-3 py-2 text-sm text-foreground focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25"
                  rows={3}
                  maxLength={500}
                  placeholder="Add remarks for this item"
                  value={draft.notes}
                  onChange={(event) => patchDraft({ notes: event.target.value })}
                />
              </Field>
            </div>

            {promisedLate ? (
              <p className="mt-4 rounded-lg border border-red-700 bg-red-600 p-3 text-sm text-white">
                <span className="font-semibold">Notice:</span> Promised delivery
                ({formatShortInputDate(draft.promisedDeliveryDate)}) is later than required (
                {formatShortInputDate(draft.requiredDeliveryDate)}).
              </p>
            ) : null}

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                className="inline-flex h-10 items-center rounded-[10px] border border-border bg-card px-4 text-sm font-medium"
                onClick={closeCard}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="inline-flex h-10 items-center rounded-[10px] bg-info px-4 text-sm font-semibold text-white disabled:opacity-60"
                onClick={() => void saveDraft()}
                disabled={saving}
              >
                {saving ? "Saving…" : "Save item"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
