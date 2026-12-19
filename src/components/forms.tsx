"use client";

import { LeadThicknessField } from "@/components/leads/lead-thickness-field";
import { LeadWidthField } from "@/components/leads/lead-width-field";
import { money } from "@/lib/format";
import { fromMilli, toMilli } from "@/lib/domain/qty";
import { useId, useState } from "react";
import { Eye, EyeOff, Lock, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  Controller,
  useForm,
  useFieldArray,
  useWatch,
  type UseFormRegisterReturn,
} from "react-hook-form";
import { AlertCallout } from "@/components/alert-callout";
import { FormFeedback } from "@/components/form-feedback";
import { Button, Field, controlClass, mobileInputProps, mobileValidation } from "@/components/form-controls";
import { SupplierPicker, type SupplierOption } from "@/components/supplier-picker";
export { SupplierForm } from "@/components/supplier-picker";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";
import { useConfirmModal } from "@/components/confirmation-modal";
import {
  EmployeeSupervisorPicker,
  type SupervisorCandidate,
} from "@/components/employee-supervisor-picker";
import { formatRatePerUom, formatUomLabel } from "@/lib/domain/uom";

function PasswordField({
  label,
  registration,
  autoComplete = "current-password",
  required = false,
}: {
  label: string;
  registration: UseFormRegisterReturn;
  autoComplete?: string;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} required={required}>
      <div className="flex gap-2">
        <input
          className={controlClass}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          {...registration}
        />
        <button
          type="button"
          className="cursor-pointer btn-ghost shrink-0"
          onClick={() => setVisible((value) => !value)}
          aria-pressed={visible}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </Field>
  );
}

