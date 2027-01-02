"use client";

import { useEffect, useMemo, useState } from "react";
import { money } from "@/lib/format";
import {
  calculateLaserCutCosting,
  calculateSheetWeightKgFromDensityFactor,
  DEFAULT_LASER_COSTING_DEFAULTS,
  emptyLaserCostingPersistedState,
  LASER_SHEET_DENSITY_FACTOR,
  laserCostingStatusLabel,
  mmToSheetSizeDisplay,
  persistedStateToInput,
  roundWeight,
  roundWeightFarma,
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

/**
 * Formula sheet weight — density 7.885.
 * ≥ .5 fractional → round up to whole kg; else keep 3 dp.
 */
function sheetFormulaWeightKg(state: LaserCostingPersistedState): number | null {
  const widthMm = Number(state.sheetWidthMm);
  const lengthMm = Number(state.sheetLengthMm);
  const thicknessMm = Number(state.sheetThicknessMm);
  if (
    ![widthMm, lengthMm, thicknessMm].every((n) => Number.isFinite(n) && n > 0)
  ) {
    return null;
  }
  return roundWeightFarma(
    calculateSheetWeightKgFromDensityFactor(
      widthMm,
      lengthMm,
      thicknessMm,
      LASER_SHEET_DENSITY_FACTOR,
    ),
  );
}

function formatWeightKg(value: number): string {
  if (Number.isInteger(value)) {
    return value.toLocaleString("en-IN");
  }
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

/** Normalize product thickness spec ("0.6", "0.6 mm") → mm number string. */
function normalizeProductThicknessMm(raw: string | null | undefined): string {
  if (raw == null) return "";
  const cleaned = String(raw).trim().replace(/,/g, "");
  if (!cleaned) return "";
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return "";
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(n);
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

/**
 * Independent laser Farma costing — Excel sheet mode.
 * Weight drives material value (same as Excel Farma orange weight cell).
 */
function withLiveCalculation(
  next: LaserCostingPersistedState,
  options?: { refreshWeightFromFormula?: boolean },
): LaserCostingPersistedState {
  const formulaKg = sheetFormulaWeightKg(next);

  const refresh = options?.refreshWeightFromFormula === true;
  const hasManualWeight =
    next.sheetWeightSource === "manual" && next.sheetWeightKg.trim() !== "";

  let sheetWeightKg = next.sheetWeightKg;
  let sheetWeightSource = next.sheetWeightSource;

  if (refresh || !hasManualWeight) {
    // Auto / formula-driven: Farma weight rounding (≥.5 → up, else 3 dp).
    sheetWeightKg = formulaKg != null ? String(formulaKg) : "";
    sheetWeightSource = formulaKg != null ? "manual" : "calculated";
  }

  const normalized: LaserCostingPersistedState = {
    ...next,
    byProducts: [],
    cuttingChargePerPiece: "",
    sheetWeightKg,
    sheetWeightSource,
    densityKgM3: next.densityKgM3?.trim() || String(DEFAULT_LASER_COSTING_DEFAULTS.densityKgM3),
    sheetSizeUnit: next.sheetSizeUnit === "inch" ? "inch" : "mm",
  };

  const result = calculateLaserCutCosting(persistedStateToInput(normalized));
  return {
    ...normalized,
    status: result.status,
    breakdown: result.status === "calculated" ? result.breakdown : null,
    updatedAt: new Date().toISOString(),
  };
}

export function LaserCutCostingPanel({
  grade,
  thicknessMm,
  value,
  onChange,
}: {
  grade?: string | null;
  /** Product thickness from specs — drives laser costing thickness (read-only). */
  thicknessMm?: string | null;
  /** @deprecated Ignored — laser costing is independent of order quantity. */
  orderQuantity?: string | number | null;
  value: LaserCostingPersistedState | null | undefined;
  onChange: (next: LaserCostingPersistedState) => void;
  /** Kept for API compat; not used. */
  finishedPartWeightKg?: number | null;
}) {
  const [open, setOpen] = useState(true);

  const state = value ?? emptyLaserCostingPersistedState();
  const syncedThicknessMm = normalizeProductThicknessMm(thicknessMm);

  // Keep costing thickness locked to product thickness.
  useEffect(() => {
    if (!syncedThicknessMm) return;
    if (state.sheetThicknessMm.trim() === syncedThicknessMm) return;
    onChange(
      withLiveCalculation(
        {
          ...state,
          sheetThicknessMm: syncedThicknessMm,
          grade: grade?.trim() || state.grade,
        },
        { refreshWeightFromFormula: true },
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedThicknessMm]);

  const result = useMemo(
    () =>
      calculateLaserCutCosting(
        persistedStateToInput({
          ...state,
          sheetThicknessMm: syncedThicknessMm || state.sheetThicknessMm,
        }),
      ),
    [state, syncedThicknessMm],
  );

  const formulaKg = useMemo(
    () =>
      sheetFormulaWeightKg({
        ...state,
        sheetThicknessMm: syncedThicknessMm || state.sheetThicknessMm,
      }),
    [state, syncedThicknessMm],
  );

  function patch(
    partial: Partial<LaserCostingPersistedState>,
    options?: { refreshWeightFromFormula?: boolean },
  ) {
    onChange(
      withLiveCalculation(
        {
          ...state,
          ...partial,
          // Always lock thickness to product specs when available.
          sheetThicknessMm: syncedThicknessMm || partial.sheetThicknessMm || state.sheetThicknessMm,
          grade: grade?.trim() || state.grade,
        },
        options,
      ),
    );
  }

  /** Dimension changes refresh formula weight; other fields keep manual weight. */
  function patchDimensions(partial: Partial<LaserCostingPersistedState>) {
    const { sheetThicknessMm: _ignored, ...rest } = partial;
    patch(rest, { refreshWeightFromFormula: true });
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
  const perKgCost = b.netCostPerKgYieldAdjusted;
  const sizeUnit: LaserSheetSizeUnit =
    state.sheetSizeUnit === "inch" ? "inch" : "mm";
  const sizeUnitLabel = sizeUnit === "inch" ? "inch" : "mm";

  function setSheetSizeUnit(nextUnit: LaserSheetSizeUnit) {
    if (nextUnit === sizeUnit) return;
    patchDimensions({ sheetSizeUnit: nextUnit });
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
            Sheet size, nesting & rates for laser cut costing.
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
            <Field label={`Sheet width (${sizeUnitLabel})`}>
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder={sizeUnit === "inch" ? "e.g. 50" : "e.g. 1270"}
                value={formatSheetSizeDisplay(state.sheetWidthMm, sizeUnit)}
                onChange={(e) =>
                  patchDimensions({
                    sheetWidthMm: parseSheetSizeInputToMm(e.target.value, sizeUnit),
                  })
                }
              />
            </Field>
            <Field label={`Sheet length (${sizeUnitLabel})`}>
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder={sizeUnit === "inch" ? "e.g. 98.43" : "e.g. 2500"}
                value={formatSheetSizeDisplay(state.sheetLengthMm, sizeUnit)}
                onChange={(e) =>
                  patchDimensions({
                    sheetLengthMm: parseSheetSizeInputToMm(e.target.value, sizeUnit),
                  })
                }
              />
            </Field>
            <Field label="Thickness (mm)" hint="Same as product thickness above">
              <input
                className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
                type="number"
                min="0.001"
                step="any"
                readOnly
                disabled
                placeholder="Select thickness above"
                value={syncedThicknessMm || state.sheetThicknessMm}
              />
            </Field>
            <Field
              label="Recovery %"
              hint={`Default ${DEFAULT_LASER_COSTING_DEFAULTS.recoveryPct}`}
            >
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
            <Field label="Utilization %">
              <input
                className={fieldClass}
                type="number"
                min="0"
                max="100"
                step="any"
                placeholder="e.g. 49"
                value={state.utilizationPct}
                onChange={(e) =>
                  patch({
                    utilizationPct: e.target.value,
                    utilizationSource: "manual",
                  })
                }
              />
            </Field>
            <Field label="No. of pcs per sheet">
              <input
                className={fieldClass}
                type="number"
                min="1"
                step="1"
                placeholder="e.g. 1490"
                value={state.piecesPerSheet}
                onChange={(e) => patch({ piecesPerSheet: e.target.value })}
              />
            </Field>
            <Field label="Timing per pc (sec)">
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 30"
                value={state.timePerPieceSec}
                onChange={(e) => patch({ timePerPieceSec: e.target.value })}
              />
            </Field>
            <Field
              label="Per minute charge (₹)"
              hint={`Default ${DEFAULT_LASER_COSTING_DEFAULTS.cuttingRatePerMin}`}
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
            <Field label="Material price (₹/kg)">
              <input
                className={fieldClass}
                type="number"
                min="0"
                step="any"
                placeholder="e.g. 152"
                value={state.materialPricePerKg}
                onChange={(e) => patch({ materialPricePerKg: e.target.value })}
              />
            </Field>
            <Field
              label="Scrap price (₹/kg)"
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
            <Field label="Weight / sheet (kg)">
              <div className="flex gap-2">
                <input
                  className={fieldClass}
                  type="number"
                  min="0.001"
                  step="0.001"
                  placeholder="e.g. 62.587"
                  value={state.sheetWeightKg}
                  onChange={(e) =>
                    patch({
                      sheetWeightKg: e.target.value,
                      sheetWeightSource: "manual",
                    })
                  }
                />
                {formulaKg != null ? (
                  <button
                    type="button"
                    className="h-10 shrink-0 rounded-[10px] border border-border bg-muted/20 px-3 text-xs font-medium text-foreground hover:bg-muted/40"
                    title="Reset weight from sheet size"
                    onClick={() =>
                      patch(
                        {
                          sheetWeightKg: String(formulaKg),
                          sheetWeightSource: "manual",
                        },
                        { refreshWeightFromFormula: true },
                      )
                    }
                  >
                    Auto
                  </button>
                ) : null}
              </div>
            </Field>
            <Field label="Time per sheet (min)">
              <input
                className={`${fieldClass} bg-muted/30 cursor-not-allowed opacity-90`}
                readOnly
                disabled
                placeholder="—"
                value={
                  b.timePerSheetMin != null ? formatNum(b.timePerSheetMin) : ""
                }
              />
            </Field>
          </div>

          <div className="rounded-lg border border-border bg-muted/10 px-3 py-2">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
              Per sheet / per pc costing
            </p>
            {result.status === "incomplete" ? (
              <p className="mb-2 text-xs text-amber-800">Missing: {result.missing.join(", ")}</p>
            ) : null}
            {result.status === "invalid" ? (
              <p className="mb-2 text-xs text-danger">{result.errors.join(" · ")}</p>
            ) : null}
            <div className="grid gap-x-6 sm:grid-cols-2">
              <SummaryRow
                label="Weight (kg)"
                value={b.sheetWeightKg != null ? `${formatWeightKg(b.sheetWeightKg)} kg` : null}
              />
              <SummaryRow
                label="Time per sheet"
                value={
                  b.timePerSheetMin != null ? `${formatNum(b.timePerSheetMin)} min` : null
                }
              />
              <SummaryRow
                label="Material value"
                value={b.materialCost != null ? money(b.materialCost) : null}
              />
              <SummaryRow
                label="Add : cutting"
                value={b.cuttingCost != null ? money(b.cuttingCost) : null}
              />
              <SummaryRow
                label="Total"
                value={b.subtotal != null ? money(b.subtotal) : null}
              />
              <SummaryRow
                label={`Less : scrap${scrapPct != null ? ` (${formatNum(scrapPct, 0)}%)` : ""}`}
                value={b.scrapCredit != null ? money(b.scrapCredit) : null}
              />
              <SummaryRow
                label="Net price per sheet"
                value={b.netSheetCost != null ? money(b.netSheetCost) : null}
                emphasize
              />
              <SummaryRow
                label="Net price per pc"
                value={b.netCostPerPiece != null ? money(b.netCostPerPiece) : null}
                emphasize
              />
              <SummaryRow
                label="Per kg cost"
                value={perKgCost != null ? `${money(perKgCost)} / kg` : null}
                emphasize
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
