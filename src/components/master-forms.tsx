"use client";

export { ProductCreateForm } from "./masters/product-form";
import { useForm, useWatch } from "react-hook-form";
import { FormFeedback } from "@/components/form-feedback";
import { Button, Field, controlClass, mobileInputProps, mobileValidation } from "@/components/ui";
import { CreatableSpecSelect } from "@/components/ui/creatable-spec-select";
import { usePost } from "@/components/use-post";
import { formatUomLabel } from "@/lib/domain/uom";
import {
  BUSINESS_ROOTS,
  type BusinessKind,
} from "@/lib/domain/business-categories";
import { MATERIAL_SPEC_FIELDS, type MaterialSpecKey } from "@/lib/domain/material-specifications";


export function MachineForm({
  departments,
  redirectTo = "/machines",
}: {
  departments: { id: string; name: string }[];
  redirectTo?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({ defaultValues: { code: "", name: "", machineType: "slitting", departmentId: "", readingRequired: true } });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post("/api/v1/machines", values, {
          redirectTo,
          successMessage: "Machine created successfully.",
        }),
      )}
    >
      <Field label="Code" required><input className={controlClass} required placeholder="SL-02" {...form.register("code")} /></Field>
      <Field label="Name" required><input className={controlClass} required placeholder="Slitter 2" {...form.register("name")} /></Field>
      <Field label="Type" required><input className={controlClass} required placeholder="slitting" {...form.register("machineType")} /></Field>
      <Field label="Department">
        <select className={controlClass} {...form.register("departmentId")}>
          <option value="">None</option>
          {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" {...form.register("readingRequired")} />
        Opening and closing readings are required
      </label>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create machine</Button>
      </div>
    </form>
  );
}

export function DieForm() {
  const { post, error, success, pending } = usePost();
  const form = useForm({ defaultValues: { code: "", name: "", dieType: "slitting", lifeLimit: "100000" } });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post("/api/v1/dies", values, {
          redirectTo: "/dies",
          successMessage: "Die created successfully.",
        }),
      )}
    >
      <Field label="Code" required><input className={controlClass} required placeholder="DIE-02" {...form.register("code")} /></Field>
      <Field label="Name" required><input className={controlClass} required {...form.register("name")} /></Field>
      <Field label="Type" required><input className={controlClass} required placeholder="slitting" {...form.register("dieType")} /></Field>
      <Field label="Life limit"><input className={controlClass} {...form.register("lifeLimit")} /></Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create die</Button>
      </div>
    </form>
  );
}

type CategoryFormValues = {
  code: string;
  name: string;
  parentId: string;
  categoryType: "raw_material" | "wip" | "finished_goods" | "consumable" | "scrap";
  productForm: string;
  requiredSpecs: MaterialSpecKey[];
  description: string;
  status: "active" | "inactive";
};