export function LoginForm() {
  const router = useRouter();
  const { post, error, success, pending } = usePost();
  const form = useForm({ defaultValues: { email: "", password: "" } });
  const [visible, setVisible] = useState(false);
  return (
    <form
      className="space-y-5"
      onSubmit={form.handleSubmit(async (values) => {
        const data = await post<{ redirect?: string }>("/api/v1/auth/login", values, {
          silent: true,
        });
        // Prefer server homeFor target — avoids an extra "/" → getSession → redirect hop.
        if (data?.redirect) router.push(data.redirect);
      })}
    >
      <Field label="Email address" required>
        <div className="relative">
          <Mail className="pointer-events-none absolute top-3 left-3 size-[18px] text-muted" />
          <input
            className={`${controlClass} pl-10`}
            autoComplete="username"
            placeholder="admin@ssflow.local"
            {...form.register("email")}
          />
        </div>
      </Field>
      <Field label="Password" required>
        <div className="relative">
          <Lock className="pointer-events-none absolute top-3 left-3 size-[18px] text-muted" />
          <input
            className={`${controlClass} pr-11 pl-10`}
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Enter your password"
            {...form.register("password")}
          />
          <button
            type="button"
            className="cursor-pointer absolute top-2.5 right-2 grid size-8 place-items-center rounded-lg text-muted transition hover:bg-accent-soft hover:text-accent"
            onClick={() => setVisible((value) => !value)}
            aria-label={visible ? "Hide password" : "Show password"}
          >
            {visible ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
          </button>
        </div>
      </Field>
      <FormFeedback error={error} />
      <Button pending={pending} className="w-full">
        Sign in
      </Button>
    </form>
  );
}

type MaterialOptions = { grades: string[]; finishes: string[] };

type Line = {
  lineId?: string;
  legacyName?: string;
  receiptLabel?: string;
  length?: string;
  diameter?: string;
  taxPct?: string;
  productId: string;
  qty: string;
  uom: string;
  rate: string;
  grade: string;
  finish: string;
  thickness: Record<string, string>;
  width: Record<string, string>;
};

function purchaseUomOptions(
  productId: string,
  materials: { id: string; uom?: string }[],
  units?: string[],
) {
  const options = new Set((units ?? []).map((symbol) => symbol.toUpperCase()));
  const material = materials.find((row) => row.id === productId);
  if (material?.uom) options.add(material.uom.toUpperCase());
  if (!options.size) options.add("KG");
  return [...options].sort();
}

function defaultLineUom(
  productId: string,
  materials: { id: string; uom?: string }[],
  units?: string[],
) {
  const material = materials.find((row) => row.id === productId);
  return material?.uom?.toUpperCase() ?? units?.[0]?.toUpperCase() ?? "KG";
}

export function PurchaseForm({
  options,
  plants,
  suppliers,
  materials,
  units,
  source,
  showApproval = false,
}: {
  showApproval?: boolean;
  source?: { editId: string; updatedAt: string; supplierId: string; supplierName: string; lines: Line[] };
  options: MaterialOptions;
  plants?: { id: string; name: string }[];
  suppliers: SupplierOption[];
  materials: {
    id: string;
    name: string;
    code?: string;
    plantId: string;
    plantName?: string;
    uom?: string;
  }[];
  units?: string[];
}) {
  const { post, error, success, pending } = usePost();
  const orderFormId = useId();
  const defaultPlantId = plants?.[0]?.id ?? materials[0]?.plantId;

  const initialPlantId = defaultPlantId;
  const firstMaterialId = materials[0]?.id ?? "";
  const form = useForm<{
    plantId?: string;
    supplierId: string;
    expectedDate: string;
    notes: string;
    submit: boolean;
    lines: Line[];
  }>({
    defaultValues: {
      plantId: initialPlantId,
      supplierId: source?.supplierId ?? "",
      notes: "",
      submit: false,
      lines: source?.lines.length ? source.lines : [
        {
          productId: firstMaterialId,
          qty: "",
          uom: defaultLineUom(firstMaterialId, materials, units),
          rate: "",
          grade: "",
          finish: "",
          thickness: {},
          width: {},
        },
      ],
    },
  });
  const lines = useFieldArray({ control: form.control, name: "lines" });
  const watchedLines = useWatch({ control: form.control, name: "lines" });
  const materialOptions = materials;
  const supplierId = useWatch({ control: form.control, name: "supplierId" });
  return (
    <div className="space-y-4">
      {source ? <p className="text-sm font-semibold">{source.supplierName}</p> : <SupplierPicker
        suppliers={suppliers}
        value={supplierId}
        disabled={pending}
        onChange={id => {
          form.setValue("supplierId", id, { shouldDirty: true });
          if (id) requestAnimationFrame(() => form.setFocus("lines.0.productId"));
        }}
      >
        <Field label="Expected date">
          <input
            form={orderFormId}
            className={controlClass}
            type="date"
            min={new Date().toISOString().split("T")[0]}
            {...form.register("expectedDate")}
          />
        </Field>
      </SupplierPicker>}
      <form
        id={orderFormId}
        className="space-y-4"
        onSubmit={form.handleSubmit(async (values) => {
          if (!values.supplierId) return toast.error("Select or create a supplier first.");
          const payload = values.lines.map(({ thickness, width, productId, ...line }) => ({
            ...line,
            ...(productId.startsWith("stock:") ? { materialId: productId.slice(6) } : { productId }),
            thickness: thickness.thickness ?? "",
            width: width.width ?? "",
          }));
          if (source?.editId) {
            return post(`/api/v1/purchasing/orders/${source.editId}/edit`, { updatedAt: source.updatedAt, lines: payload });
          }
          return post("/api/v1/purchasing/orders", { ...values, lines: payload }, "/purchase-orders");
        })}
      >
      <input type="hidden" {...form.register("plantId")} />
      {lines.fields.map((field, index) => {
        const materialRegister = form.register(`lines.${index}.productId`);
        return (
        <div
          key={field.id}
          className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3"
        >
          {field.receiptLabel ? (
            <div className="md:col-span-3">
              <p className="text-sm font-semibold">{field.receiptLabel}</p>
              <p className="text-xs text-muted">You can revise quantity, rate, grade and thickness on this PO. Posted receipts and stock stay unchanged.</p>
            </div>
          ) : (
          <Field label="Material" required>
            <select
              className={controlClass}
              name={materialRegister.name}
              ref={materialRegister.ref}
              onBlur={materialRegister.onBlur}
              onChange={(event) => {
                materialRegister.onChange(event);
                form.setValue(`lines.${index}.length`, undefined);
                form.setValue(`lines.${index}.diameter`, undefined);
                form.setValue(`lines.${index}.taxPct`, undefined);
                form.setValue(
                  `lines.${index}.uom`,
                  defaultLineUom(event.target.value, materials, units),
                );
              }}
            >
              {field.legacyName && <option value={field.productId}>{field.legacyName}</option>}
              {!materialOptions.length && !field.legacyName ? (
                <option value="">No active catalog products available</option>
              ) : null}
              {materialOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>)}
          <Field label={field.receiptLabel ? `Quantity (${field.uom})` : "Quantity"} required>
            <input
              className={controlClass}
              inputMode="decimal"
              {...form.register(`lines.${index}.qty`)}
            />
          </Field>
          {!field.receiptLabel && <Field label="Unit" required>
            <select className={controlClass} {...form.register(`lines.${index}.uom`)}>
              {purchaseUomOptions(
                watchedLines?.[index]?.productId ?? field.productId,
                materials,
                units,
              ).map((symbol) => (
                <option key={symbol} value={symbol}>
                  {formatUomLabel(symbol)}
                </option>
              ))}
            </select>
          </Field>}
          <Field
            label={`Purchase rate (${formatRatePerUom(
              watchedLines?.[index]?.uom ?? field.uom ?? "KG",
            )})`}
            required
          >
            <input
              className={controlClass}
              {...form.register(`lines.${index}.rate`)}
            />
          </Field>
          <Field label="Grade">
            <select className={controlClass} {...form.register(`lines.${index}.grade`)}>
              <option value="">Select grade</option>
              {options.grades.map(name => <option key={name}>{name}</option>)}
            </select>
          </Field>
          {!field.receiptLabel && <Field label="Finish">
            <select className={controlClass} {...form.register(`lines.${index}.finish`)}>
              <option value="">Select finish</option>
              {options.finishes.map(name => <option key={name}>{name}</option>)}
            </select>
          </Field>}
          <div className="grid gap-3 sm:grid-cols-2 md:col-span-3">
            {(["thickness", "width"] as const).map((dimension) => {
              if (field.receiptLabel && dimension === "width") return null;
              const DimensionField = dimension === "thickness" ? LeadThicknessField : LeadWidthField;
              return (
                <Controller
                  key={dimension}
                  control={form.control}
                  name={`lines.${index}.${dimension}`}
                  rules={{
                    validate: (specs) => {
                      const mm = specs[dimension];
                      if (!mm) return !specs[`${dimension}Gauge`] || "Select a valid gauge.";
                      return (/^\d+(\.\d{1,3})?$/.test(mm) && Number(mm) > 0)
                        || "Use positive mm with up to 3 decimal places.";
                    },
                  }}
                  render={({ field: input, fieldState }) => (
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium">{dimension === "thickness" ? "Thickness" : "Width"}</p>
                      <DimensionField
                        specs={input.value}
                        options={[]}
                        onSpecsChange={input.onChange}
                        canManageProducts={false}
                        draftOnly
                      />
                      {fieldState.error && <p role="alert" className="text-sm text-danger">{fieldState.error.message}</p>}
                    </div>
                  )}
                />
              );
            })}
          </div>
          {!field.lineId && lines.fields.length > 1 && (
            <button type="button" className="text-left text-sm text-danger" onClick={() => lines.remove(index)}>Remove line</button>
          )}
        </div>
        );
      })}
      <button
        disabled={!materials.length}
        type="button"
        className="cursor-pointer text-sm font-medium text-steel"
        onClick={() =>
          lines.append({
            productId: materialOptions[0]?.id ?? "",
            qty: "",
            uom: defaultLineUom(materialOptions[0]?.id ?? "", materials, units),
            rate: "",
            grade: "",
            finish: "",
            thickness: {},
            width: {},
          })
        }
      >
        Add material
      </button>
      {!source && (
        <Field label="Remarks" detail="Included in the supplier PDF.">
          <textarea
            rows={3}
            className={controlClass + " min-h-24 resize-y py-2"}
            placeholder="Enter remarks for this purchase order"
            {...form.register("notes")}
          />
        </Field>
      )}
      {!source && showApproval && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" {...form.register("submit")} />
        Submit for approval immediately
      </label>}
      <FormFeedback error={error} success={success} />
      <Button pending={pending} disabled={!supplierId || (source ? !form.formState.isDirty : !materials.length)}>{source ? "Save changes" : "Create PO"}</Button>
      </form>
    </div>
  );
}


function receiptQuantity(value: string) {
  return /^\d+(\.\d{0,3})?$/.test(value) ? toMilli(value) : 0n;
}

type ReceiptFormProps = {
  supplier: string;
  orderId: string;
  locations: { id: string; label: string }[];
  lines: {
    id: string; product: string; grade: string; finish: string; thickness: string; width: string;
    uom: string; rate: string; ordered: string; received: string; remainingQty: string; open: string;
  }[];
};

export function ReceiptForm(props: ReceiptFormProps) {
  const [header, setHeader] = useState({
    locationId: props.locations[0]?.id ?? "", invoiceNo: "", notes: "",
  });
  return <ReceiptEntry key={props.orderId} {...props} header={header} updateHeader={setHeader} />;
}

type ReceiptHeader = { locationId: string; invoiceNo: string; notes: string };

function ReceiptEntry({ supplier, orderId, locations, lines, header, updateHeader }: ReceiptFormProps & {
  header: ReceiptHeader;
  updateHeader: (header: ReceiptHeader) => void;
}) {
  const ready = Boolean(orderId && lines.length && locations.length);
  const displayLines = lines.length ? lines : [{
    id: "", product: "", grade: "", finish: "", thickness: "", width: "", uom: "", rate: "0",
    ordered: "", received: "", open: "", remainingQty: "0",
  }];
  const { post, error, success, pending } = usePost();
  const emptyBatch = (orderItemId: string) => ({
    orderItemId, deliveredQty: "", rejectedQty: "", rejectionReason: "", internalBatchNo: "",
  });
  const form = useForm({
    defaultValues: {
      ...header,
      lines: displayLines.map(line => emptyBatch(line.id)),
    },
  });
  const batches = useFieldArray({ control: form.control, name: "lines" });
  const values = useWatch({ control: form.control, name: "lines" });
  const materials = new Map(displayLines.map(line => [line.id, line]));
  const deliveredByItem = new Map<string, bigint>();
  const acceptedByItem = new Map<string, bigint>();
  const total = values.reduce((sum, line) => {
    const delivered = receiptQuantity(line.deliveredQty);
    deliveredByItem.set(line.orderItemId, (deliveredByItem.get(line.orderItemId) ?? 0n) + delivered);
    const accepted = delivered - receiptQuantity(line.rejectedQty);
    if (accepted > 0n) {
      acceptedByItem.set(line.orderItemId, (acceptedByItem.get(line.orderItemId) ?? 0n) + accepted);
    }
    return accepted > 0n ? sum + accepted * toMilli(materials.get(line.orderItemId)!.rate) : sum;
  }, 0n);
  return (
    <form className="space-y-4" onSubmit={form.handleSubmit(data => {
      if (!ready) return;
      const entries = data.lines.filter(line => line.deliveredQty || line.rejectedQty);
      if (entries.some(line => receiptQuantity(line.rejectedQty) > receiptQuantity(line.deliveredQty))) {
        toast.error("Rejected quantity cannot exceed received quantity.");
        return;
      }
      const received = entries.filter(line => receiptQuantity(line.deliveredQty) > 0n);
      if (!received.length) {
        toast.error("Enter the quantity received for at least one material.");
        return;
      }
      return post("/api/v1/purchasing/receipts", {
        ...data, orderId, post: true,
        lines: received.map(line => {
          const rejected = receiptQuantity(line.rejectedQty);
          return {
            ...line, uom: materials.get(line.orderItemId)!.uom,
            acceptedQty: fromMilli(receiptQuantity(line.deliveredQty) - rejected),
            rejectedQty: fromMilli(rejected),
            rejectionReason: rejected > 0n ? line.rejectionReason?.trim() || undefined : undefined,
          };
        }),
      }, { redirectTo: "/inventory/inward", delayMs: 0 });
    })}>
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Supplier Name"><input className={controlClass} readOnly placeholder="Auto-filled from PO" value={supplier} /></Field>
        <Field label="Invoice Number"><input className={controlClass} maxLength={100} {...form.register("invoiceNo", { onChange: e => updateHeader({ ...header, invoiceNo: e.target.value }) })} /></Field>
        <Field label="Location" required>
          <select className={controlClass} {...form.register("locationId", { onChange: e => updateHeader({ ...header, locationId: e.target.value }) })}>
            {locations.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>
      </div>
      {batches.fields.map((batch, index) => {
        const source = materials.get(batch.orderItemId)!;
        const current = values[index];
        const rejected = receiptQuantity(current?.rejectedQty ?? "");
        const accepted = receiptQuantity(current?.deliveredQty ?? "") - rejected;
        const remaining = toMilli(source.remainingQty);
        const delivered = receiptQuantity(current?.deliveredQty ?? "");
        const maxReceived = remaining - (deliveredByItem.get(source.id) ?? 0n) + delivered;
        const fullyAccepted = (acceptedByItem.get(source.id) ?? 0n) === remaining;
        const unit = source.uom ? " (" + source.uom + ")" : "";
        const lockRejection = ready && fullyAccepted && rejected === 0n;
        function quantityInput(field: "deliveredQty" | "rejectedQty", limit: bigint) {
          const registration = form.register(`lines.${index}.${field}` as const);
          return {
            ...registration,
            onChange(event: React.ChangeEvent<HTMLInputElement>) {
              const input = event.currentTarget;
              const raw = input.value;
              if (raw && (!/^\d{1,15}(?:\.\d{0,3})?$/.test(raw) || toMilli(raw) > limit)) {
                input.value = form.getValues(registration.name) ?? "";
                toast.error((field === "deliveredQty" ? "Received" : "Rejected") +
                  " quantity must be between 0 and " + fromMilli(limit) + " " + source.uom + " (up to 3 decimals).");
                return;
              }
              if (field === "deliveredQty" && rejected > receiptQuantity(raw)) {
                form.setValue(`lines.${index}.rejectedQty`, "");
                form.setValue(`lines.${index}.rejectionReason`, "");
              }
              void registration.onChange(event);
            },
          };
        }
        return (
          <fieldset key={batch.id} disabled={!ready} className="grid min-w-0 gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3">
            <div className="grid gap-3 md:col-span-3 md:grid-cols-3 xl:grid-cols-5">
              <Field label="Product Name"><input className={controlClass} readOnly value={source.product} placeholder="Select a PO" /></Field>
              <Field label="Grade"><input className={controlClass} readOnly value={source.grade} /></Field>
              <Field label="Finish"><input className={controlClass} readOnly value={source.finish} /></Field>
              <Field label="Thickness (mm)"><input className={controlClass} readOnly value={source.thickness} /></Field>
              <Field label="Width (mm)"><input className={controlClass} readOnly value={source.width} /></Field>
            </div>
            <Field label="Ordered Quantity"><input className={controlClass} readOnly value={source.ordered} /></Field>
            <Field label="Previously Received"><input className={controlClass} readOnly value={source.received} /></Field>
            <Field label="Remaining Quantity"><input className={controlClass} readOnly value={source.open} /></Field>
            <p className="text-xs text-muted md:col-span-3">Previously received includes rejected material. Remaining quantity is the open PO balance before this entry.</p>
            <input type="hidden" {...form.register(`lines.${index}.orderItemId`)} />
            <Field label="Batch Number">
              <input className={controlClass} placeholder="Auto if blank" maxLength={64} {...form.register(`lines.${index}.internalBatchNo`)} />
            </Field>
            <Field label={"Received Quantity" + unit}>
              <input className={controlClass} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,3})?" {...quantityInput("deliveredQty", maxReceived)} />
            </Field>
            <Field label={"Rejected Quantity" + unit}>
              <input className={controlClass + " disabled:cursor-not-allowed disabled:bg-accent-soft"} disabled={lockRejection}
                placeholder={lockRejection ? "0" : undefined} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,3})?"
                {...quantityInput("rejectedQty", delivered)} />
              {lockRejection && <span className="text-xs text-muted">Full remaining quantity accepted.</span>}
            </Field>
            <Field label="Purchase Rate">
              <input className={controlClass} readOnly value={ready ? money(source.rate) + " / " + source.uom : ""} />
            </Field>
            {rejected > 0n && <div className="md:col-span-3">
              <Field label="Rejection Reason">
                <input className={controlClass} placeholder="e.g. Surface damage or incorrect grade" {...form.register(`lines.${index}.rejectionReason`)} />
              </Field>
            </div>}
            {accepted < 0n && <p role="alert" className="text-sm text-red-600 md:col-span-3">Rejected quantity cannot exceed received quantity.</p>}
            <div className="flex gap-4 text-sm font-medium text-accent md:col-span-3">
              <button type="button" onClick={() => batches.insert(index + 1, emptyBatch(source.id))}>+ Add batch</button>
              {batches.fields.filter(row => row.orderItemId === source.id).length > 1 &&
                <button type="button" onClick={() => batches.remove(index)}>Remove batch</button>}
            </div>
          </fieldset>
        );
      })}
      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-3">
        <Field label="Total Amount">
          <input className={controlClass} readOnly value={ready ? money(Number(total) / 1_000_000) : ""} />
          <span className="text-xs text-muted">Accepted quantity x purchase rate across all batches</span>
        </Field>
        <div className="md:col-span-2">
          <Field label="Remarks"><textarea className={controlClass} {...form.register("notes", { onChange: e => updateHeader({ ...header, notes: e.target.value }) })} /></Field>
        </div>
      </div>
      <FormFeedback error={error} success={success} />
      <Button disabled={!ready} pending={pending}>Add Stock</Button>
    </form>
  );
}

