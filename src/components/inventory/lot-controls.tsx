"use client";
import { useState, type ReactNode } from "react";
import { Button, Field, controlClass } from "@/components/form-controls";
import { FormFeedback } from "@/components/form-feedback";
import { usePost } from "@/components/use-post";

export const grid = "grid gap-3 sm:grid-cols-2 xl:grid-cols-3";
export const panel = "space-y-4 rounded-xl border border-border bg-card p-4";
export type Choice = { id: string; label: string };
export function Select({
  name,
  label,
  items,
  initial,
  optional = false,
  change,
  multiple = false,
  defaults,
  placeholder,
}: {
  name: string;
  label: string;
  items: Choice[];
  initial?: string;
  optional?: boolean;
  change?: (id: string) => void;
  multiple?: boolean;
  defaults?: string[];
  placeholder?: string;
}) {
  return (
    <Field label={label} required={!optional}>
      <select
        key={initial}
        multiple={multiple}
        className={controlClass + (multiple ? " min-h-32" : "")}
        required={!optional}
        defaultValue={multiple ? defaults : (initial ?? "")}
        name={name}
        onChange={(e) => change?.(e.target.value)}
      >
        {!multiple && <option value="">{placeholder ?? (items.length ? "Select…" : "No matching options")}</option>}
        {items.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Input({
  name,
  label,
  initial,
  type = "text",
  required = false,
  change,
  max,
  placeholder,
}: {
  name: string;
  label: string;
  initial?: string;
  type?: string;
  required?: boolean;
  change?: (v: string) => void;
  max?: string;
  placeholder?: string;
}) {
  const numeric = ["qty", "money", "pieces"].includes(type);
  return (
    <Field label={label} required={required}>
      <input
        name={name}
        required={required}
        className={controlClass}
        type={numeric ? "number" : type}
        defaultValue={initial}
        placeholder={placeholder}
        min={numeric ? 0 : undefined}
        max={max}
        step={numeric ? (type === "qty" ? "0.001" : type === "money" ? "0.01" : "1") : undefined}
        onChange={(e) => change?.(e.target.value)}
      />
    </Field>
  );
}
export function fields(data: FormData, prefix = ""): Record<string, string> {
  return Object.fromEntries(
    Array.from(data)
      .filter(
        ([k, v]) =>
          k.startsWith(prefix) && !k.slice(prefix.length).includes(".") && typeof v === "string" && v !== "",
      )
      .map(([k, v]) => [k.slice(prefix.length), String(v)]),
  );
}
export function LotForm({
  children,
  button,
  command,
  transform,
  redirect,
}: {
  children: ReactNode;
  button: string;
  command: Record<string, unknown>;
  transform?: (data: FormData) => object;
  redirect?: string;
}) {
  const { post, pending, error, success } = usePost();
  const [version, setVersion] = useState(0);
  return (
    <form
      className={panel}
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        const saved = await post<{ id: string }>(
          "/api/v1/inventory/lots",
          { ...fields(data), ...command, ...transform?.(data) },
          { redirectTo: redirect, delayMs: 0 },
        );
        if (saved) setVersion((v) => v + 1);
      }}
    >
      <div className="space-y-3" key={version}>
        {children}
      </div>
      <FormFeedback error={error} success={success} />
      <Button pending={pending}>{button}</Button>
    </form>
  );
}
export function ReasonAction({ command, label }: { command: Record<string, unknown>; label: string }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm text-accent">{label}</summary>
      <LotForm command={command} button={label}>
        <Input required name="reason" label="Reason" />
      </LotForm>
    </details>
  );
}
