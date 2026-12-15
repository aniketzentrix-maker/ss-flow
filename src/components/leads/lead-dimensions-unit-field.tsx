"use client";

import {
  cmInputToMm,
  dimensionMetaKeys,
  formatLinearMm,
  inchInputToMm,
  linearInputToMm,
  parseLinearDimensionUnit,
  parsePositiveNumber,
  type LinearDimensionInputUnit,
} from "@/lib/domain/dimension-units";

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

const unitToggleClass = (active: boolean) =>
  `rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
    active
      ? "border-info bg-info/10 text-info"
      : "border-border bg-card text-muted hover:bg-muted/40"
  }`;

const SPEC_KEY = "dimensions";

export function LeadDimensionsUnitField({
  label,
  specs,
  onSpecsChange,
  disabled,
  required,
}: {
  label?: string;
  specs: Record<string, string>;
  onSpecsChange: (next: Record<string, string>) => void;
  disabled?: boolean;
  required?: boolean;
}) {
  const meta = dimensionMetaKeys(SPEC_KEY);
  const unit = parseLinearDimensionUnit(specs[meta.inputUnit]);
  const mmValue = specs[SPEC_KEY] ?? "";
  const cmRaw = specs[meta.enteredCm] ?? "";
  const inchRaw = specs[meta.enteredInch] ?? "";

  const convertedPreview =
    unit === "inch" && inchRaw
      ? inchInputToMm(inchRaw)
      : unit === "cm" && cmRaw
        ? cmInputToMm(cmRaw)
        : null;

  function clearUnitExtras(next: Record<string, string>) {
    delete next[meta.enteredInch];
    delete next[meta.enteredCm];
    delete next[meta.convertedMm];
  }

  function setUnit(nextUnit: LinearDimensionInputUnit) {
    const next = { ...specs, [meta.inputUnit]: nextUnit };
    clearUnitExtras(next);
    delete next[SPEC_KEY];
    if (nextUnit === "cm") next[meta.enteredCm] = "";
    if (nextUnit === "inch") next[meta.enteredInch] = "";
    onSpecsChange(next);
  }

  function applyMm(value: string) {
    const next = { ...specs, [meta.inputUnit]: "mm" };
    clearUnitExtras(next);
    if (value.trim()) next[SPEC_KEY] = value.trim();
    else delete next[SPEC_KEY];
    onSpecsChange(next);
  }

  function applyCm(raw: string) {
    if (!raw.trim()) {
      const next = { ...specs, [meta.inputUnit]: "cm", [meta.enteredCm]: "" };
      delete next[SPEC_KEY];
      delete next[meta.convertedMm];
      delete next[meta.enteredInch];
      onSpecsChange(next);
      return;
    }
    const mm = cmInputToMm(raw);
    if (mm == null) {
      onSpecsChange({
        ...specs,
        [meta.inputUnit]: "cm",
        [meta.enteredCm]: raw.trim(),
      });
      return;
    }
    const exact = formatLinearMm(mm);
    onSpecsChange({
      ...specs,
      [meta.inputUnit]: "cm",
      [meta.enteredCm]: raw.trim(),
      [meta.convertedMm]: exact,
      [SPEC_KEY]: exact,
    });
  }

  function applyInch(raw: string) {
    if (!raw.trim()) {
      const next = { ...specs, [meta.inputUnit]: "inch", [meta.enteredInch]: "" };
      delete next[SPEC_KEY];
      delete next[meta.convertedMm];
      delete next[meta.enteredCm];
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
      [SPEC_KEY]: exact,
    });
  }

  const fieldLabel = label ?? "Required dimensions";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {(["mm", "cm", "inch"] as const).map((option) => (
          <button
            key={option}
            type="button"
            disabled={disabled}
            className={unitToggleClass(unit === option)}
            onClick={() => setUnit(option)}
          >
            {option}
          </button>
        ))}
      </div>

      {unit === "mm" ? (
        <input
          className={fieldClass}
          type="number"
          min="0.001"
          step="any"
          disabled={disabled}
          required={required}
          placeholder={`${fieldLabel} in mm`}
          value={mmValue}
          onChange={(e) => applyMm(e.target.value)}
        />
      ) : unit === "cm" ? (
        <div className="space-y-2">
          <input
            className={fieldClass}
            type="number"
            min="0.001"
            step="any"
            disabled={disabled}
            required={required}
            placeholder={`e.g. 45.72 cm`}
            value={cmRaw}
            onChange={(e) => applyCm(e.target.value)}
          />
          {convertedPreview != null ? (
            <p className="text-xs text-muted">
              Converted:{" "}
              <span className="font-semibold text-foreground">
                {formatLinearMm(convertedPreview)} mm
              </span>
            </p>
          ) : cmRaw.trim() && parsePositiveNumber(cmRaw) == null ? (
            <p className="text-xs font-medium text-warning">Enter a valid cm value.</p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <input
            className={fieldClass}
            type="text"
            inputMode="decimal"
            disabled={disabled}
            required={required}
            placeholder={`e.g. 18 or 18.5 inch`}
            value={inchRaw}
            onChange={(e) => applyInch(e.target.value)}
          />
          {convertedPreview != null ? (
            <p className="text-xs text-muted">
              Converted:{" "}
              <span className="font-semibold text-foreground">
                {formatLinearMm(convertedPreview)} mm
              </span>
            </p>
          ) : inchRaw.trim() && linearInputToMm(inchRaw, "inch") == null ? (
            <p className="text-xs font-medium text-warning">Enter a valid inch value.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