export function DecisionButtons({ id }: { id: string }) {
  const { post, error, success, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();
  const [remarks, setRemarks] = useState("");
  const decide = (decision: "pass" | "hold" | "fail" | "rework") => {
    if (decision !== "pass" && !remarks.trim()) {
      toast.error(`Please provide remarks when marking inspection as ${decision}.`);
      return;
    }
    if (decision === "fail") {
      confirm({
        title: "Confirm inspection failure?",
        message: "You're about to fail this inspection lot.",
        consequence: (
          <>
            <strong className="font-semibold text-slate-800 dark:text-slate-100">
              Workflow altered.
            </strong>{" "}
            Inspected materials will be marked as rejected and excluded from available stock.
          </>
        ),
        confirmText: "Fail inspection",
        cancelText: "Cancel",
        tone: "danger",
        onConfirm: () =>
          post(
            `/api/v1/quality/inspections/${id}/decision`,
            { decision, remarks },
            "/quality",
          ),
      });
      return;
    }
    if (decision === "rework") {
      confirm({
        title: "Route for rework?",
        message: "You're about to route this inspected lot for corrective rework.",
        consequence: (
          <>
            <strong className="font-semibold text-slate-800 dark:text-slate-100">
              Rework initiated.
            </strong>{" "}
            Material will be placed in rework hold until re-inspected.
          </>
        ),
        confirmText: "Route rework",
        cancelText: "Cancel",
        tone: "warning",
        onConfirm: () =>
          post(
            `/api/v1/quality/inspections/${id}/decision`,
            { decision, remarks },
            "/quality",
          ),
      });
      return;
    }
    void post(
      `/api/v1/quality/inspections/${id}/decision`,
      { decision, remarks },
      "/quality",
    );
  };
  return (
    <div className="space-y-3">
      <Field label="Inspector remarks">
        <textarea
          value={remarks}
          onChange={(event) => setRemarks(event.target.value)}
          className={`${controlClass} h-24 py-2`}
          placeholder="Required for hold, fail, or rework"
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        {(["pass", "hold", "fail", "rework"] as const).map((decision) => (
          <button
            key={decision}
            type="button"
            disabled={pending}
            onClick={() => decide(decision)}
            className={`cursor-pointer h-12 rounded-[10px] border text-sm font-semibold capitalize disabled:cursor-not-allowed ${decision === "pass" ? "border-success-border bg-success-soft text-success" : decision === "fail" ? "border-danger-border bg-danger-soft text-danger" : "border-border bg-card"}`}
          >
            {decision}
          </button>
        ))}
      </div>
      <FormFeedback error={error} success={success} />
      {ConfirmDialog}
    </div>
  );
}

export function ProductionForm({
  products,
  batches,
}: {
  products: { id: string; name: string }[];
  batches: { id: string; label: string; locationId: string }[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      productId: products[0]?.id ?? "",
      sourceBatchId: batches.length ? batches[0].id + ":" + batches[0].locationId : "",
      locationId: batches[0]?.locationId ?? "",
      inputQty: "",
      targetQty: "",
      priority: "normal",
    },
  });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) => {
        const batch = batches.find((item) => item.id + ":" + item.locationId === values.sourceBatchId);
        return post(
          "/api/v1/production/orders",
          { ...values, sourceBatchId: batch?.id, locationId: batch?.locationId ?? values.locationId },
          "/production",
        );
      })}
    >
      <Field label="Product" required>
        <select className={controlClass} {...form.register("productId")}>
          {products.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Source batch" required>
        <select className={controlClass} {...form.register("sourceBatchId")}>
          {batches.map((item) => (
            <option key={item.id + item.locationId} value={item.id + ":" + item.locationId}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Input (batch unit)" required>
        <input className={controlClass} {...form.register("inputQty")} />
      </Field>
      <Field label="Target (product unit)" required>
        <input className={controlClass} {...form.register("targetQty")} />
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create order</Button>
      </div>
    </form>
  );
}

export function JobCreateForm({
  products,
  batches,
}: {
  products: { id: string; name: string }[];
  batches: { id: string; label: string }[];
}) {
  const router = useRouter();
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      name: "Slitting",
      productId: products[0]?.id ?? "",
      sourceBatchId: batches[0]?.id ?? "",
      inputQty: "",
      targetQty: "",
    },
  });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit(async (values) => {
        const created = (await post("/api/v1/jobs", values)) as {
          id: string;
        } | null;
        if (created?.id) router.push(`/jobs/${created.id}`);
      })}
    >
      <Field label="Job name" required>
        <input className={controlClass} {...form.register("name")} />
      </Field>
      <Field label="Product" required>
        <select className={controlClass} {...form.register("productId")}>
          {products.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Source batch">
        <select className={controlClass} {...form.register("sourceBatchId")}>
          <option value="">No batch yet</option>
          {batches.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Input kg">
        <input
          className={controlClass}
          placeholder="Reserved from the batch"
          {...form.register("inputQty")}
        />
      </Field>
      <Field label="Target kg" required>
        <input className={controlClass} {...form.register("targetQty")} />
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create job</Button>
      </div>
    </form>
  );
}

