"use client";

import {
  dimensionMetaKeys,
  farmaInches,
  inchToMm,
  formatLinearMm,
  inchInputToMm,
  parseInchValue,
} from "@/lib/domain/dimension-units";

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

const unitToggleClass = (active: boolean) =>
  `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
    active
      ? "border-info bg-info/10 text-info"
      : "border-border bg-card text-muted hover:bg-muted/40"
  }`;

type DimensionSpecKey =
  | "diameter"
  | "wireDiameterMm"
  | "innerDiameterMm"
  | "outerDiameterMm"
  | "length";

export type LeadDimensionSpecKey = DimensionSpecKey;

export function LeadDimensionMmField({
  specKey,
  label,
  specs,
  onSpecsChange,
  disabled,
}: {
  specKey: DimensionSpecKey;
  label: string;
  specs: Record<string, string>;
  onSpecsChange: (next: Record<string, string>) => void;
  disabled?: boolean;
}) {
  const meta = dimensionMetaKeys(specKey);
  const unit = specs[meta.inputUnit] === "inch" ? "inch" : "mm";
  const mmValue = specs[specKey] ?? "";
  const inchRaw = specs[meta.enteredInch] ?? "";

  function setUnit(next: "mm" | "inch") {
    const nextSpecs = { ...specs, [meta.inputUnit]: next };
    if (next === "mm") {
      delete nextSpecs[meta.enteredInch];
      delete nextSpecs[meta.convertedMm];
    } else {
      delete nextSpecs[specKey];
      nextSpecs[meta.enteredInch] = "";
    }
    onSpecsChange(nextSpecs);
  }

  function applyMm(value: string) {
    const next = { ...specs };
    next[meta.inputUnit] = "mm";
    delete next[meta.enteredInch];
    delete next[meta.convertedMm];
    if (value.trim()) next[specKey] = value.trim();
    else delete next[specKey];
    onSpecsChange(next);
  }

  function applyInch(raw: string) {
    if (!raw.trim()) {
      const next = { ...specs, [meta.inputUnit]: "inch", [meta.enteredInch]: "" };
      delete next[specKey];
      delete next[meta.convertedMm];
      onSpecsChange(next);
      return;
    }
    const mm = inchInputToMm(raw);
    if (mm == null) {
      onSpecsChange({
        ...specs,
        [meta.inputUnit]: "inch",
        [meta.enteredInch]: raw.trim(),
      });
      return;
    }
    const exact = formatLinearMm(mm);
    onSpecsChange({
      ...specs,
      [meta.inputUnit]: "inch",
      [meta.enteredInch]: raw.trim(),
      [meta.convertedMm]: exact,
      [specKey]: exact,
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={disabled} className={unitToggleClass(unit === "mm")} onClick={() => setUnit("mm")}>
          mm
        </button>
        <button type="button" disabled={disabled} className={unitToggleClass(unit === "inch")} onClick={() => setUnit("inch")}>
          inch
        </button>
      </div>

      {unit === "mm" ? (
        <input
          className={fieldClass}
          type="number"
          min="0.001"
          step="any"
          disabled={disabled}
          placeholder={`${label} in mm`}
          value={mmValue}
          onChange={(e) => applyMm(e.target.value)}
        />
      ) : (
        <div className="space-y-2">
          <input
            className={fieldClass}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            placeholder={`e.g. 8 or 8.5 inch`}
            value={inchRaw}
            onChange={(e) => applyInch(e.target.value)}
          />
          {inchRaw.trim() && parseInchValue(inchRaw) == null ? (
            <p className="text-xs font-medium text-warning">Enter a valid inch value.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * Farma length/breadth: user can type mm or inch.
 * The spec key always stores inches so catalog match and sheet-blank weight stay unchanged.
 */
export function LeadInchMmField({
  specKey,
  specs,
  onSpecsChange,
  disabled,
}: {
  specKey: "length" | "breadth";
  specs: Record<string, string>;
  onSpecsChange: (next: Record<string, string>) => void;
  disabled?: boolean;
}) {
  const unitKey = `${specKey}InputUnit`;
  const inchKey = `${specKey}Inch`;
  const enteredMmKey = `${specKey}EnteredMm`;
  const unit = specs[unitKey] === "mm" ? "mm" : "inch";
  const inches = specs[specKey] ?? "";
  const value = unit === "mm" ? specs[enteredMmKey] ?? "" : inches;

  function update(nextUnit: "mm" | "inch", raw: string, canonical: string) {
    const next = { ...specs, [unitKey]: nextUnit };
    delete next[inchKey];
    delete next[enteredMmKey];
    delete next[specKey];
    if (raw) next[nextUnit === "mm" ? enteredMmKey : inchKey] = raw;
    if (canonical) next[specKey] = canonical;
    onSpecsChange(next);
  }

  function setUnit(next: "mm" | "inch") {
    if (unit === next) return;
    const raw = next === "mm" && inches ? String(inchToMm(Number(inches))) : inches;
    update(next, raw, inches);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {(["mm", "inch"] as const).map((option) => (
          <button
            key={option}
            type="button"
            disabled={disabled}
            aria-pressed={unit === option}
            className={unitToggleClass(unit === option)}
            onClick={() => setUnit(option)}
          >
            {option}
          </button>
        ))}
      </div>
      <input
        className={fieldClass}
        type="number"
        inputMode="decimal"
        step="any"
        min={unit === "mm" ? "0.001" : "0.0001"}
        disabled={disabled}
        placeholder={unit === "mm" ? "e.g. 292.1 mm" : "e.g. 11.5 inch"}
        value={value}
        onChange={(event) => {
          const raw = event.target.value;
          update(unit, raw, unit === "mm" ? farmaInches(raw) : Number(raw) > 0 ? raw : "");
        }}
      />
      {value && !inches ? (
        <p className="text-xs font-medium text-warning">Enter a positive {unit} value.</p>
      ) : unit === "mm" && inches ? (
        <p className="text-xs text-muted">{inches} inch</p>
      ) : null}
    </div>
  );
}
