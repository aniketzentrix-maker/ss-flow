"use client";

import { AutoFilters } from "@/components/auto-filters";
import { useSearchParams } from "next/navigation";
import { controlClass } from "@/components/ui";
import { STOCK_STATUSES } from "@/modules/inventory/status";
import { PRODUCT_FORMS } from "@/lib/domain/master-entities";
import { labelFor } from "@/lib/format";

export type InventoryFilterOptions = {
  plants: { id: string; name: string }[];
  categories: { id: string; name: string }[];
  materials: { id: string; name: string; code: string }[];
  grades: string[];
  forms?: string[];
  uoms: string[];
};

export type InventoryFilterField =
  | "q"
  | "plant"
  | "category"
  | "material"
  | "grade"
  | "form"
  | "uom"
  | "status"
  | "type"
  | "from"
  | "to"
  | "minAvailable"
  | "maxAvailable"
  | "thickness"
  | "ref";

const DEFAULT_STATUS = STOCK_STATUSES.map((value) => ({ value, label: labelFor(value) }));

export function InventoryFilterBar({
  action,
  fields,
  options,
  statusOptions = DEFAULT_STATUS,
  typeOptions = [],
  searchPlaceholder = "Search name, code, or batch",
}: {
  action: string;
  fields: InventoryFilterField[];
  options: InventoryFilterOptions;
  statusOptions?: { value: string; label: string }[];
  typeOptions?: { value: string; label: string }[];
  searchPlaceholder?: string;
}) {
  const params = useSearchParams();
  const active = fields
    .map((field) => {
      const value = params.get(field);
      return value ? { field, value } : null;
    })
    .filter((row): row is { field: InventoryFilterField; value: string } => Boolean(row));

  const fieldClass = "grid gap-1 text-sm";
  const selectClass = `${controlClass} h-10`;

  return (
    <AutoFilters action={action} className="space-y-3 rounded-xl border border-border bg-card p-4">
      {["pageSize", "sort", "dir"].map(key => <input key={key} type="hidden" name={key} value={params.get(key) ?? ""} />)}
      <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {fields.includes("q") ? (
          <label className={`${fieldClass} md:col-span-2`}>
            <span className="font-medium">Search</span>
            <input
              name="q"
              className={selectClass}
              defaultValue={params.get("q") ?? ""}
              placeholder={searchPlaceholder}

            />
          </label>
        ) : null}
        {/* Multi-plant factory filter hidden — app runs on a single active entity. */}
        {fields.includes("category") ? (
          <label className={fieldClass}>
            <span className="font-medium">Category</span>
            <select className={selectClass} name="category" defaultValue={params.get("category") ?? ""}>
              <option value="">All categories</option>
              {options.categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("material") ? (
          <label className={fieldClass}>
            <span className="font-medium">Material</span>
            <select className={selectClass} name="material" defaultValue={params.get("material") ?? ""}>
              <option value="">All materials</option>
              {options.materials.map((material) => (
                <option key={material.id} value={material.id}>
                  {material.name} ({material.code})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("grade") ? (
          <label className={fieldClass}>
            <span className="font-medium">Grade</span>
            <select className={selectClass} name="grade" defaultValue={params.get("grade") ?? ""}>
              <option value="">All grades</option>
              {options.grades.map((grade) => (
                <option key={grade} value={grade}>
                  {grade}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("form") ? (
          <label className={fieldClass}>
            <span className="font-medium">Product form</span>
            <select className={selectClass} name="form" defaultValue={params.get("form") ?? ""}>
              <option value="">All forms</option>
              {(options.forms?.length ? options.forms : PRODUCT_FORMS).map((form) => (
                <option key={form} value={form}>
                  {form}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("uom") ? (
          <label className={fieldClass}>
            <span className="font-medium">Unit</span>
            <select className={selectClass} name="uom" defaultValue={params.get("uom") ?? ""}>
              <option value="">All units</option>
              {options.uoms.map((uom) => (
                <option key={uom} value={uom}>
                  {uom}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("status") ? (
          <label className={fieldClass}>
            <span className="font-medium">Status</span>
            <select className={selectClass} name="status" defaultValue={params.get("status") ?? ""}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("type") ? (
          <label className={fieldClass}>
            <span className="font-medium">Movement type</span>
            <select className={selectClass} name="type" defaultValue={params.get("type") ?? ""}>
              <option value="">All types</option>
              {typeOptions.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {fields.includes("from") ? (
          <label className={fieldClass}>
            <span className="font-medium">From</span>
            <input type="date" className={selectClass} name="from" defaultValue={params.get("from") ?? ""} />
          </label>
        ) : null}
        {fields.includes("to") ? (
          <label className={fieldClass}>
            <span className="font-medium">To</span>
            <input type="date" className={selectClass} name="to" defaultValue={params.get("to") ?? ""} />
          </label>
        ) : null}
        {fields.includes("minAvailable") ? (
          <label className={fieldClass}>
            <span className="font-medium">Min available</span>
            <input className={selectClass} name="minAvailable" defaultValue={params.get("minAvailable") ?? ""} inputMode="decimal" />
          </label>
        ) : null}
        {fields.includes("maxAvailable") ? (
          <label className={fieldClass}>
            <span className="font-medium">Max available</span>
            <input className={selectClass} name="maxAvailable" defaultValue={params.get("maxAvailable") ?? ""} inputMode="decimal" />
          </label>
        ) : null}
        {fields.includes("thickness") ? (
          <label className={fieldClass}>
            <span className="font-medium">Thickness</span>
            <input className={selectClass} name="thickness" defaultValue={params.get("thickness") ?? ""} inputMode="decimal" />
          </label>
        ) : null}
        {fields.includes("ref") ? (
          <label className={fieldClass}>
            <span className="font-medium">Reference</span>
            <input className={selectClass} name="ref" defaultValue={params.get("ref") ?? ""} />
          </label>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {active.length ? (
          <p className="text-sm text-muted">
            {active.length} filter{active.length === 1 ? "" : "s"} active
          </p>
        ) : (
          <p className="text-sm text-muted">No filters applied</p>
        )}
      </div>
    </AutoFilters>
  );
}
