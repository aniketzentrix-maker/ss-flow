"use client";

import { CreatableSpecSelect } from "@/components/ui/creatable-spec-select";
import {
  COMMON_GAUGES,
  applySharedMmGaugeUnit,
  formatThicknessMm,
  gaugeInputToThicknessMm,
  gaugeOptionLabel,
  gaugeToThicknessMm,
  parseGaugeNumber,
  snapThicknessToOptions,
  thicknessInputToGauge,
  thicknessMmOptions,
  THICKNESS_CONVERTED_MM_SPEC_KEY,
  THICKNESS_GAUGE_SPEC_KEY,
  THICKNESS_GAUGE_SYSTEM_SPEC_KEY,
  THICKNESS_INPUT_UNIT_SPEC_KEY,
  type ThicknessInputUnit,
} from "@/lib/domain/sheet-gauge";

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

const unitToggleClass = (active: boolean) =>
  `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
    active
      ? "border-info bg-info/10 text-info"
      : "border-border bg-card text-muted hover:bg-muted/40"
  }`;

export function LeadThicknessField({
  specs,
  options,
  widthOptions = [],
  onSpecsChange,
  onGaugeThicknessMm,
  canManageProducts,
  draftOnly = false,
  categoryId,
  parentProductId,
  disabled,
}: {
  specs: Record<string, string>;
  options: string[];
  /** Catalog width options — kept in sync when shared mm/gauge unit changes. */
  widthOptions?: string[];
  onSpecsChange: (next: Record<string, string>) => void;
  onGaugeThicknessMm?: (mm: string) => void;
  canManageProducts: boolean;
  draftOnly?: boolean;
  categoryId?: string;
  parentProductId?: string;
  disabled?: boolean;
  datalistId?: string;
}) {
  const unit: ThicknessInputUnit =
    specs[THICKNESS_INPUT_UNIT_SPEC_KEY] === "gauge" ? "gauge" : "mm";
  const gaugeRaw = specs[THICKNESS_GAUGE_SPEC_KEY] ?? "";
  const mmValue = specs.thickness ?? "";
  const mmOptions = thicknessMmOptions(options);
  const gaugeOptions = COMMON_GAUGES.map((gauge) => ({
    value: String(gauge),
    label: gaugeOptionLabel(gauge),
  }));

  function setUnit(next: ThicknessInputUnit) {
    const nextSpecs = applySharedMmGaugeUnit(specs, next, options, widthOptions);
    onSpecsChange(nextSpecs);
    onGaugeThicknessMm?.(
      nextSpecs[THICKNESS_CONVERTED_MM_SPEC_KEY]?.trim() || nextSpecs.thickness?.trim() || "",
    );
  }

  function applyMmThickness(thickness: string) {
    const next: Record<string, string> = {
      ...specs,
      thickness,
      [THICKNESS_INPUT_UNIT_SPEC_KEY]: "mm",
    };
    const matchedGauge = thickness.trim() ? thicknessInputToGauge(thickness) : null;
    if (matchedGauge != null) {
      next[THICKNESS_GAUGE_SPEC_KEY] = String(matchedGauge);
      next[THICKNESS_GAUGE_SYSTEM_SPEC_KEY] = "farma";
      next[THICKNESS_CONVERTED_MM_SPEC_KEY] = formatThicknessMm(
        gaugeToThicknessMm(matchedGauge)!,
      );
    } else {
      delete next[THICKNESS_GAUGE_SPEC_KEY];
      delete next[THICKNESS_GAUGE_SYSTEM_SPEC_KEY];
      delete next[THICKNESS_CONVERTED_MM_SPEC_KEY];
    }
    if (!thickness.trim()) delete next.thickness;
    onSpecsChange(next);
    onGaugeThicknessMm?.(thickness.trim());
  }

  function applyGauge(raw: string) {
    const mm = gaugeInputToThicknessMm(raw);
    if (!raw.trim()) {
      const next: Record<string, string> = {
        ...specs,
        [THICKNESS_INPUT_UNIT_SPEC_KEY]: "gauge",
        [THICKNESS_GAUGE_SPEC_KEY]: "",
        [THICKNESS_GAUGE_SYSTEM_SPEC_KEY]: "farma",
      };
      delete next.thickness;
      delete next[THICKNESS_CONVERTED_MM_SPEC_KEY];
      onSpecsChange(next);
      onGaugeThicknessMm?.("");
      return;
    }
    if (mm == null) {
      const next: Record<string, string> = {
        ...specs,
        [THICKNESS_INPUT_UNIT_SPEC_KEY]: "gauge",
        [THICKNESS_GAUGE_SYSTEM_SPEC_KEY]: "farma",
        [THICKNESS_GAUGE_SPEC_KEY]: raw.trim(),
      };
      delete next.thickness;
      delete next[THICKNESS_CONVERTED_MM_SPEC_KEY];
      onSpecsChange(next);
      onGaugeThicknessMm?.("");
      return;
    }
    const exactMm = formatThicknessMm(mm);
    const catalog = snapThicknessToOptions(mm, mmOptions);
    const next: Record<string, string> = {
      ...specs,
      [THICKNESS_INPUT_UNIT_SPEC_KEY]: "gauge",
      [THICKNESS_GAUGE_SYSTEM_SPEC_KEY]: "farma",
      [THICKNESS_GAUGE_SPEC_KEY]: String(parseGaugeNumber(raw) ?? raw.trim()),
      [THICKNESS_CONVERTED_MM_SPEC_KEY]: exactMm,
      thickness: catalog,
    };
    onSpecsChange(next);
    onGaugeThicknessMm?.(exactMm);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled} className={unitToggleClass(unit === "mm")} onClick={() => setUnit("mm")}>
          mm
        </button>
        <button
          type="button"
          disabled={disabled}
          className={unitToggleClass(unit === "gauge")}
          onClick={() => setUnit("gauge")}
        >
          Gauge
        </button>
      </div>

      {unit === "mm" ? (
        <CreatableSpecSelect
          fieldName="thickness"
          fieldLabel="Thickness"
          unit="mm"
          value={mmValue}
          disabled={disabled}
          onChange={(val) => applyMmThickness(val)}
          options={mmOptions}
          canCreate={canManageProducts || draftOnly} draftOnly={draftOnly}
          categoryId={categoryId}
          productId={parentProductId}
          ariaLabel="Thickness in mm"
          placeholder="Select or type mm…"
        />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          <select
            className={fieldClass}
            disabled={disabled}
            aria-label="Select gauge from Farma chart"
            value={
              COMMON_GAUGES.some((g) => String(g) === gaugeRaw.replace(/^(swg|gauge)\s*/i, ""))
                ? gaugeRaw.replace(/^(swg|gauge)\s*/i, "")
                : ""
            }
            onChange={(event) => applyGauge(event.target.value)}
          >
            <option value="">Select gauge…</option>
            {gaugeOptions.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            className={fieldClass}
            type="number"
            min={8}
            max={30}
            step={1}
            disabled={disabled}
            aria-label="Type gauge number"
            placeholder="Or type gauge…"
            value={gaugeRaw.replace(/^(swg|gauge)\s*/i, "")}
            onChange={(event) => applyGauge(event.target.value)}
          />
        </div>
      )}
    </div>
  );
}
