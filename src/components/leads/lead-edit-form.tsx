"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { ContactPersonSearchSelect } from "@/components/leads/contact-person-search-select";
import {
  LeadRequestedItemsPanel,
  type LeadRequestedItemDraft,
} from "@/components/leads/lead-requested-items-panel";
import { toast } from "@/components/toast";
import {
  CUSTOMER_TYPES,
  customerTypeLabel,
} from "@/modules/customers/customer-type";
import {
  LEAD_ORDER_TYPES,
  leadOrderTypeLabel,
} from "@/modules/leads/order-type";
import {
  LEAD_PRIORITIES,
  LEAD_SOURCES,
  leadPriorityLabel,
  leadSourceLabel,
} from "@/modules/leads/status";

type LeadFormCustomer = {
  id: string;
  name: string;
  code?: string;
  customerType?: "CASH" | "CREDIT";
  defaultAdvanceAmount?: string;
  contactPerson: string;
  contactDesignation: string;
  companyName: string;
  phone: string;
  email: string;
  address: string;
  gstin: string;
};

type FormValues = {
  contactPerson: string;
  contactDesignation: string;
  phone: string;
  email: string;
  address: string;
  companyName: string;
  gstin: string;
  customerId: string;
  customerType: "CASH" | "CREDIT";
  advancePayment: string;
  source: (typeof LEAD_SOURCES)[number];
  priority: (typeof LEAD_PRIORITIES)[number];
  assigneeId: string;
  notes: string;
  queryDate: string;
  queryTime: string;
  orderType: (typeof LEAD_ORDER_TYPES)[number];
  attendedById: string;
  officeRemarks: string;
};

const fieldClass =
  "h-11 w-full rounded-[10px] border border-border bg-card px-3 text-sm text-foreground outline-none transition placeholder:text-muted/70 focus-visible:border-info focus-visible:ring-2 focus-visible:ring-info/25";

function LeadField({
  label,
  required,
  detail,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  detail?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-[13px] font-medium text-muted">
        {label}
        {required ? <span className="ml-0.5 text-danger">*</span> : null}
        {detail ? (
          <span className="ml-1 text-xs font-normal text-muted/80">({detail})</span>
        ) : null}
      </span>
      {children}
    </label>
  );
}