export function CategoryForm({
  parents,
  categoryId,
  initial,
  redirectTo = "/categories",
  submitLabel = "Create category",
  isBusinessRoot = false,
}: {
  parents: { id: string; name: string; isBusinessRoot?: boolean; businessKind?: BusinessKind | null }[];
  categoryId?: string;
  initial?: Partial<CategoryFormValues>;
  redirectTo?: string;
  submitLabel?: string;
  isBusinessRoot?: boolean;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm<CategoryFormValues>({
    defaultValues: {
      code: "",
      name: "",
      parentId: "",
      categoryType: "finished_goods",
      productForm: "",
      requiredSpecs: [],
      description: "",
      status: "active",
      ...initial,
    },
  });
  const url = categoryId ? `/api/v1/categories/${categoryId}` : "/api/v1/categories";
  const isEdit = Boolean(categoryId);
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(url, values, {
          redirectTo,
          successMessage: isEdit ? "Category updated successfully." : "Category created successfully.",
        }),
      )}
    >
      <Field label="Business parent" required>
        <select className={controlClass} required={!isBusinessRoot} disabled={isBusinessRoot} {...form.register("parentId")}>
          <option value="">Select Trading or Manufactured…</option>
          {parents
            .filter((item) => item.isBusinessRoot)
            .map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          {parents.some((item) => !item.isBusinessRoot) ? (
            <optgroup label="Existing subcategories">
              {parents
                .filter((item) => !item.isBusinessRoot)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.businessKind === "trading"
                      ? "Trading"
                      : item.businessKind === "manufactured"
                        ? "Manufactured"
                        : "Other"}{" "}
                    · {item.name}
                  </option>
                ))}
            </optgroup>
          ) : null}
        </select>
      </Field>
      {isBusinessRoot ? (
        <p className="md:col-span-2 text-sm text-muted">
          This is a top-level business category. Products and subcategories sit under it; it cannot be renamed, reparented, or replaced.
        </p>
      ) : (
        <p className="md:col-span-2 text-sm text-muted">
          New categories must sit under Trading Products or Manufactured Products. Inventory type (raw, WIP, finished) is a subcategory, not a third business line.
        </p>
      )}
      <Field label="Category name" required>
        <input className={controlClass} required disabled={isBusinessRoot} {...form.register("name")} />
      </Field>
      <Field label="Category code" required>
        <input className={controlClass} required placeholder="UTN" disabled={isBusinessRoot} {...form.register("code")} />
      </Field>
      <Field label="Category type" required>
        <select className={controlClass} {...form.register("categoryType")}>
          <option value="raw_material">Raw material</option>
          <option value="wip">WIP / semi-finished</option>
          <option value="finished_goods">Finished goods</option>
          <option value="consumable">Consumable</option>
          <option value="scrap">Scrap & waste</option>
        </select>
      </Field>
      <Field label="Product form">
        <select className={controlClass} {...form.register("productForm")}>
          <option value="">Not set</option>
          <option value="coil">Coil</option>
          <option value="sheet">Sheet</option>
          <option value="circle">Circle</option>
          <option value="blank">Blank</option>
          <option value="wire">Wire</option>
          <option value="rod">Rod</option>
          <option value="pipe">Pipe</option>
          <option value="utensil">Utensil</option>
          <option value="component">Component</option>
          <option value="other">Other</option>
        </select>
      </Field>
      <fieldset className="md:col-span-2">
        <legend className="mb-2 text-sm font-medium">Required material specifications</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {MATERIAL_SPEC_FIELDS.map((spec) => (
            <label key={spec.key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" value={spec.key} {...form.register("requiredSpecs")} />
              {spec.label}{spec.unit ? ` (${spec.unit})` : ""}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Status">
        <select className={controlClass} {...form.register("status")}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </Field>
      <div className="md:col-span-2">
        <Field label="Description">
          <input className={controlClass} {...form.register("description")} />
        </Field>
      </div>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>{submitLabel}</Button>
      </div>
    </form>
  );
}

type CatalogCategoryOption = {
  id: string;
  name: string;
  code: string;
  parentId: string | null;
  requiredSpecs?: string[];
  businessKind: BusinessKind | null;
  isBusinessRoot: boolean;
};

export function MaterialForm({
  categories,
  units,
  productId,
  initial,
  redirectTo = "/products?tab=products",
  submitLabel = "Create stock SKU",
}: {
  categories: CatalogCategoryOption[];
  units: { symbol: string; name: string }[];
  productId?: string;
  initial?: Record<string, unknown>;
  redirectTo?: string;
  submitLabel?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      name: "",
      code: "",
      categoryId: "",
      productType: "finished" as "raw_material" | "semi_finished" | "finished" | "consumable",
      shape: "product",
      description: "",
      grade: "",
      thickness: "",
      width: "",
      length: "",
      diameter: "",
      weightPerPiece: "",
      minOrderQty: "",
      uom: "",
      batchTracking: true,
      purchaseAllowed: true,
      salesAllowed: true,
      manufacturingAllowed: true,
      status: "active" as "active" | "inactive",
      ...initial,
    },
  });
  const selectedUom = form.watch("uom");
  const selectedCategoryId = form.watch("categoryId");
  const requiredSpecs = categories.find((item) => item.id === selectedCategoryId)?.requiredSpecs ?? [];
  const url = productId ? `/api/v1/masters/materials/${productId}` : "/api/v1/masters/materials";
  const isEdit = Boolean(productId);
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(url, values, {
          redirectTo,
          successMessage: isEdit ? "Product updated successfully." : "Product created successfully.",
        }),
      )}
    >
      <Field label="Product name" required><input className={controlClass} required {...form.register("name")} /></Field>
      <Field label="SKU / code"><input className={controlClass} placeholder="Auto if blank" {...form.register("code")} /></Field>
      <Field label="Category">
        <select className={controlClass} {...form.register("categoryId")}>
          <option value="">Select category</option>
          <optgroup label={BUSINESS_ROOTS.trading.name}>
            {categories
              .filter((item) => item.businessKind === "trading")
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.isBusinessRoot ? item.name : item.name} ({item.code})
                </option>
              ))}
          </optgroup>
          <optgroup label={BUSINESS_ROOTS.manufactured.name}>
            {categories
              .filter((item) => item.businessKind === "manufactured")
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.code})
                </option>
              ))}
          </optgroup>
        </select>
      </Field>
      <Field label="Stock UOM">
        <select className={controlClass} {...form.register("uom")}>
          <option value="">Select unit</option>
          {units.map((unit) => (
            <option key={unit.symbol} value={unit.symbol}>
              {formatUomLabel(unit.symbol)}
            </option>
          ))}
          {selectedUom && !units.some((unit) => unit.symbol === selectedUom) ? (
            <option value={selectedUom}>{formatUomLabel(selectedUom)}</option>
          ) : null}
        </select>
      </Field>
      {MATERIAL_SPEC_FIELDS.map((spec) => (
        <Field key={spec.key} label={`${spec.label}${spec.unit ? ` (${spec.unit})` : ""}`} required={requiredSpecs.includes(spec.key)}>
          <CreatableSpecSelect
            fieldName={spec.key}
            fieldLabel={spec.label}
            unit={spec.unit || undefined}
            value={form.watch(spec.key) ?? ""}
            onChange={(val) => form.setValue(spec.key, val)}
            options={[]}
            canCreate={spec.key !== "grade"}
            categoryId={selectedCategoryId || undefined}
            productId={productId}
            placeholder={`Select or add ${spec.label.toLowerCase()}…`}
          />
        </Field>
      ))}
      <Field label="Min order qty (MOQ)">
        <input
          className={controlClass}
          type="number"
          min="0"
          step="any"
          placeholder="Sales MOQ in stock UOM"
          {...form.register("minOrderQty")}
        />
      </Field>
      <div className="md:col-span-2">
        <Field label="Description"><input className={controlClass} {...form.register("description")} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" {...form.register("batchTracking")} />
        Batch tracking
      </label>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>{submitLabel}</Button>
      </div>
    </form>
  );
}

