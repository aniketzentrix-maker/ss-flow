"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/lib/format";
import {
  calculateLaserCutCosting,
  calculateSheetWeightKgFromDensityFactor,
  DEFAULT_LASER_COSTING_DEFAULTS,
  emptyLaserCostingPersistedState,
  laserCostingStatusLabel,
  mmToSheetSizeDisplay,
  persistedStateToInput,
  roundWeight,
  sheetSizeDisplayToMm,
  type LaserCostingPersistedState,
  type LaserSheetSizeUnit,
} from "@/lib/domain/laser-cut-costing";

function formatSheetSizeDisplay(mmRaw: string, unit: LaserSheetSizeUnit): string {
  const trimmed = mmRaw.trim();
  if (!trimmed) return "";
  const mm = Number(trimmed);
  if (!Number.isFinite(mm)) return trimmed;
  const display = mmToSheetSizeDisplay(mm, unit);
  if (unit === "inch") {
    // Keep enough precision so toggling mm ↔ inch doesn't drift badly.
    return String(Math.round((display + Number.EPSILON) * 10000) / 10000);
  }
  return String(mm);
}

function parseSheetSizeInputToMm(raw: string, unit: LaserSheetSizeUnit): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return trimmed;
  const mm = sheetSizeDisplayToMm(n, unit);
  return String(Math.round((mm + Number.EPSILON) * 1000) / 1000);
}

/** Brochure inch formula W×L×7.85×T, applied after converting mm sheet size to metres. */
function sheetTotalWeightKg(state: LaserCostingPersistedState): number | null {
  const widthMm = Number(state.sheetWidthMm);
  const lengthMm = Number(state.sheetLengthMm);
  const thicknessMm = Number(state.sheetThicknessMm);
  if (
    ![widthMm, lengthMm, thicknessMm].every((n) => Number.isFinite(n) && n > 0)
  ) {
    return null;
  }
  return roundWeight(
    calculateSheetWeightKgFromDensityFactor(widthMm, lengthMm, thicknessMm, 7.85),
  );
}

function formatWeightKg(value: number): string {
  return value.toLocaleString("en-IN", {
    maximumFractionDigits: 3,
    minimumFractionDigits: 0,
  });
}