export function AssignForm({
  jobId,
  employees,
  machines,
  dies,
  redirectTo,
  viaSalesOrder,
}: {
  jobId: string;
  employees: { id: string; name: string }[];
  machines: { id: string; name: string }[];
  dies: { id: string; name: string }[];
  redirectTo?: string;
  viaSalesOrder?: boolean;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      employeeId: employees[0]?.id ?? "",
      machineId: machines[0]?.id ?? "",
      dieId: "",
      plannedStart: "",
      plannedEnd: "",
    },
  });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          `/api/v1/jobs/${jobId}/assign`,
          { ...values, ...(viaSalesOrder ? { viaSalesOrder: true as const } : {}) },
          redirectTo ?? `/jobs/${jobId}`,
        ),
      )}
    >
      <Field label="Employee" required>
        <select className={controlClass} {...form.register("employeeId")}>
          {employees.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Machine" required>
        <select className={controlClass} {...form.register("machineId")}>
          {machines.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Die">
        <select className={controlClass} {...form.register("dieId")}>
          <option value="">None</option>
          {dies.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Start">
        <input
          className={controlClass}
          type="datetime-local"
          {...form.register("plannedStart")}
        />
      </Field>
      <Field label="Deadline">
        <input
          className={controlClass}
          type="datetime-local"
          {...form.register("plannedEnd")}
        />
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Assign job</Button>
      </div>
    </form>
  );
}

export function StartForm({
  jobId,
  readingRequired = false,
  machineLabel,
  dieLabel,
  batchLabel,
}: {
  jobId: string;
  readingRequired?: boolean;
  machineLabel?: string;
  dieLabel?: string;
  batchLabel?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: { openingReading: "", confirmed: false },
  });
  const confirmed = form.watch("confirmed");
  return (
    <form
      className="space-y-4"
      onSubmit={form.handleSubmit((values) => {
        if (!values.confirmed) return;
        post(
          `/api/v1/jobs/${jobId}/start`,
          {
            openingReading: values.openingReading || undefined,
            confirmed: true as const,
          },
          `/shop/jobs/${jobId}/active`,
        );
      })}
    >
      <label className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-sm">
        <input type="checkbox" {...form.register("confirmed")} className="mt-1" />
        <span>
          I confirm this is my assigned step,{" "}
          <strong>{machineLabel ?? "the machine"}</strong> is idle and safe to start,{" "}
          {dieLabel ? (
            <>
              die <strong>{dieLabel}</strong> is fitted,
            </>
          ) : (
            "no die is required (or die is correct)"
          )}
          , material batch <strong>{batchLabel ?? "matches the job card"}</strong>, and the opening counter
          {readingRequired ? " is recorded below" : " is recorded if required"}.
        </span>
      </label>
      <Field
        label={
          readingRequired
            ? "Opening counter — machine not running yet"
            : "Opening counter — enter 0 if not used"
        }
        required={readingRequired}
      >
        <input className={controlClass} {...form.register("openingReading")} required={readingRequired} />
      </Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending || !confirmed}>
        Start job
      </Button>
    </form>
  );
}