function SectionCard({
  step,
  title,
  detail,
  children,
}: {
  step: number;
  title: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
      <header className="mb-5 flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-info text-sm font-semibold text-white">
          {step}
        </span>
        <div>
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          <p className="text-sm text-muted">{detail}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export function LeadEditForm({
  leadId,
  leadNumber,
  canEditCustomer,
  canEditItems,
  customers,
  employees,
  defaultValues,
  items,
}: {
  leadId: string;
  leadNumber: string;
  canEditCustomer: boolean;
  canEditItems: boolean;
  customers: LeadFormCustomer[];
  employees: { id: string; name: string }[];
  defaultValues: FormValues;
  items: LeadRequestedItemDraft[];
}) {
  const router = useRouter();
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [saving, setSaving] = useState(false);
  const form = useForm<FormValues>({ defaultValues });
  const contactPersonValue = useWatch({ control: form.control, name: "contactPerson" });
  const selectedCustomerId = useWatch({ control: form.control, name: "customerId" });
  const customerType = useWatch({ control: form.control, name: "customerType" });
  const priority = useWatch({ control: form.control, name: "priority" });

  const selectedCustomer = useMemo(
    () => customers.find((row) => row.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  );

  function applyCustomerSelection(customerId: string) {
    const customer = customers.find((row) => row.id === customerId);
    if (!customer) return;
    form.setValue("customerId", customer.id, { shouldDirty: true });
    form.setValue(
      "contactPerson",
      customer.contactPerson || customer.name,
      { shouldDirty: true },
    );
    form.setValue("contactDesignation", customer.contactDesignation || "", {
      shouldDirty: true,
    });
    form.setValue("companyName", customer.companyName || customer.name, {
      shouldDirty: true,
    });
    form.setValue("phone", customer.phone || "", { shouldDirty: true });
    form.setValue("email", customer.email || "", { shouldDirty: true });
    form.setValue("address", customer.address || "", { shouldDirty: true });
    form.setValue("gstin", customer.gstin || "", { shouldDirty: true });
    const type = customer.customerType === "CASH" ? "CASH" : "CREDIT";
    form.setValue("customerType", type, { shouldDirty: true });
    form.setValue(
      "advancePayment",
      type === "CASH" ? customer.defaultAdvanceAmount || "0" : "0",
      { shouldDirty: true },
    );
  }

  function unlinkCustomerSelection() {
    form.setValue("customerId", "", { shouldDirty: true });
  }

  async function onSubmit(values: FormValues) {
    if (!canEditCustomer) {
      toast.error("Customer details cannot be edited on this lead.");
      return;
    }
    const contactPerson = values.contactPerson.trim();
    const companyName = values.companyName.trim();
    if (!contactPerson && !companyName) {
      toast.error("Enter a contact person or company name.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/v1/leads/${leadId}/header`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          contactPerson,
          contactDesignation: values.contactDesignation.trim(),
          customerName: contactPerson || companyName,
          phone: values.phone.trim(),
          email: values.email.trim(),
          address: values.address.trim(),
          companyName,
          customerId: values.customerId || undefined,
          source: values.source,
          priority: values.priority,
          gstin: values.gstin.trim(),
          assigneeId: values.assigneeId || undefined,
          notes: values.notes.trim(),
          queryDate: values.queryDate,
          queryTime: values.queryTime,
          orderType: values.orderType,
          attendedById: values.attendedById || undefined,
          officeRemarks: values.officeRemarks.trim(),
          customerType: values.customerType,
          advancePayment:
            values.customerType === "CASH" ? values.advancePayment.trim() || "0" : "0",
        }),
      });
      const json = await response.json().catch(() => null);
      if (!response.ok) {
        toast.error(json?.error?.message ?? "Could not update lead.");
        return;
      }
      idempotencyKeyRef.current = crypto.randomUUID();
      toast.success("Lead details updated.");
      router.push(`/leads/${leadId}`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <form className="space-y-5" onSubmit={form.handleSubmit(onSubmit)}>
        <SectionCard
          step={1}
          title="Customer & enquiry"
          detail={`Edit customer contact and enquiry details for ${leadNumber}.`}
        >
          {!canEditItems && canEditCustomer ? (
            <p className="mb-4 rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm text-muted">
              This lead is converted — customer details can still be edited. Product lines stay
              locked.
            </p>
          ) : null}
          {!canEditCustomer ? (
            <p className="mb-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-foreground">
              Customer details are locked on this lead.
            </p>
          ) : null}
          <fieldset
            disabled={!canEditCustomer || saving}
            className="space-y-4 disabled:opacity-70"
          >
            <div className="grid gap-4 md:grid-cols-3">
              <LeadField label="Contact person" required>
                <ContactPersonSearchSelect
                  value={contactPersonValue ?? ""}
                  selectedCustomerId={selectedCustomerId ?? ""}
                  onChange={(next) =>
                    form.setValue("contactPerson", next, { shouldDirty: true })
                  }
                  onSelectCustomer={applyCustomerSelection}
                  onUnlinkCustomer={unlinkCustomerSelection}
                  customers={customers}
                  required
                  placeholder="e.g. Rahul"
                  disabled={!canEditCustomer || saving}
                />
              </LeadField>
              <LeadField label="Designation">
                <input
                  className={fieldClass}
                  placeholder="e.g. Purchase Manager"
                  {...form.register("contactDesignation")}
                />
              </LeadField>
              <LeadField label="Company / firm">
                <input
                  className={fieldClass}
                  placeholder="Company name"
                  {...form.register("companyName")}
                />
              </LeadField>
              <LeadField label="GSTIN">
                <input
                  className={fieldClass}
                  placeholder="22AAAAA0000A1Z5"
                  maxLength={15}
                  {...form.register("gstin")}
                />
              </LeadField>
              <LeadField label="Mobile">
                <input
                  className={fieldClass}
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  pattern="[6-9][0-9]{9}"
                  onInput={(event) => {
                    const digits = event.currentTarget.value
                      .replace(/\D/g, "")
                      .slice(0, 10);
                    event.currentTarget.value =
                      digits && !/^[6-9]/.test(digits) ? "" : digits;
                  }}
                  placeholder="10-digit number (optional)"
                  {...form.register("phone", {
                    validate: (value) =>
                      !value ||
                      /^[6-9]\d{9}$/.test(value) ||
                      "Enter a valid 10-digit mobile number starting with 6, 7, 8 or 9.",
                  })}
                />
              </LeadField>
              <LeadField label="Email">
                <input
                  className={fieldClass}
                  type="email"
                  inputMode="email"
                  placeholder="name@company.com (optional)"
                  {...form.register("email", {
                    validate: (value) =>
                      !value ||
                      /^[^\s@]+@[^\s@]+$/.test(value) ||
                      "Enter a valid email address containing @.",
                  })}
                />
              </LeadField>
            </div>
            {selectedCustomer ? (
              <p className="text-xs text-muted">
                Linked customer: {selectedCustomer.code ? `${selectedCustomer.code} · ` : ""}
                {selectedCustomer.companyName || selectedCustomer.name}
              </p>
            ) : null}
            <LeadField label="Address">
              <input
                className={fieldClass}
                placeholder="Street, city, state, pincode"
                {...form.register("address")}
              />
            </LeadField>
            <div className="grid gap-4 md:grid-cols-2">
              <LeadField label="Customer type" required>
                <select
                  className={fieldClass}
                  {...form.register("customerType", {
                    onChange: (event) => {
                      if (event.target.value !== "CASH") {
                        form.setValue("advancePayment", "0", { shouldDirty: true });
                      }
                    },
                  })}
                >
                  {CUSTOMER_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {customerTypeLabel(value)}
                    </option>
                  ))}
                </select>
              </LeadField>
              {customerType === "CASH" ? (
                <LeadField label="Advance amount">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={fieldClass}
                    placeholder="0"
                    {...form.register("advancePayment")}
                  />
                </LeadField>
              ) : null}
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <LeadField label="Enquiry date">
                <input className={fieldClass} type="date" {...form.register("queryDate")} />
              </LeadField>
              <LeadField label="Enquiry time">
                <input className={fieldClass} type="time" {...form.register("queryTime")} />
              </LeadField>
              <LeadField label="Source">
                <select className={fieldClass} {...form.register("source")}>
                  {LEAD_SOURCES.filter(
                    (source) =>
                      source !== "WEBSITE" || defaultValues.source === "WEBSITE",
                  ).map((source) => (
                    <option key={source} value={source}>
                      {leadSourceLabel(source)}
                    </option>
                  ))}
                </select>
              </LeadField>
              <LeadField label="Order type">
                <select className={fieldClass} {...form.register("orderType")}>
                  {LEAD_ORDER_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {leadOrderTypeLabel(value)}
                    </option>
                  ))}
                </select>
              </LeadField>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <LeadField label="Assign to">
                <select className={fieldClass} {...form.register("assigneeId")}>
                  <option value="">Unassigned</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </select>
              </LeadField>
              <LeadField label="Attended by">
                <select className={fieldClass} {...form.register("attendedById")}>
                  <option value="">Not set</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}
                    </option>
                  ))}
                </select>
              </LeadField>
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-muted">Priority</p>
              <div className="flex flex-wrap gap-2">
                {LEAD_PRIORITIES.map((value) => {
                  const selected = priority === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      disabled={!canEditCustomer || saving}
                      onClick={() => form.setValue("priority", value, { shouldDirty: true })}
                      className={`h-9 rounded-full px-4 text-sm font-medium transition ${
                        selected
                          ? "bg-info text-white"
                          : "border border-border bg-card text-foreground hover:border-info/40 hover:bg-info-soft"
                      }`}
                    >
                      {leadPriorityLabel(value)}
                    </button>
                  );
                })}
              </div>
            </div>
            <LeadField label="Customer remarks">
              <textarea
                className={`${fieldClass} h-auto min-h-[88px] py-2.5`}
                placeholder="Anything this team should know…"
                {...form.register("notes")}
              />
            </LeadField>
            <LeadField label="Office remarks">
              <textarea
                className={`${fieldClass} h-auto min-h-[72px] py-2.5`}
                placeholder="Internal office notes…"
                {...form.register("officeRemarks")}
              />
            </LeadField>
          </fieldset>
        </SectionCard>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link href={`/leads/${leadId}`} className="btn-secondary h-11 px-5">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={!canEditCustomer || saving}
            className="inline-flex h-11 items-center justify-center rounded-[10px] bg-info px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save customer details"}
          </button>
        </div>
      </form>

      <SectionCard
        step={2}
        title="Requested products"
        detail={
          canEditItems
            ? "Edit one line with Edit item, or add a different product for this same lead."
            : "Product lines are read-only after conversion / closed follow-up."
        }
      >
        {canEditItems ? (
          <div className="mb-3 flex flex-wrap justify-end">
            <Link
              href={`/leads/${leadId}/add-product`}
              className="inline-flex h-9 items-center justify-center rounded-[10px] bg-info px-4 text-sm font-semibold text-white transition hover:opacity-90"
            >
              Add product
            </Link>
          </div>
        ) : null}
        <LeadRequestedItemsPanel leadId={leadId} canEdit={canEditItems} items={items} />
      </SectionCard>
    </div>
  );
}