function formatNum(value: number, digits = 2): string {
  return value.toLocaleString("en-IN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

function parseOrderQuantity(raw: string | null | undefined): number | null {
  if (raw == null || !String(raw).trim()) return null;
  const n = Number(String(raw).trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

const fieldClass =
  "h-10 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

const labelClass = "mb-1 block text-xs font-medium text-muted";

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className={labelClass}>{label}</span>
      {children}
      {hint ? <span className="mt-0.5 block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}

function SummaryRow({
  label,
  value,
  emphasize,
}: {
  label: string;
  value: string | null;
  emphasize?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/50 py-1.5 last:border-0">
      <span className="text-xs text-muted">{label}</span>
      <span
        className={`text-sm tabular-nums ${emphasize ? "font-semibold text-foreground" : "text-foreground"}`}
      >
        {value ?? "—"}
      </span>
    </div>
  );
}

/** Keep sheet weight auto-calculated — never ask the user for kg unless needed. */
function withLiveCalculation(
  next: LaserCostingPersistedState,
  orderQuantity: number | null,
): LaserCostingPersistedState {
  const normalized: LaserCostingPersistedState = {
    ...next,
    byProducts: [],
    sheetWeightSource: "calculated",
    densityKgM3: next.densityKgM3?.trim() || String(DEFAULT_LASER_COSTING_DEFAULTS.densityKgM3),
  };
  const result = calculateLaserCutCosting(
    persistedStateToInput(normalized, { orderQuantity }),
  );
  const totalWeightKg = sheetTotalWeightKg(normalized);
  return {
    ...normalized,
    sheetWeightKg: totalWeightKg != null ? String(totalWeightKg) : "",
    status: result.status,
    breakdown: result.status === "calculated" ? result.breakdown : null,
    updatedAt: new Date().toISOString(),
  };
}

export function LaserCutCostingPanel({
  grade,
  thicknessMm,
  orderQuantity: orderQuantityRaw,
  value,
  onChange,
}: {
  grade?: string | null;
  thicknessMm?: string | null;
  /** Lead item quantity — used for cutting time and sheets required. */
  orderQuantity?: string | number | null;
  value: LaserCostingPersistedState | null | undefined;
  onChange: (next: LaserCostingPersistedState) => void;
  /** Kept for API compat; finished-part weight is not shown in the simplified UI. */
  finishedPartWeightKg?: number | null;
}) {
  const [open, setOpen] = useState(true);
  const seededThickness = useRef(false);

  const state = value ?? emptyLaserCostingPersistedState();
  const orderQuantity = parseOrderQuantity(
    orderQuantityRaw == null ? null : String(orderQuantityRaw),
  );

  useEffect(() => {
    const t = (thicknessMm ?? "").trim();
    if (!t || seededThickness.current) return;
    if (state.sheetThicknessMm.trim()) {
      seededThickness.current = true;
      return;
    }
    seededThickness.current = true;
    onChange(
      withLiveCalculation(
        {
          ...state,
          sheetThicknessMm: t,
          grade: grade?.trim() || state.grade,
          sheetWeightSource: "calculated",
        },
        orderQuantity,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thicknessMm]);

  useEffect(() => {
    const g = grade?.trim();
    if (!g || state.grade === g) return;
    onChange(
      withLiveCalculation(
        { ...state, grade: g, sheetWeightSource: "calculated" },
        orderQuantity,
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grade]);

  // Recalculate persisted breakdown when lead quantity changes.
  useEffect(() => {
    if (!value) return;
    const next = withLiveCalculation(state, orderQuantity);
    if (
      next.status === state.status &&
      next.breakdown?.totalCosting === state.breakdown?.totalCosting &&
      next.breakdown?.orderQuantity === state.breakdown?.orderQuantity &&
      next.breakdown?.cuttingCost === state.breakdown?.cuttingCost
    ) {
      return;
    }
    onChange(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderQuantity]);

  const result = useMemo(
    () => calculateLaserCutCosting(persistedStateToInput(state, { orderQuantity })),
    [state, orderQuantity],
  );

  const totalWeightKg = useMemo(() => sheetTotalWeightKg(state), [state]);

  function patch(partial: Partial<LaserCostingPersistedState>) {
    onChange(
      withLiveCalculation(
        {
          ...state,
          ...partial,
          sheetWeightSource: "calculated",
        },
        orderQuantity,
      ),
    );
  }

  const statusTone =
    result.status === "calculated"
      ? "text-emerald-700 bg-emerald-50 border-emerald-200"
      : result.status === "invalid"
        ? "text-danger bg-danger-soft border-danger-border"
        : result.status === "incomplete"
          ? "text-amber-800 bg-amber-50 border-amber-200"
          : "text-muted bg-muted/40 border-border";

  const b = result.breakdown;
  const recoveryPct = Number(state.recoveryPct);
  const scrapPct =
    Number.isFinite(recoveryPct) && recoveryPct >= 0 && recoveryPct <= 100
      ? 100 - recoveryPct
      : null;
  const sizeUnit: LaserSheetSizeUnit =
    state.sheetSizeUnit === "inch" ? "inch" : "mm";
  const sizeUnitLabel = sizeUnit === "inch" ? "inch" : "mm";

  function setSheetSizeUnit(nextUnit: LaserSheetSizeUnit) {
    if (nextUnit === sizeUnit) return;
    // Dimensions stay stored in mm — only the entry/display unit changes.
    patch({ sheetSizeUnit: nextUnit });
  }

  return (
    <section className="md:col-span-4 rounded-[12px] border border-border bg-card/80 shadow-sm">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">Laser cutting costing</h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Sheet size, nesting & rates — total costing uses order quantity.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusTone}`}
        >
          {laserCostingStatusLabel(result.status)}
        </span>
      </button>

      {open ? (
        <div className="space-y-4 border-t border-border px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted">Sheet width & length unit</p>
            <div
              className="inline-flex rounded-[10px] border border-border bg-muted/20 p-0.5"
              role="group"
              aria-label="Sheet size unit"
            >
              {(["mm", "inch"] as const).map((unit) => {
                const active = sizeUnit === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    className={`rounded-[8px] px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted hover:text-foreground"
                    }`}
                    aria-pressed={active}
                    onClick={() => setSheetSizeUnit(unit)}
                  >
                    {unit === "mm" ? "mm" : "inch"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label={`Sheet width (${sizeUnitLabel})`}
              hint={
                sizeUnit === "inch" && state.sheetWidthMm.trim()
                  ? `= ${formatNum(Number(state.sheetWidthMm), 1)} mm`
                  : undefined
              }
            >
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder={sizeUnit === "inch" ? "e.g. 49.21" : "e.g. 1270"}
                value={formatSheetSizeDisplay(state.sheetWidthMm, sizeUnit)}
                onChange={(e) =>
                  patch({ sheetWidthMm: parseSheetSizeInputToMm(e.target.value, sizeUnit) })
                }
              />
            </Field>
            <Field
              label={`Sheet length (${sizeUnitLabel})`}
              hint={
                sizeUnit === "inch" && state.sheetLengthMm.trim()
                  ? `= ${formatNum(Number(state.sheetLengthMm), 1)} mm`
                  : undefined
              }
            >
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder={sizeUnit === "inch" ? "e.g. 98.43" : "e.g. 2500"}
                value={formatSheetSizeDisplay(state.sheetLengthMm, sizeUnit)}
                onChange={(e) =>
                  patch({ sheetLengthMm: parseSheetSizeInputToMm(e.target.value, sizeUnit) })
                }
              />
            </Field>
            <Field label="Thickness (mm)" hint="From product specs when available">
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                value={state.sheetThicknessMm}
                onChange={(e) => patch({ sheetThicknessMm: e.target.value })}
              />
            </Field>
            <Field label="Recovery %" hint={`Default ${DEFAULT_LASER_COSTING_DEFAULTS.recoveryPct}`}>
              <input
                className={fieldClass}
                type="number"
                min="0"
                max="100"
                step="any"
                value={state.recoveryPct}
                onChange={(e) => patch({ recoveryPct: e.target.value })}
              />
            </Field>
            <Field label="No. of pcs per sheet">
              <input
                className={fieldClass}
                type="number"
                min="1"
                step="1"
                value={state.piecesPerSheet}
                onChange={(e) => patch({ piecesPerSheet: e.target.value })}
              />
            </Field>
            <Field
              label="Cutting charge (₹/pc)"
              hint="If set, total cutting = order qty × this rate (overrides time × ₹/min)"
            >
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 12.5"
                value={state.cuttingChargePerPiece ?? ""}
                onChange={(e) => patch({ cuttingChargePerPiece: e.target.value })}
              />
            </Field>
            <Field
              label="Timing per pc (sec)"
              hint={
                state.cuttingChargePerPiece?.trim()
                  ? "Optional when ₹/pc cutting charge is set"
                  : undefined
              }
            >
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                value={state.timePerPieceSec}
                onChange={(e) => patch({ timePerPieceSec: e.target.value })}
              />
            </Field>
            <Field
              label="Per minute charge (₹)"
              hint={
                state.cuttingChargePerPiece?.trim()
                  ? "Optional when ₹/pc cutting charge is set"
                  : `Default ${DEFAULT_LASER_COSTING_DEFAULTS.cuttingRatePerMin}`
              }
            >
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                value={state.cuttingRatePerMin}
                onChange={(e) => patch({ cuttingRatePerMin: e.target.value })}
              />
            </Field>
            <Field label="Material price (₹/kg)" hint="Used with auto sheet weight">
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                value={state.materialPricePerKg}
                onChange={(e) => patch({ materialPricePerKg: e.target.value })}
              />
            </Field>
            <Field
              label="Price of scrap (₹/kg)"
              hint={`Default ${DEFAULT_LASER_COSTING_DEFAULTS.scrapPricePerKg}`}
            >
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                value={state.scrapPricePerKg}
                onChange={(e) => patch({ scrapPricePerKg: e.target.value })}
              />
            </Field>
            <Field
              label="Total weight / sheet (kg)"
              hint={
                sizeUnit === "inch"
                  ? "W × L × 7.85 × T (width/length entered in inch; stored as mm)"
                  : "W × L × 7.85 × T (inch formula; mm inputs auto-converted)"
              }
            >
              <input
                className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
                readOnly
                disabled
                placeholder="Enter sheet width, length & thickness"
                value={totalWeightKg != null ? formatWeightKg(totalWeightKg) : ""}
              />
            </Field>
          </div>

          <div className="rounded-lg border border-border bg-muted/10 px-3 py-2">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Total costing
            </p>
            {orderQuantity == null ? (
              <p className="mb-2 text-xs text-amber-800">
                Enter a valid order quantity to calculate cutting time and total costing.
              </p>
            ) : null}
            {result.status === "incomplete" ? (
              <p className="mb-2 text-xs text-amber-800">Missing: {result.missing.join(", ")}</p>
            ) : null}
            {result.status === "invalid" ? (
              <p className="mb-2 text-xs text-danger">{result.errors.join(" · ")}</p>
            ) : null}
            <div className="grid gap-x-6 sm:grid-cols-2">
              <SummaryRow
                label="Order qty"
                value={orderQuantity != null ? `${formatNum(orderQuantity, 0)} pcs` : null}
              />
              <SummaryRow
                label="Sheets required"
                value={
                  b.sheetsRequired != null ? `${formatNum(b.sheetsRequired, 0)} sheets` : null
                }
              />
              <SummaryRow
                label="Total material kg"
                value={
                  b.totalMaterialKg != null ? `${formatWeightKg(b.totalMaterialKg)} kg` : null
                }
              />
              <SummaryRow
                label={`Scrap kg${scrapPct != null ? ` (${formatNum(scrapPct, 0)}%)` : ""}`}
                value={b.scrapKg != null ? `${formatWeightKg(b.scrapKg)} kg` : null}
              />
              <SummaryRow
                label="Material cost"
                value={b.materialCost != null ? money(b.materialCost) : null}
              />
              <SummaryRow
                label="Cutting time"
                value={
                  b.totalCuttingMin != null ? `${formatNum(b.totalCuttingMin)} min` : null
                }
              />
              <SummaryRow
                label="Cutting charge"
                value={b.cuttingCost != null ? money(b.cuttingCost) : null}
              />
              <SummaryRow
                label="Scrap credit (−)"
                value={b.scrapCredit != null ? money(b.scrapCredit) : null}
              />
              <SummaryRow
                label="Total costing"
                value={b.totalCosting != null ? money(b.totalCosting) : null}
                emphasize
              />
              <SummaryRow
                label="Cost / pc"
                value={b.netCostPerPiece != null ? money(b.netCostPerPiece) : null}
                emphasize
              />
            </div>
            <p className="mt-2 text-[11px] text-muted">
              Total = material (sheet kg × sheets × ₹/kg) + cutting
              {state.cuttingChargePerPiece?.trim()
                ? " (qty × ₹/pc)"
                : " (qty × sec ÷ 60 × ₹/min)"}{" "}
              − scrap (total kg × (100 − recovery)% × scrap ₹/kg)
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