export function SubmitForm({
  jobId,
  defaultConsumed = "0",
}: {
  jobId: string;
  defaultConsumed?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      goodQty: "0",
      rejectQty: "0",
      scrapQty: "0",
      consumedQty: defaultConsumed,
      closingReading: "",
      thickness: "",
      notes: "",
    },
  });
  const quantities = useWatch({ control: form.control, name: ["goodQty", "rejectQty", "scrapQty", "consumedQty"] });
  const output = quantities.slice(0, 3).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const consumed = Number(quantities[3]) || 0;
  const reconciled = Math.abs(output - consumed) <= Math.max(consumed * 0.02, 0.5);
  return (
    <form
      className="space-y-3"
      onSubmit={form.handleSubmit((values) =>
        post(`/api/v1/jobs/${jobId}/submit`, values, {
          redirectTo: `/shop/jobs/${jobId}`,
          successMessage: "Step saved — waiting for supervisor approval before the next operation.",
        }),
      )}
    >
      <p className="text-sm text-muted">
        Record this operation in <strong>kg</strong> (material issued vs good, reject, and scrap). Order
        quantity in pcs is shown on the job card, not here.
      </p>
      {(["goodQty", "rejectQty", "scrapQty", "consumedQty"] as const).map(
        (name) => {
          const labels: Record<typeof name, string> = {
            goodQty: "Good (kg)",
            rejectQty: "Reject (kg)",
            scrapQty: "Scrap (kg)",
            consumedQty: "Consumed (kg)",
          };
          return (
            <Field key={name} label={labels[name]} required>
              <input className={controlClass} inputMode="decimal" {...form.register(name)} />
            </Field>
          );
        },
      )}
      <AlertCallout tone={reconciled ? "success" : "warning"}>
        Output {output.toFixed(3)} kg · Consumed {consumed.toFixed(3)} kg {reconciled ? "· balanced" : "· check quantities"}
      </AlertCallout>
      <Field label="Closing counter">
        <input className={controlClass} {...form.register("closingReading")} />
      </Field>
      <Field label="Thickness">
        <input className={controlClass} {...form.register("thickness")} />
      </Field>
      <Field label="Notes">
        <textarea
          className={`${controlClass} h-24 py-2`}
          {...form.register("notes")}
        />
      </Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>Mark step complete & save</Button>
    </form>
  );
}

