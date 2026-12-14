"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  calculateLaserCutCosting,
  DEFAULT_LASER_COSTING_DEFAULTS,
  emptyLaserCostingPersistedState,
  laserCostingStatusLabel,
  persistedStateToInput,
  type LaserCostingPersistedState,
} from "@/lib/domain/laser-cut-costing";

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

/** Keep sheet weight auto-calculated — never ask the user for kg unless needed. */
function withLiveCalculation(next: LaserCostingPersistedState): LaserCostingPersistedState {
  const normalized: LaserCostingPersistedState = {
    ...next,
    byProducts: [],
    sheetWeightSource: "calculated",
    densityKgM3: next.densityKgM3?.trim() || String(DEFAULT_LASER_COSTING_DEFAULTS.densityKgM3),
  };
  const result = calculateLaserCutCosting(persistedStateToInput(normalized));
  return {
    ...normalized,
    sheetWeightKg:
      result.breakdown.sheetWeightKg != null ? String(result.breakdown.sheetWeightKg) : "",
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
  thicknessMm?: string | null;
  value: LaserCostingPersistedState | null | undefined;
  onChange: (next: LaserCostingPersistedState) => void;
  /** Kept for API compat; finished-part weight is not shown in the simplified UI. */
  finishedPartWeightKg?: number | null;
}) {
  const [open, setOpen] = useState(true);
  const seededThickness = useRef(false);

  const state = value ?? emptyLaserCostingPersistedState();

  useEffect(() => {
    const t = (thicknessMm ?? "").trim();
    if (!t || seededThickness.current) return;
    if (state.sheetThicknessMm.trim()) {
      seededThickness.current = true;
      return;
    }
    seededThickness.current = true;
    onChange(
      withLiveCalculation({
        ...state,
        sheetThicknessMm: t,
        grade: grade?.trim() || state.grade,
        sheetWeightSource: "calculated",
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thicknessMm]);

  useEffect(() => {
    const g = grade?.trim();
    if (!g || state.grade === g) return;
    onChange(withLiveCalculation({ ...state, grade: g, sheetWeightSource: "calculated" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grade]);

  const result = useMemo(
    () => calculateLaserCutCosting(persistedStateToInput(state)),
    [state],
  );

  function patch(partial: Partial<LaserCostingPersistedState>) {
    onChange(
      withLiveCalculation({
        ...state,
        ...partial,
        sheetWeightSource: "calculated",
      }),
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
            Sheet size, nesting & rates — weight and totals calculate automatically.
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
          {/* Excel-aligned inputs only */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Sheet width (mm)">
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder="e.g. 1270"
                value={state.sheetWidthMm}
                onChange={(e) => patch({ sheetWidthMm: e.target.value })}
              />
            </Field>
            <Field label="Sheet length (mm)">
              <input
                className={fieldClass}
                type="number"
                min="0.001"
                step="any"
                placeholder="e.g. 2500"
                value={state.sheetLengthMm}
                onChange={(e) => patch({ sheetLengthMm: e.target.value })}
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
            <Field label="Timing per pc (sec)">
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
          </div>
        </div>
      ) : null}
    </section>
  );
}