export function CustomerForm() {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      name: "",
      phone: "",
      customerType: "CREDIT" as "CASH" | "CREDIT",
      defaultAdvanceAmount: "",
    },
  });
  const customerType = useWatch({ control: form.control, name: "customerType" });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          "/api/v1/dispatch/customers",
          {
            name: values.name,
            phone: values.phone || undefined,
            customerType: values.customerType,
            defaultAdvanceAmount:
              values.customerType === "CASH"
                ? values.defaultAdvanceAmount || undefined
                : undefined,
          },
          {
            redirectTo: "/dispatch",
            successMessage: "Customer created successfully.",
          },
        ),
      )}
    >
      <Field label="Name" required>
        <input className={controlClass} required {...form.register("name")} />
      </Field>
      <Field label="Phone">
        <input
          className={controlClass}
          {...mobileInputProps}
          {...form.register("phone", mobileValidation)}
        />
      </Field>
      <Field label="Customer type" required>
        <select className={controlClass} required {...form.register("customerType")}>
          <option value="CREDIT">Credit</option>
          <option value="CASH">Cash</option>
        </select>
      </Field>
      {customerType === "CASH" ? (
        <Field label="Advance amount">
          <input
            className={controlClass}
            type="number"
            min="0"
            step="0.01"
            placeholder="0"
            {...form.register("defaultAdvanceAmount")}
          />
        </Field>
      ) : null}
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create customer</Button>
      </div>
    </form>
  );
}