export function ReasonForm({
  url,
  label,
  redirectTo,
}: {
  url: string;
  label: string;
  redirectTo?: string;
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({ defaultValues: { reason: "" } });
  return (
    <form
      className="space-y-3"
      onSubmit={form.handleSubmit((values) => post(url, values, redirectTo))}
    >
      <Field label="Reason" required>
        <input className={controlClass} {...form.register("reason")} />
      </Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending} tone="ghost">
        {label}
      </Button>
    </form>
  );
}

export function IdAction({
  url,
  label,
  redirectTo,
  confirmText,
  body,
  disabled = false,
  disabledReason,
}: {
  url: string;
  label: string;
  redirectTo?: string;
  confirmText?: string;
  body?: Record<string, unknown>;
  disabled?: boolean;
  disabledReason?: string | null;
}) {
  const { post, error, success, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending || disabled}
        title={disabled && disabledReason ? disabledReason : undefined}
        onClick={() => {
          if (disabled) return;
          if (confirmText) {
            confirm({
              title: label,
              message: confirmText,
              confirmText: label,
              tone: "warning",
              onConfirm: () => post(url, body ?? {}, redirectTo),
            });
            return;
          }
          void post(url, body ?? {}, redirectTo);
        }}
        className="btn-primary disabled:opacity-60"
      >
        {pending ? "Saving…" : label}
      </button>
      <FormFeedback error={error} success={success} />
      {ConfirmDialog}
    </div>
  );
}

export function CancelPurchaseOrderForm({ orderId }: { orderId: string }) {
  const { post, error, success, pending } = usePost();
  const { confirm, ConfirmDialog } = useConfirmModal();
  const form = useForm({ defaultValues: { reason: "" } });
  return (
    <>
      <form
        className="max-w-md space-y-3 rounded-xl border border-border bg-card p-4"
        onSubmit={form.handleSubmit((values) => {
          confirm({
            title: "Cancel purchase order?",
            message: "You're about to cancel this purchase order. This cannot be undone.",
            consequence: (
              <>
                <strong className="font-semibold text-slate-800 dark:text-slate-100">
                  Order cancelled.
                </strong>{" "}
                Outstanding line items will be closed and cannot be received.
              </>
            ),
            confirmText: "Cancel order",
            cancelText: "Cancel",
            tone: "danger",
            onConfirm: () =>
              post(
                `/api/v1/purchasing/orders/${orderId}/cancel`,
                { reason: values.reason.trim() },
                { redirectTo: `/purchase-orders/${orderId}`, successMessage: "Purchase order cancelled." },
              ),
          });
        })}
      >
        <p className="text-sm font-medium text-danger">Cancel purchase order</p>
        <Field label="Reason" required>
          <textarea
            className={`${controlClass} min-h-[88px] py-2`}
            placeholder="Why is this order being cancelled?"
            {...form.register("reason", { required: true, minLength: 3 })}
          />
        </Field>
        <FormFeedback error={error} success={success} />
        <button
          type="submit"
          disabled={pending}
          className="cursor-pointer disabled:cursor-not-allowed inline-flex h-11 items-center rounded-[10px] border border-danger-border bg-danger-soft px-4 text-sm font-medium text-danger disabled:opacity-60"
        >
          {pending ? "Cancelling…" : "Cancel order"}
        </button>
      </form>
      {ConfirmDialog}
    </>
  );
}

