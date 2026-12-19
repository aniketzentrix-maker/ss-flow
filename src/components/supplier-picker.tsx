"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useForm, type UseFormRegister } from "react-hook-form";
import { ContactPersonSearchSelect } from "@/components/leads/contact-person-search-select";
import { Button, Field, controlClass, emailInputProps, emailValidation, mobileInputProps, mobileValidation } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { RequiredAsterisk } from "@/components/required-asterisk";
import { usePost } from "@/components/use-post";
import { toast } from "@/components/toast";

export type SupplierOption = {
  id: string;
  name: string;
  code: string;
  plantId: string;
  contact?: string | null;
  phone?: string | null;
  email?: string | null;
};

const suppliersUrl = "/api/v1/purchasing/suppliers";

type SupplierFields = { name: string; contact: string; phone: string; email: string };

function SupplierDetails({ supplier, register }: {
  supplier?: SupplierOption;
  register?: UseFormRegister<SupplierFields>;
}) {
  return (
    <>
      <Field label="Phone">
        <input className={controlClass} {...mobileInputProps}
          {...(register ? register("phone", mobileValidation) : { readOnly: true, value: supplier?.phone ?? "" })} />
      </Field>
      <Field label="Email">
        <input className={controlClass} {...emailInputProps}
          {...(register ? register("email", emailValidation) : { readOnly: true, value: supplier?.email ?? "" })} />
      </Field>
      <Field label="Address">
        <input className={controlClass} autoComplete="street-address"
          {...(register ? register("contact") : { readOnly: true, value: supplier?.contact ?? "" })} />
      </Field>
      <Field label="Role">
        <input className={controlClass} value="Supplier" readOnly />
      </Field>
    </>
  );
}

export function SupplierForm({ initialName = "", onCreated, onCancel, children }: {
  children?: ReactNode;
  initialName?: string;
  onCreated?: (supplier: SupplierOption) => void;
  onCancel?: () => void;
}) {
  const { post, error, success, pending } = usePost();
  const { register, handleSubmit, formState: { errors } } = useForm({
    defaultValues: { name: initialName, contact: "", phone: "", email: "" },
  });
  return (
    <form
      className="grid gap-3 md:grid-cols-2"
      onSubmit={handleSubmit(async values => {
        const saved = await post<SupplierOption>(suppliersUrl, {
          ...values, roleCode: "supplier", name: values.name.trim(), contact: values.contact.trim(), email: values.email.trim(),
        }, { keepDialogOpen: Boolean(onCreated), skipRefresh: Boolean(onCreated), successMessage: "Supplier saved." });
        if (saved) onCreated?.(saved);
      })}
      onKeyDown={event => {
        if (event.key === "Escape" && onCancel) {
          event.stopPropagation();
          if (!pending) onCancel();
        }
      }}
    >
      <Field label="Supplier name" required>
        <input autoFocus={Boolean(onCreated)} required className={controlClass} {...register("name", {
          validate: value => value.trim().length >= 2 || "Enter at least two characters for the supplier name.",
        })} />
      </Field>
      {children}
      <SupplierDetails register={register} />
      <div className="space-y-3 md:col-span-2">
        <FormFeedback error={errors.name?.message ?? errors.phone?.message ?? errors.email?.message ?? error} success={success} />
        <div className="flex flex-wrap gap-2">
          <Button pending={pending}>{onCreated ? "Save and select supplier" : "Save supplier"}</Button>
          {onCancel && <Button type="button" tone="ghost" disabled={pending} onClick={onCancel}>Cancel</Button>}
        </div>
      </div>
    </form>
  );
}

export function SupplierPicker({ suppliers, value, onChange, disabled, children }: {
  suppliers: SupplierOption[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [latest, setLatest] = useState<SupplierOption[]>([]);
  const [created, setCreated] = useState<SupplierOption[]>([]);

  // Refresh when the dialog opens. Merge by ID so a late response cannot undo an inline save.
  useEffect(() => {
    const controller = new AbortController();
    void fetch(suppliersUrl, { signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(json => { if (Array.isArray(json?.data)) setLatest(json.data); })
      .catch(() => { /* Keep the server-rendered supplier list available offline. */ });
    return () => controller.abort();
  }, []);

  const byId = new Map([...suppliers, ...latest, ...created].map(row => [row.id, row]));
  const selected = byId.get(value);
  const contacts = Array.from(byId.values(), row => ({
    id: row.id, name: row.name, code: row.code,
    contactPerson: row.name, companyName: row.contact ?? "",
    phone: row.phone ?? undefined, email: row.email ?? undefined,
  }));

  function startCreation() {
    if (selected) setQuery("");
    onChange("");
    setCreating(true);
  }

  if (creating) {
    return (
      <SupplierForm
        initialName={query.trim()}
        onCancel={() => setCreating(false)}
        onCreated={supplier => {
          setCreated(rows => [supplier, ...rows]);
          setQuery(supplier.name);
          onChange(supplier.id);
          setCreating(false);
          toast.success("Supplier saved and selected.");
        }}
      >
        {children}
      </SupplierForm>
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <div className="min-w-0 text-sm">
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-medium">Supplier <RequiredAsterisk /></span>
          <button type="button" className="font-medium text-accent hover:underline" disabled={disabled} onClick={startCreation}>+ New supplier</button>
        </div>
        <ContactPersonSearchSelect
          value={query}
          selectedCustomerId={value}
          customers={contacts}
          onChange={setQuery}
          onUnlinkCustomer={() => onChange("")}
          onSelectCustomer={id => {
            onChange(id);
            setQuery(byId.get(id)?.name ?? "");
          }}
          onCreateSupplier={startCreation}
          placeholder="Type supplier name or phone"
          disabled={disabled}
        />
        {!selected && query && <p className="mt-1 text-xs text-muted">Select a match or create a new supplier.</p>}
      </div>
      {children}
      <SupplierDetails supplier={selected} />
    </div>
  );
}