export function MoveForm({
  batches,
  locations,
  mode,
  reasons,
}: {
  batches: { id: string; label: string }[];
  locations: { id: string; label: string }[];
  mode: "transfer" | "adjust";
  reasons?: readonly string[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      batchId: batches[0]?.id ?? "",
      fromLocationId: locations[0]?.id ?? "",
      toLocationId: locations[1]?.id ?? locations[0]?.id ?? "",
      locationId: locations[0]?.id ?? "",
      qty: "",
      reason: "",
    },
  });
  const url =
    mode === "transfer"
      ? "/api/v1/inventory/transfers"
      : "/api/v1/inventory/adjustments";
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          url,
          mode === "transfer"
            ? values
            : {
                batchId: values.batchId,
                locationId: values.locationId,
                qty: values.qty,
                reason: values.reason,
              },
          "/inventory",
        ),
      )}
    >
      <Field label="Batch" required>
        <select className={controlClass} {...form.register("batchId")}>
          {batches.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      {mode === "transfer" ? (
        <>
          <Field label="From" required>
            <select
              className={controlClass}
              {...form.register("fromLocationId")}
            >
              {locations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To" required>
            <select className={controlClass} {...form.register("toLocationId")}>
              {locations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </Field>
        </>
      ) : (
        <Field label="Location" required>
          <select className={controlClass} {...form.register("locationId")}>
            {locations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Quantity" required>
        <input className={controlClass} inputMode="decimal" placeholder={mode === "adjust" ? "Use - to reduce stock" : "0.000"} {...form.register("qty")} />
      </Field>
      <Field label="Reason" required>
        {reasons?.length ? (
          <select className={controlClass} {...form.register("reason")}>
            <option value="">Select a reason</option>
            {reasons.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </select>
        ) : (
          <input className={controlClass} {...form.register("reason")} />
        )}
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Save</Button>
      </div>
    </form>
  );
}

export function DispatchForm({
  customers,
  batches,
  salesLines,
}: {
  customers: { id: string; name: string }[];
  batches: { id: string; label: string }[];
  salesLines: { id: string; customerId: string; label: string }[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      customerId: customers[0]?.id ?? "",
      batchId: batches[0]?.id ?? "",
      salesOrderItemId: "",
      deliveryAddress: "",
      qty: "",
    },
  });
  const customerId = form.watch("customerId");
  const salesOrderItemId = form.watch("salesOrderItemId");
  const linesForCustomer = salesLines.filter((line) => line.customerId === customerId);
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          "/api/v1/dispatch",
          {
            ...values,
            salesOrderItemId: values.salesOrderItemId || undefined,
            deliveryAddress: values.deliveryAddress?.trim() || undefined,
          },
          "/dispatch",
        ),
      )}
    >
      <Field label="Customer" required>
        <select className={controlClass} {...form.register("customerId")}>
          {customers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Sales line">
        <select className={controlClass} {...form.register("salesOrderItemId")}>
          <option value="">Ad-hoc dispatch</option>
          {linesForCustomer.map((line) => (
            <option key={line.id} value={line.id}>{line.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Finished batch" required>
        <select className={controlClass} {...form.register("batchId")}>
          {batches.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Quantity (kg)" required>
        <input className={controlClass} inputMode="decimal" placeholder="0" {...form.register("qty")} />
      </Field>
      {salesOrderItemId ? (
        <div className="md:col-span-2">
          <Field label="Delivery address" required>
            <textarea
              className={`${controlClass} min-h-20`}
              placeholder="Confirm ship-to address"
              {...form.register("deliveryAddress")}
            />
          </Field>
        </div>
      ) : null}
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Dispatch</Button>
      </div>
    </form>
  );
}

export function MaintenanceForm({
  machines,
}: {
  machines: { id: string; name: string }[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: { machineId: machines[0]?.id ?? "", issue: "" },
  });
  return (
    <form
      id="create-ticket"
      className="grid gap-3"
      onSubmit={form.handleSubmit((values) =>
        post("/api/v1/maintenance", values, "/maintenance"),
      )}
    >
      <Field label="Machine" required>
        <select className={controlClass} {...form.register("machineId")}>
          {machines.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Issue" required>
        <input className={controlClass} {...form.register("issue")} />
      </Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>Open ticket</Button>
    </form>
  );
}

export function EmployeeForm({
  jobRoles,
  supervisors = [],
  redirectTo = "/employees",
}: {
  /** Job roles for the single Role dropdown (permissions come from the selected role). */
  jobRoles: { id: string; code: string; name: string }[];
  /** Candidates for Reporting to (Employee APIs / employee IDs). */
  supervisors?: SupervisorCandidate[];
  redirectTo?: string;
}) {
  const { post, error, success, pending } = usePost();
  const [supervisorId, setSupervisorId] = useState("");
  const form = useForm({
    defaultValues: {
      name: "",
      code: "",
      phone: "",
      email: "",
      password: "",
      loginEnabled: true,
      jobRoleId: jobRoles[0]?.id ?? "",
    },
  });
  const loginEnabled = useWatch({ control: form.control, name: "loginEnabled" });
  const jobRoleId = useWatch({ control: form.control, name: "jobRoleId" });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) => {
        const selected = jobRoles.find((role) => role.id === values.jobRoleId);
        if (!selected) {
          toast.error("Select a role for this employee.");
          return;
        }
        void post(
          "/api/v1/employees",
          {
            name: values.name,
            code: values.code || undefined,
            phone: values.phone || undefined,
            email: values.email || undefined,
            supervisorId: supervisorId || undefined,
            // Store role title on employee for listing/details (no free-text designation field).
            designation: selected.name,
            roleIds: loginEnabled ? [selected.id] : undefined,
            loginEnabled,
            password: loginEnabled ? values.password : undefined,
          },
          {
            redirectTo,
            successMessage: "Employee created successfully.",
          },
        );
      })}
    >
      <Field label="Name" required>
        <input className={controlClass} required {...form.register("name")} />
      </Field>
      <Field label="Employee ID">
        <input
          className={controlClass}
          placeholder="Auto-generated if blank"
          {...form.register("code")}
        />
      </Field>
      <Field label="Phone">
        <input className={controlClass} {...mobileInputProps} {...form.register("phone", mobileValidation)} />
      </Field>
      <Field label="Role" required>
        <select className={controlClass} required {...form.register("jobRoleId", { required: true })}>
          <option value="" disabled>
            Select role
          </option>
          {jobRoles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <p className="mt-1 text-xs text-muted">
          Permissions are assigned from this role
          {jobRoleId
            ? ` (${jobRoles.find((role) => role.id === jobRoleId)?.name ?? "selected"})`
            : ""}
          .
        </p>
      </Field>
      <EmployeeSupervisorPicker
        candidates={supervisors}
        value={supervisorId}
        onChange={setSupervisorId}
      />
      <label className="flex items-center gap-2 text-sm md:col-span-2">
        <input type="checkbox" {...form.register("loginEnabled")} />
        Enable system login (creates a linked user account for authentication only)
      </label>
      {loginEnabled ? (
        <>
          <Field label="Login email">
            <input
              className={controlClass}
              placeholder="Blank uses the employee ID"
              {...form.register("email")}
            />
          </Field>
          <PasswordField
            label="Password"
            registration={form.register("password")}
            autoComplete="new-password"
            required
          />
        </>
      ) : null}
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create employee</Button>
      </div>
    </form>
  );
}

const SALES_ORDER_NEW_OPTION = "__new__";

export function SalesOrderForm({
  customers,
  products,
}: {
  customers: { id: string; name: string }[];
  products: { id: string; name: string; uom: string }[];
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      customerId: customers[0]?.id ?? SALES_ORDER_NEW_OPTION,
      customerName: "",
      customerPhone: "",
      requiredDeliveryDate: "",
      promisedDate: "",
      priority: "normal" as "low" | "normal" | "high",
      notes: "",
      productId: products[0]?.id ?? SALES_ORDER_NEW_OPTION,
      productName: "",
      productCode: "",
      qtyOrdered: "",
      unitPrice: "0",
    },
  });
  const customerId = useWatch({ control: form.control, name: "customerId" });
  const productId = useWatch({ control: form.control, name: "productId" });
  const requiredDeliveryDate = useWatch({ control: form.control, name: "requiredDeliveryDate" });
  const promisedDate = useWatch({ control: form.control, name: "promisedDate" });
  const isPromisedLate = Boolean(
    requiredDeliveryDate &&
    promisedDate &&
    promisedDate > requiredDeliveryDate
  );
  const newCustomer = customerId === SALES_ORDER_NEW_OPTION;
  const newProduct = productId === SALES_ORDER_NEW_OPTION;
  const lineUom = newProduct
    ? "PCS"
    : (products.find((p) => p.id === productId)?.uom ?? "PCS");

  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) => {
        const line: Record<string, unknown> = {
          qtyOrdered: values.qtyOrdered,
          unitPrice: values.unitPrice,
        };
        if (values.productId === SALES_ORDER_NEW_OPTION) {
          line.newProduct = {
            name: values.productName.trim(),
            code: values.productCode.trim() || undefined,
          };
        } else {
          line.productId = values.productId;
        }

        const body: Record<string, unknown> = {
          requiredDeliveryDate: values.requiredDeliveryDate || undefined,
          promisedDate: values.promisedDate || undefined,
          priority: values.priority,
          notes: values.notes || undefined,
          lines: [line],
        };
        if (values.customerId === SALES_ORDER_NEW_OPTION) {
          body.newCustomer = {
            name: values.customerName.trim(),
            phone: values.customerPhone.trim() || undefined,
          };
        } else {
          body.customerId = values.customerId;
        }

        return post("/api/v1/sales/orders", body, "/sales");
      })}
    >
      <Field label="Customer" required>
        <select className={controlClass} required {...form.register("customerId")}>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
          <option value={SALES_ORDER_NEW_OPTION}>+ Add new customer…</option>
        </select>
      </Field>
      {newCustomer ? (
        <>
          <Field label="New customer name" required>
            <input className={controlClass} required {...form.register("customerName")} />
          </Field>
          <Field label="New customer phone">
            <input className={controlClass} {...mobileInputProps} {...form.register("customerPhone", mobileValidation)} />
          </Field>
        </>
      ) : null}
      <Field label="Product" required>
        <select className={controlClass} required {...form.register("productId")}>
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          <option value={SALES_ORDER_NEW_OPTION}>+ Add new product…</option>
        </select>
      </Field>
      {newProduct ? (
        <>
          <Field label="New product name" required>
            <input className={controlClass} required {...form.register("productName")} />
          </Field>
          <Field label="New product SKU / code">
            <input className={controlClass} placeholder="Auto if blank" {...form.register("productCode")} />
          </Field>
        </>
      ) : null}
      <Field label={`Quantity (${formatUomLabel(lineUom)})`} required>
        <input className={controlClass} inputMode="decimal" {...form.register("qtyOrdered")} />
      </Field>
      <Field label={`Unit price (${formatRatePerUom(lineUom)})`}>
        <input className={controlClass} inputMode="decimal" {...form.register("unitPrice")} />
      </Field>
      <div className="md:col-span-2 rounded-xl border border-border bg-card p-4 space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Commercial & Delivery
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Required delivery date">
            <input
              className={controlClass}
              type="date"
              {...form.register("requiredDeliveryDate")}
            />
          </Field>
          <Field label="Promised delivery date">
            <input
              className={controlClass}
              type="date"
              min={new Date().toISOString().split("T")[0]}
              {...form.register("promisedDate")}
            />
          </Field>
        </div>
        {isPromisedLate ? (
          <AlertCallout size="sm">
            <span className="font-semibold">Notice:</span> Promised delivery date ({promisedDate}) is later than customer&apos;s required delivery date ({requiredDeliveryDate}).
          </AlertCallout>
        ) : null}
      </div>
      <Field label="Priority">
        <select className={controlClass} {...form.register("priority")}>
          <option value="low">Low</option>
          <option value="normal">Normal</option>
          <option value="high">High</option>
        </select>
      </Field>
      <Field label="Customer remarks">
        <input className={controlClass} placeholder="Special instructions or terms" {...form.register("notes")} />
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Create sales order</Button>
      </div>
    </form>
  );
}

export function BomForm({
  productId,
  materials,
  defaults,
}: {
  productId: string;
  materials: { id: string; name: string }[];
  defaults?: { scrapRate: string; materialId: string; qtyPer: string };
}) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: {
      scrapRate: defaults?.scrapRate ?? "0.05",
      materialId: defaults?.materialId ?? materials[0]?.id ?? "",
      qtyPer: defaults?.qtyPer ?? "0.05",
    },
  });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={form.handleSubmit((values) =>
        post(
          `/api/v1/bom/${productId}`,
          {
            scrapRate: values.scrapRate,
            items: [{ materialId: values.materialId, qtyPer: values.qtyPer, lineType: "metal_sheet" as const }],
          },
          `/products/${productId}/bom`,
        ),
      )}
    >
      <Field label="Scrap rate" required>
        <input className={controlClass} {...form.register("scrapRate")} />
      </Field>
      <Field label="Raw material" required>
        <select className={controlClass} {...form.register("materialId")}>
          {materials.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
      </Field>
      <Field label="Qty per unit (kg)" required>
        <input className={controlClass} {...form.register("qtyPer")} />
      </Field>
      <div className="md:col-span-2 space-y-3">
        <FormFeedback error={error} success={success} />
        <Button pending={pending}>Save BOM</Button>
      </div>
    </form>
  );
}

export function MaterialRequestForm({ materials }: { materials: { id: string; name: string }[] }) {
  const { post, error, success, pending } = usePost();
  const form = useForm({
    defaultValues: { materialId: materials[0]?.id ?? "", qtyRequired: "", reason: "" },
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={form.handleSubmit((values) => post("/api/v1/material-requests", values, "/shop/requests"))}
    >
      <Field label="Material" required>
        <select className={controlClass} {...form.register("materialId")}>
          {materials.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
      </Field>
      <Field label="Quantity" required>
        <input className={controlClass} {...form.register("qtyRequired")} />
      </Field>
      <Field label="Reason" required>
        <input className={controlClass} {...form.register("reason")} />
      </Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>Submit request</Button>
    </form>
  );
}

export function RequisitionForm({ salesOrderId }: { salesOrderId?: string }) {
  const { post, error, success, pending } = usePost();
  const form = useForm({ defaultValues: { notes: "" } });
  return (
    <form
      className="grid gap-3"
      onSubmit={form.handleSubmit((values) =>
        post("/api/v1/purchasing/requisitions", { ...values, salesOrderId }, "/requisitions"),
      )}
    >
      <Field label="Notes"><input className={controlClass} {...form.register("notes")} /></Field>
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>Create requisition from MRP gaps</Button>
    </form>
  );
}
